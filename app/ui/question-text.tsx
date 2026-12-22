"use client";

import "katex/dist/katex.min.css";
import { useEffect, useRef, useState } from "react";
import { renderMath } from "@/lib/katex-math";
import { type PictureMap, type ShownPicture, textParts } from "@/lib/question-pictures";
import { renderRich } from "@/lib/rich-render";

// A question's text with its pictures (docs/number-and-picture-questions-design.md,
// "Student"): each [[picture:<id>]] line is drawn as the picture, never as
// text. A picture keeps its shape while it loads (stored width and height,
// so nothing jumps), is at most the width of the text, and opens larger on
// a click or tap (Esc closes).

export function QuestionText({
  text,
  html,
  pictures,
  className = "whitespace-pre-wrap text-slate-900",
  as = "div",
  label = "Picture in the question",
  print = false,
}: {
  text: string;
  /** The rich version (R1b), shown instead of the text when there is one. */
  html?: string | null;
  pictures?: PictureMap;
  /** For the runs of text. */
  className?: string;
  /** A choice is a span inside a button or label. */
  as?: "div" | "span";
  /** Read out for a picture with no description. */
  label?: string;
  /** On paper: a plain picture, at most half the page wide, nothing to click. */
  print?: boolean;
}) {
  if (html) return <RichQuestionText html={html} pictures={pictures} as={as} label={label} print={print} />;
  const parts = textParts(text);
  if (!parts.some((p) => p.kind === "picture")) {
    const Tag = as;
    return <Tag className={className}>{text}</Tag>;
  }
  const Wrap = as;
  const Text = as === "span" ? "span" : "p";
  return (
    <Wrap className={as === "span" ? "flex flex-col gap-2" : "space-y-3"}>
      {parts.map((p, i) =>
        p.kind === "text" ? (
          <Text key={i} className={`${className} ${as === "span" ? "block" : ""}`}>
            {p.text}
          </Text>
        ) : (
          print ? (
            <PrintedPicture key={i} picture={pictures?.[p.id]} label={label} inline={as === "span"} />
          ) : (
            <QuestionPicture key={i} picture={pictures?.[p.id]} label={label} inline={as === "span"} />
          )
        ),
      )}
    </Wrap>
  );
}

/** A picture on paper: its stored shape, at most half the page wide. */
function PrintedPicture({ picture, label, inline }: { picture: ShownPicture | undefined; label: string; inline: boolean }) {
  const width = picture?.width ?? 4;
  const height = picture?.height ?? 3;
  const alt = picture?.alt.trim() || label;
  const box = { aspectRatio: `${width} / ${height}`, maxWidth: `min(50%, ${width}px)` };
  const Tag = inline ? "span" : "div";
  if (!picture?.url) {
    return (
      <Tag role="img" aria-label={alt} className="flex w-full items-center justify-center border border-slate-400 p-2 text-center text-xs text-slate-600" style={box} data-testid="question-picture-failed">
        Picture missing. Reload the page before printing.
      </Tag>
    );
  }
  return (
    <Tag className="block w-full break-inside-avoid" style={box} data-testid="question-picture">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={picture.url} alt={alt} width={width} height={height} className="h-full w-full object-contain" />
    </Tag>
  );
}

