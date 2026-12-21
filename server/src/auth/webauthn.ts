import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { AuthConfig } from "./config.ts";
import { authError } from "./errors.ts";

/** How long the browser may wait for the authenticator. */
const TIMEOUT_MS = 120_000;

/**
 * Key types a new passkey may use: ES256, then RS256. Every authenticator can sign with them. The
 * library's own list starts with newer ones (ML-DSA, EdDSA) that some password managers create and
 * then cannot sign with: the passkey registers and never signs in.
 */
const KEY_TYPES = [-7, -257];

type Credential = { credential_id: string; transports: string };

/** Transports are stored as a JSON array. */
const transportsOf = (c: Credential) => JSON.parse(c.transports) as string[];

const descriptors = (creds: readonly Credential[]) =>
  creds.map((c) => ({ id: c.credential_id, transports: transportsOf(c) }));

/**
 * Options for navigator.credentials.create(): a discoverable credential (direct sign-in by passkey)
 * with user verification required. rpID and origin come from the environment, never the request.
 */
export function registrationOptions(
  cfg: AuthConfig,
  user: { id: Uint8Array; email: string; name: string },
  existing: readonly Credential[],
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  return generateRegistrationOptions({
    rpName: cfg.rpName,
    rpID: cfg.rpId,
    userID: new Uint8Array(user.id),
    userName: user.email,
    userDisplayName: user.name,
    timeout: TIMEOUT_MS,
    attestationType: "none",
    supportedAlgorithmIDs: KEY_TYPES,
    excludeCredentials: descriptors(existing),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
}

/** Options for navigator.credentials.get(); `allow` empty = any discoverable passkey of this site. */
export function authenticationOptions(
  cfg: AuthConfig,
  allow: readonly Credential[],
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  return generateAuthenticationOptions({
    rpID: cfg.rpId,
    allowCredentials: descriptors(allow),
    userVerification: "required",
    timeout: TIMEOUT_MS,
  });
}

/** The challenge a response claims to answer (to find its single-use record), or null. */
export function claimedChallenge(response: {
  response: { clientDataJSON: string };
}): string | null {
  try {
    const data = JSON.parse(Buffer.from(response.response.clientDataJSON, "base64url").toString());
    return typeof data?.challenge === "string" && data.challenge.length <= 200
      ? data.challenge
      : null;
  } catch {
    return null;
  }
}

export type VerifiedRegistration = {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
  synced: boolean;
};

export async function verifyRegistration(
  cfg: AuthConfig,
  response: unknown,
  challenge: string,
): Promise<VerifiedRegistration> {
  try {
    const r = await verifyRegistrationResponse({
      response: response as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: cfg.origin,
      expectedRPID: cfg.rpId,
      requireUserVerification: true,
      supportedAlgorithmIDs: KEY_TYPES,
    });
    if (!r.verified) throw new Error("not verified");
    const { credential, credentialBackedUp } = r.registrationInfo;
    return {
      credentialId: credential.id,
      publicKey: credential.publicKey,
      counter: credential.counter,
      transports: (credential.transports ?? []).slice(0, 10),
      synced: credentialBackedUp,
    };
  } catch {
    throw authError.passkey(
      "Passkey not saved: the authenticator's answer did not check out. Try again.",
    );
  }
}

/** Verifies an assertion against a stored credential; returns the new signature counter. */
export async function verifyAuthentication(
  cfg: AuthConfig,
  response: unknown,
  challenge: string,
  stored: Credential & { public_key: Uint8Array; counter: number },
): Promise<number> {
  try {
    const r = await verifyAuthenticationResponse({
      response: response as AuthenticationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: cfg.origin,
      expectedRPID: cfg.rpId,
      requireUserVerification: true,
      credential: {
        id: stored.credential_id,
        publicKey: new Uint8Array(stored.public_key),
        counter: stored.counter,
        transports: transportsOf(stored),
      },
    });
    if (!r.verified) throw new Error("not verified");
    return r.authenticationInfo.newCounter;
  } catch {
    throw authError.passkey();
  }
}
