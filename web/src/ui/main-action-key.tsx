import { type ComponentType, useCallback, useEffect, useRef, useState } from "react";
import { ActionKey, type ActionKeyProps } from "./action-key.tsx";

export type MainActionKeyProps = Omit<ActionKeyProps, "size" | "icon" | "onStateChange" | "ref">;
type GlassKey = ComponentType<MainActionKeyProps>;

let webgl2: boolean | undefined;
function drawsGlass(): boolean {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  if (webgl2 === undefined) {
    const context = document.createElement("canvas").getContext("webgl2");
    webgl2 = context !== null;
    // Give the probe's context back at once: browsers allow only a few.
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return webgl2;
}

/**
 * The one main action of a screen (create, publish, sign in): an `ActionKey` drawn as liquid
 * glass, whose arrow is a droplet that melts into the key while the action runs.
 *
 * The glass needs WebGL2 and is skipped when the person asks for reduced motion; its code loads
 * on demand, after the first display. Until then, and everywhere else, this is the plain large
 * `ActionKey`, with the same properties. Use it once per screen at most.
 */
export function MainActionKey(props: MainActionKeyProps) {
  const plain = useRef<HTMLButtonElement>(null);
  const loaded = useRef<GlassKey | null>(null);
  const [Glass, setGlass] = useState<GlassKey | null>(null);

  // The glass is another element: replacing the key while it runs or has the focus would lose
  // its state or the person's place. It then waits for the key to be idle and left.
  const swap = useCallback(() => {
    const key = plain.current;
    if (!loaded.current || !key) return;
    if (key.dataset.state !== "idle" || key === document.activeElement) return;
    setGlass(() => loaded.current);
  }, []);

  useEffect(() => {
    if (!drawsGlass()) return;
    import("./glass/glass-key.tsx").then(
      (module) => {
        loaded.current = module.default;
        swap();
      },
      () => {}, // Not downloaded: the plain key stays, nothing to report.
    );
  }, [swap]);

  if (Glass) return <Glass {...props} />;
  return (
    <ActionKey
      {...props}
      ref={plain}
      size="lg"
      onStateChange={swap}
      onBlur={(event) => {
        props.onBlur?.(event);
        // The focus has moved on once the event is over.
        setTimeout(swap);
      }}
    />
  );
}
