# Liquid Glass (third-party code)

The files of this folder come from [Liquid Glass](https://github.com/bilalgursen/liquid-glass)
by Bilal Abdullah Gürşen, published under the MIT licence (see `LICENSE`). They were taken from
the `action-button` entry of its registry (`https://liquidglass.onemorethink.dev/r/action-button.json`).
`glass-wave-model.ts` and `glass-wave-renderer.ts` carry their own MIT notice (Jakub Antalik).

They are kept as published, so that an update is a plain copy. The linter and the formatter skip
this folder (`biome.json`). Three changes only:

1. A first line `// @ts-nocheck`: the files are not written for this project's compiler options.
2. In `glass-layer.tsx`, `GlassStyles` renders nothing, and in `glass-action-button.tsx` the
   `<style href="liquid-glass-letters">` element is gone. Both style sheets now live in
   `../glass.css`, a file served by the application: its content security policy
   (`style-src 'self'`) refuses style elements added by scripts.

3. In `glass-sweep.ts`, for the same reason: `bringCss` does nothing (the sweep's style sheet,
   `SWEEP_CSS`, lives in `../page-wave.css`), and `waveOf` writes the two rules that cut the old
   page into a style sheet made by the script (`new CSSStyleSheet()`, adopted by the document)
   instead of a style element.

`../glass.css` holds the text of `GLASS_CSS` (with `TEMPO_CSS` from `engine.ts`) and of
`LETTERS_CSS`, `../page-wave.css` the text of `SWEEP_CSS`. After an update, copy them again.

The page-wide wave is played by `../page-wave.ts`, which calls `sweepPage` itself: the `sweep`
property of the action button is not used, so that a plain key can turn the page too.
