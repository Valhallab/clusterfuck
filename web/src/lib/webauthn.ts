/**
 * Passkeys: turns the server's JSON options into what the browser takes, and its answer back into
 * JSON. Written out (instead of `parseRequestOptionsFromJSON` and `toJSON`) because browsers that
 * have passkeys do not all have those helpers yet.
 */
import { ApiError } from "./api.ts";

export const fromBase64url = (text: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};
export const toBase64url = (data: ArrayBuffer): string =>
  btoa(Array.from(new Uint8Array(data), (byte) => String.fromCharCode(byte)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

export const passkeysSupported = () =>
  typeof PublicKeyCredential === "function" && "credentials" in navigator;

const allowed = (list: PublicKeyCredentialDescriptorJSON[] | undefined) =>
  list?.map((item) => ({
    ...item,
    id: fromBase64url(item.id),
    type: "public-key" as const,
    transports: item.transports as AuthenticatorTransport[] | undefined,
  }));

/** Runs a browser request; its refusals become codes that have a text. */
async function ask(request: () => Promise<Credential | null>): Promise<PublicKeyCredential> {
  if (!passkeysSupported()) throw new ApiError("passkey_unsupported", "No passkey support");
  try {
    const credential = await request();
    if (credential) return credential as PublicKeyCredential;
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "InvalidStateError") throw new ApiError("passkey_exists", "Already registered");
    if (name === "SecurityError" || name === "NotSupportedError")
      throw new ApiError("passkey_unsupported", "Not available here");
  }
  throw new ApiError("passkey_canceled", "Canceled or timed out");
}

const common = (credential: PublicKeyCredential) => ({
  id: credential.id,
  rawId: toBase64url(credential.rawId),
  type: credential.type,
  ...(credential.authenticatorAttachment
    ? { authenticatorAttachment: credential.authenticatorAttachment }
    : {}),
  clientExtensionResults: {},
});

/** Creates a passkey on this device, for the server to verify. */
export async function createPasskey(options: PublicKeyCredentialCreationOptionsJSON) {
  const credential = await ask(() =>
    navigator.credentials.create({
      publicKey: {
        ...options,
        challenge: fromBase64url(options.challenge),
        user: { ...options.user, id: fromBase64url(options.user.id) },
        excludeCredentials: allowed(options.excludeCredentials),
      } as PublicKeyCredentialCreationOptions,
    }),
  );
  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    ...common(credential),
    response: {
      clientDataJSON: toBase64url(response.clientDataJSON),
      attestationObject: toBase64url(response.attestationObject),
      transports: response.getTransports?.() ?? [],
    },
  };
}

/** Signs the server's challenge with a passkey. */
export async function signWithPasskey(options: PublicKeyCredentialRequestOptionsJSON) {
  const credential = await ask(() =>
    navigator.credentials.get({
      publicKey: {
        ...options,
        challenge: fromBase64url(options.challenge),
        allowCredentials: allowed(options.allowCredentials),
      } as PublicKeyCredentialRequestOptions,
    }),
  );
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    ...common(credential),
    response: {
      clientDataJSON: toBase64url(response.clientDataJSON),
      authenticatorData: toBase64url(response.authenticatorData),
      signature: toBase64url(response.signature),
      ...(response.userHandle ? { userHandle: toBase64url(response.userHandle) } : {}),
    },
  };
}
