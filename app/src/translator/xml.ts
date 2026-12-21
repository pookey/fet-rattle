// A small XML parser for .fet files: the tree, with the position after each start and end tag, which the reader needs for
// FET's "line, column" messages. It accepts what FET's files use (elements, attributes, text, the five named entities,
// character references, CDATA, comments, processing instructions) and refuses a DOCTYPE, so no entity can be declared.
// Positions are indexes into the decoded text, so a column counts UTF-16 units, as Qt's QXmlStreamReader does.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  /** Child elements and text, in order. Comments and processing instructions are left out. */
  items: (XmlElement | string)[];
  /** Index just after the start tag's `>`. */
  startEnd: number;
  /** Index just after the end tag's `>` (the same as startEnd for `<a/>`). */
  endEnd: number;
}

export class XmlError extends Error {
  constructor(message: string, public readonly position: number) {
    super(message);
  }
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const NAME_START = /[A-Za-z_:\u00C0-\uFFFF]/;
const NAME_CHAR = /[A-Za-z0-9_:.\-\u00B7\u00C0-\uFFFF]/;

/** Line ends become `\n`, as the XML standard asks. */
function lineEnds(s: string): string {
  return s.indexOf("\r") < 0 ? s : s.replace(/\r\n?/g, "\n");
}

export function parseXml(text: string): XmlElement {
  let i = 0;
  const n = text.length;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;

  const fail = (message: string): never => {
    throw new XmlError(message, i);
  };

  const decode = (raw: string, start: number): string => {
    let out = "";
    let k = 0;
    while (k < raw.length) {
      const amp = raw.indexOf("&", k);
      if (amp < 0) {
        out += raw.slice(k);
        break;
      }
      out += raw.slice(k, amp);
      const semi = raw.indexOf(";", amp);
      if (semi < 0) throw new XmlError("Unterminated entity reference", start + amp);
      const ref = raw.slice(amp + 1, semi);
      if (ref.startsWith("#")) {
        const code = ref[1] === "x" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
        const digits = ref[1] === "x" ? /^#x[0-9A-Fa-f]+$/ : /^#[0-9]+$/;
        if (!digits.test(ref) || !(code >= 1 && code <= 0x10ffff) || (code >= 0xd800 && code <= 0xdfff)) {
          throw new XmlError("Invalid character reference", start + amp);
        }
        out += String.fromCodePoint(code);
      } else if (ref in NAMED) {
        out += NAMED[ref];
      } else {
        throw new XmlError(`Entity '${ref}' not declared`, start + amp);
      }
      k = semi + 1;
    }
    return out;
  };

  const addText = (t: string) => {
    if (!t) return;
    const top = stack[stack.length - 1];
    if (!top) {
      if (t.trim() !== "") fail("Text outside the root element");
      return;
    }
    const last = top.items[top.items.length - 1];
    if (typeof last === "string") top.items[top.items.length - 1] = last + t;
    else top.items.push(t);
  };

  const readName = (): string => {
    const s = i;
    if (i >= n || !NAME_START.test(text[i])) fail("Expected a name");
    i++;
    while (i < n && NAME_CHAR.test(text[i])) i++;
    return text.slice(s, i);
  };

  const skipSpace = () => {
    while (i < n && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++;
  };

  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt < 0) {
      addText(decode(lineEnds(text.slice(i)), i));
      i = n;
      break;
    }
    if (lt > i) addText(decode(lineEnds(text.slice(i, lt)), i));
    i = lt;
    if (text.startsWith("<!--", i)) {
      const e = text.indexOf("-->", i + 4);
      if (e < 0) fail("Unterminated comment");
      i = e + 3;
    } else if (text.startsWith("<![CDATA[", i)) {
      const e = text.indexOf("]]>", i + 9);
      if (e < 0) fail("Unterminated CDATA section");
      if (!stack.length) fail("CDATA outside the root element");
      addText(lineEnds(text.slice(i + 9, e)));
      i = e + 3;
    } else if (text.startsWith("<?", i)) {
      const e = text.indexOf("?>", i + 2);
      if (e < 0) fail("Unterminated processing instruction");
      i = e + 2;
    } else if (text.startsWith("<!", i)) {
      fail("A document type declaration is not supported");
    } else if (text[i + 1] === "/") {
      i += 2;
      const name = readName();
      skipSpace();
      if (text[i] !== ">") fail("Expected '>'");
      i++;
      const top = stack.pop();
      if (!top || top.name !== name) fail("Opening and ending tag mismatch");
      top!.endEnd = i;
    } else {
      i++;
      const name = readName();
      const attrs: Record<string, string> = {};
      for (;;) {
        const before = i;
        skipSpace();
        if (text[i] === ">" || text.startsWith("/>", i)) break;
        if (i === before) fail("Expected whitespace");
        const a = readName();
        skipSpace();
        if (text[i] !== "=") fail("Expected '='");
        i++;
        skipSpace();
        const q = text[i];
        if (q !== '"' && q !== "'") fail("Expected a quoted value");
        const e = text.indexOf(q, i + 1);
        if (e < 0) fail("Unterminated attribute value");
        const raw = text.slice(i + 1, e);
        if (raw.includes("<")) fail("'<' in an attribute value");
        if (a in attrs) fail("Duplicate attribute");
        attrs[a] = decode(raw, i + 1).replace(/[\t\n\r]/g, " ");
        i = e + 1;
      }
      const empty = text[i] === "/";
      i += empty ? 2 : 1;
      if (i > n) fail("Unexpected end of file");
      const el: XmlElement = { name, attrs, items: [], startEnd: i, endEnd: i };
      const top = stack[stack.length - 1];
      if (top) top.items.push(el);
      else if (root) fail("Extra content at the end of the document");
      else root = el;
      if (!empty) stack.push(el);
    }
  }
  if (stack.length) fail("Premature end of data");
  if (!root) fail("No root element");
  return root!;
}
