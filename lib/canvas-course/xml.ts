// A small, strict XML reader for Canvas's files.
//
// Why not a library: an XML file can define its own entities, and some readers
// will then fetch a web address or open a file on the server to fill them in
// (an "XXE" attack). This one has no such feature: a file with a DOCTYPE or
// entity definitions is refused, and only the five built-in entities and
// character numbers are understood. Depth and node count are limited.

import { COURSE_LIMITS, CourseImportError } from "./limits";

export type XmlNode = {
  /** Without its namespace prefix. */
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** Text directly inside this element. */
  text: string;
};

const bad = () => new CourseImportError("Part of that export couldn't be read. Download it from Canvas again, then try once more.");
const local = (name: string) => name.slice(name.indexOf(":") + 1);

const BUILT_IN: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g, (_, body: string) => {
    if (body[0] !== "#") return BUILT_IN[body];
    const code = body[1] === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "\ufffd";
  });
}

// A name without a value also matches, so a long run of junk is passed over once, not once per letter.
const ATTR = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;

export function parseXml(bytes: Uint8Array): XmlNode {
  const source = new TextDecoder().decode(bytes);
  const root: XmlNode = { name: "", attrs: {}, children: [], text: "" };
  const stack: XmlNode[] = [root];
  let nodes = 0;
  let at = 0;
  while (at < source.length) {
    const open = source.indexOf("<", at);
    const top = stack[stack.length - 1];
    if (open !== at) top.text += decode(source.slice(at, open < 0 ? source.length : open));
    if (open < 0) break;
    if (source.startsWith("<!--", open)) {
      const end = source.indexOf("-->", open + 4);
      if (end < 0) throw bad();
      at = end + 3;
    } else if (source.startsWith("<![CDATA[", open)) {
      const end = source.indexOf("]]>", open + 9);
      if (end < 0) throw bad();
      top.text += source.slice(open + 9, end);
      at = end + 3;
    } else if (source.startsWith("<?", open)) {
      const end = source.indexOf("?>", open + 2);
      if (end < 0) throw bad();
      at = end + 2;
    } else if (source.startsWith("<!", open)) {
      // DOCTYPE and entity definitions: Canvas never writes them.
      throw new CourseImportError("That file holds something Canvas wouldn't put in an export, so it wasn't opened.");
    } else if (source.startsWith("</", open)) {
      const end = source.indexOf(">", open);
      if (end < 0 || stack.length === 1 || local(source.slice(open + 2, end).trim()) !== top.name) throw bad();
      stack.pop();
      at = end + 1;
    } else {
      // The end of the tag, skipping any ">" inside quotes.
      let end = open + 1;
      let quote = "";
      for (; end < source.length; end += 1) {
        const ch = source[end];
        if (quote) {
          if (ch === quote) quote = "";
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === ">") break;
      }
      if (end >= source.length) throw bad();
      const closed = source[end - 1] === "/";
      const inside = source.slice(open + 1, closed ? end - 1 : end);
      const space = inside.search(/\s/);
      const name = space < 0 ? inside : inside.slice(0, space);
      if (!/^[A-Za-z_][\w.:-]*$/.test(name)) throw bad();
      nodes += 1;
      if (nodes > COURSE_LIMITS.xmlNodes || stack.length > COURSE_LIMITS.xmlDepth) throw bad();
      const attrs: Record<string, string> = Object.create(null);
      if (space >= 0) for (const m of inside.slice(space).matchAll(ATTR)) {
          if (m[2] !== undefined || m[3] !== undefined) attrs[local(m[1])] = decode(m[2] ?? m[3]);
        }
      const node: XmlNode = { name: local(name), attrs, children: [], text: "" };
      top.children.push(node);
      if (!closed) stack.push(node);
      at = end + 1;
    }
  }
  if (stack.length !== 1 || root.children.length !== 1) throw bad();
  return root.children[0];
}

export const child = (node: XmlNode | undefined, name: string) => node?.children.find((c) => c.name === name);
export const childrenNamed = (node: XmlNode | undefined, name: string) => node?.children.filter((c) => c.name === name) ?? [];
/** The text of a direct child, trimmed ("" when there's none). */
export const textOf = (node: XmlNode | undefined, name: string) => child(node, name)?.text.trim() ?? "";
/** Every element with this name below `node`, in order. */
export function below(node: XmlNode | undefined, name: string): XmlNode[] {
  const out: XmlNode[] = [];
  const walk = (n: XmlNode) => {
    for (const c of n.children) {
      if (c.name === name) out.push(c);
      walk(c);
    }
  };
  if (node) walk(node);
  return out;
}
