let webgl2: boolean | undefined;
/** Whether this browser draws the glass and its wave: WebGL2, and motion not reduced. */
export function drawsGlass(): boolean {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  if (webgl2 === undefined) {
    const context = document.createElement("canvas").getContext("webgl2");
    webgl2 = context !== null;
    // Give the probe's context back at once: browsers allow only a few.
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return webgl2;
}
