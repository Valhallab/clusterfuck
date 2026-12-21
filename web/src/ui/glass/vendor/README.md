# Liquid Glass (third-party code)

The files of this folder come from [Liquid Glass](https://github.com/bilalgursen/liquid-glass)
by Bilal Abdullah Gürşen, published under the MIT licence (see `LICENSE`). They were taken from
the `action-button` entry of its registry (`https://liquidglass.onemorethink.dev/r/action-button.json`).
`glass-wave-model.ts` and `glass-wave-renderer.ts` carry their own MIT notice (Jakub Antalik).

They are kept as published, so that an update is a plain copy. The linter and the formatter skip
this folder (`biome.json`). Two changes only:

1. A first line `// @ts-nocheck`: the files are not written for this project's compiler options.
2. In `glass-layer.tsx`, `GlassStyles` renders nothing, and in `glass-action-button.tsx` the
   `<style href="liquid-glass-letters">` element is gone. Both style sheets now live in
   `../glass.css`, a file served by the application: its content security policy
   (`style-src 'self'`) refuses style elements added by scripts.

`../glass.css` holds the text of `GLASS_CSS` (with `TEMPO_CSS` from `engine.ts`) and of
`LETTERS_CSS`. After an update, copy them again.

Not used here: the page-wide `sweep` of the action button. It adds style elements from a script
(`glass-sweep.ts`), which the content security policy would refuse.