/** One picture: its shape while it loads, the message if it doesn't, larger on a click. */
export function QuestionPicture({ picture, label, inline = false }: { picture: ShownPicture | undefined; label: string; inline?: boolean }) {
  const [failed, setFailed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const width = picture?.width ?? 4;
  const height = picture?.height ?? 3;
  const alt = picture?.alt.trim() || label;
  const box = { aspectRatio: `${width} / ${height}`, maxWidth: `min(100%, ${width}px)` };
  const Tag = inline ? "span" : "div";

  if (!picture?.url || failed) {
    return (
      <Tag
        role="img"
        aria-label={alt}
        className="flex w-full items-center justify-center rounded-md border border-slate-200 bg-slate-100 p-3 text-center text-sm text-slate-600"
        style={box}
        data-testid="question-picture-failed"
      >
        This picture didn&rsquo;t load. Reload the page.
      </Tag>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          // Inside a choice's label: open the picture, don't pick the choice.
          e.preventDefault();
          e.stopPropagation();
          dialog.current?.showModal();
        }}
        className="block w-full cursor-zoom-in overflow-hidden rounded-md border border-slate-200 bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        style={box}
        aria-label={`${alt} (open larger)`}
        data-testid="question-picture"
      >
        {/* A short-lived link made on the server: next/image can't optimize it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={picture.url} alt={alt} width={width} height={height} className="h-full w-full object-contain" onError={() => setFailed(true)} />
      </button>
      <dialog
        ref={dialog}
        className="m-auto max-h-[95vh] max-w-[95vw] rounded-lg bg-white p-2 shadow-xl backdrop:bg-slate-900/70"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
        aria-label={alt}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={picture.url} alt={alt} width={width} height={height} className="max-h-[85vh] w-auto max-w-full object-contain" />
        <form method="dialog" className="mt-2 text-right">
          <button className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">Close</button>
        </form>
      </dialog>
    </>
  );
}

/**
 * Rich question text (docs/resources-design.md §1a): math drawn, tables,
 * formatting, and pictures from their signed links. A choice is one short
 * run inside its button or label, so its paragraphs become lines. A click on
 * a picture opens it larger and doesn't pick the choice; a picture that
 * doesn't load says so.
 */
function RichQuestionText({
  html,
  pictures,
  as,
  label,
  print,
}: {
  html: string;
  pictures?: PictureMap;
  as: "div" | "span";
  label: string;
  print: boolean;
}) {
  const box = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [big, setBig] = useState<{ src: string; alt: string } | null>(null);
  const level = as === "span" ? "short" : "question";
  let out = renderRich(html, level, renderMath, { pictures, print, label });
  if (as === "span") out = out.replace(/<p>/g, '<span class="block">').replace(/<\/p>/g, "</span>");

  // A picture that fails to load: the same plain message as elsewhere.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const failed = (e: Event) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || !img.dataset.pictureId) return;
      const holder = img.parentElement;
      if (!holder) return;
      holder.setAttribute("role", "img");
      holder.setAttribute("aria-label", img.alt);
      holder.setAttribute("data-testid", "question-picture-failed");
      holder.classList.add("q-picture-missing");
      holder.textContent = print ? "Picture missing. Reload the page before printing." : "This picture didn\u2019t load. Reload the page.";
    };
    el.addEventListener("error", failed, true);
    return () => el.removeEventListener("error", failed, true);
  }, [print]);

  useEffect(() => {
    if (big) dialog.current?.showModal();
  }, [big]);

  const Tag = as;
  return (
    <>
      <Tag
        ref={box as React.RefObject<never>}
        className={`rich-text q-rich ${as === "span" ? "block" : ""} ${print ? "q-print" : ""}`}
        onClick={(e) => {
          const img = (e.target as HTMLElement).closest?.("[data-picture-open]")?.querySelector("img[data-picture-id]");
          if (!img || print) return;
          // Inside a choice's label: open the picture, don't pick the choice.
          e.preventDefault();
          e.stopPropagation();
          setBig({ src: (img as HTMLImageElement).src, alt: (img as HTMLImageElement).alt });
        }}
        dangerouslySetInnerHTML={{ __html: out }}
      />
      {big ? (
        <dialog
          ref={dialog}
          className="m-auto max-h-[95vh] max-w-[95vw] rounded-lg bg-white p-2 shadow-xl backdrop:bg-slate-900/70"
          onClick={(e) => {
            if (e.target === e.currentTarget) dialog.current?.close();
          }}
          onClose={() => setBig(null)}
          aria-label={big.alt}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={big.src} alt={big.alt} className="max-h-[85vh] w-auto max-w-full object-contain" />
          <form method="dialog" className="mt-2 text-right">
            <button className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">Close</button>
          </form>
        </dialog>
      ) : null}
    </>
  );
}
