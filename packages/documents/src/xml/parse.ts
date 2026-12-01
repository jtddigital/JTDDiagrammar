/**
 * A small XML reader for Office files (URS-WS-054, D-007): elements, attributes, text and CDATA, the five
 * predefined entities and character references. Untrusted input: a DTD or entity declaration is refused, so
 * nothing can expand or reach outside; comments and processing instructions are skipped.
 */
export interface XmlElement {
  /** Qualified name as written, e.g. `x:row`; `local` is without the prefix. */
  name: string;
  local: string;
  attrs: Record<string, string>;
  children: (XmlElement | string)[];
}

export class XmlError extends Error {}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decode = (s: string) =>
  s.includes('&')
    ? s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e: string) => {
        if (e[0] === '#') {
          const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
          return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�';
        }
        const v = ENTITIES[e];
        if (v === undefined) throw new XmlError(`unknown entity ${m}`);
        return v;
      })
    : s;

const local = (name: string) => name.slice(name.indexOf(':') + 1);

/** The document's root element. */
export function parseXml(text: string): XmlElement {
  const root: XmlElement = { name: '', local: '', attrs: {}, children: [] };
  const stack = [root];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) {
      push(text.slice(i));
      break;
    }
    if (lt > i) push(text.slice(i, lt));
    if (text.startsWith('<!--', lt)) {
      i = end(text.indexOf('-->', lt), 'comment') + 3;
    } else if (text.startsWith('<![CDATA[', lt)) {
      const e = end(text.indexOf(']]>', lt), 'CDATA');
      top().children.push(text.slice(lt + 9, e));
      i = e + 3;
    } else if (text.startsWith('<?', lt)) {
      i = end(text.indexOf('?>', lt), 'processing instruction') + 2;
    } else if (text.startsWith('<!', lt)) {
      throw new XmlError('DTDs and entity declarations are not allowed');
    } else if (text[lt + 1] === '/') {
      const gt = end(text.indexOf('>', lt), 'end tag');
      const name = text.slice(lt + 2, gt).trim();
      const open = stack.pop();
      if (!open || open === root || open.name !== name) throw new XmlError(`unexpected </${name}>`);
      i = gt + 1;
    } else {
      const gt = tagEnd(text, lt);
      const self = text[gt - 1] === '/';
      const body = text.slice(lt + 1, self ? gt - 1 : gt);
      const m = /^([^\s/>]+)/.exec(body);
      if (!m) throw new XmlError('bad tag');
      const attrs: Record<string, string> = {};
      for (const a of body.slice(m[1]!.length).matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[a[1]!] = decode(a[3] ?? a[4] ?? '');
      const el: XmlElement = { name: m[1]!, local: local(m[1]!), attrs, children: [] };
      top().children.push(el);
      if (!self) stack.push(el);
      i = gt + 1;
    }
  }
  if (stack.length !== 1) throw new XmlError(`<${top().name}> is not closed`);
  const doc = root.children.find((c): c is XmlElement => typeof c !== 'string');
  if (!doc) throw new XmlError('no root element');
  return doc;

  function top() {
    return stack[stack.length - 1]!;
  }
  function push(s: string) {
    if (stack.length > 1) top().children.push(decode(s));
  }
  function end(at: number, what: string) {
    if (at < 0) throw new XmlError(`unclosed ${what}`);
    return at;
  }
}

/** The `>` closing a start tag, skipping quoted attribute values. */
function tagEnd(text: string, from: number): number {
  let q = '';
  for (let k = from + 1; k < text.length; k++) {
    const c = text[k];
    if (q) {
      if (c === q) q = '';
    } else if (c === '"' || c === "'") q = c;
    else if (c === '>') return k;
  }
  throw new XmlError('unclosed tag');
}

/** Child elements with a local name. */
export const kids = (el: XmlElement | undefined, name?: string): XmlElement[] => (el ? el.children.filter((c): c is XmlElement => typeof c !== 'string' && (!name || c.local === name)) : []);

/** The first child element with a local name. */
export const kid = (el: XmlElement | undefined, name: string): XmlElement | undefined => kids(el, name)[0];

/** All the text inside an element, nested text included. */
export const textOf = (el: XmlElement | undefined): string => (el ? el.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('') : '');
