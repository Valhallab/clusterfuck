/** Parses long Markdown texts away from the page (`markdown-parse.ts`). */
import { parse } from "./markdown-parse.ts";

self.onmessage = ({ data }: MessageEvent<string>) => self.postMessage(parse(data));
