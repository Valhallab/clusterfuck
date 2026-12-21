import type { HTMLAttributes } from "react";
import { cx } from "./cx.ts";

/**
 * Long text (a ticket description, a comment rendered from Markdown): headings, paragraphs,
 * lists, code, quotes, tables and links get their style from this wrapper.
 * It renders nothing itself: give it the elements produced by a safe Markdown renderer.
 */
export function Prose({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("prose", className)} {...rest} />;
}

/** The title of a document (a ticket), above its `Prose`. */
export function DocTitle({ className, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h1
      className={cx(
        "mb-3.5 max-w-[30em] text-2xl leading-tight font-key tracking-[-0.015em] phone:text-xl",
        className,
      )}
      {...rest}
    />
  );
}
