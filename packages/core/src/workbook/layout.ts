/**
 * How a diagram type's data lays out as sheets (URS-WS-047, D-010), worked out from its authoring schema alone:
 * the diagram's own settings on a **Diagram** sheet, a sheet per list of items, a sheet per list inside those
 * items (with the parents' keys first), and one sheet with a `parent` column for a list that nests in itself.
 * Type-agnostic: no type is named; references and categories come from the schema's `$comment` hints.
 */
import type { JsonSchema } from '../registry/diagram-type.ts';

export type ColumnKind = 'text' | 'number' | 'integer' | 'boolean' | 'date' | 'choice' | 'ref' | 'refs' | 'list' | 'map' | 'json';

export interface ColumnSpec {
  /** Dotted path in the item, e.g. `label`, `style.fill`. */
  field: string;
  kind: ColumnKind;
  required: boolean;
  description?: string;
  /** Allowed values of a choice. */
  options?: readonly string[];
  /** For references: `collection[,collection][#key]` (URS-WEB-027). */
  ref?: string;
  /** For lists: the kind of each value. */
  item?: 'text' | 'number' | 'integer';
  /** Category, from the schema's `group:` hint (URS-WEB-028). */
  group: string;
  /** The schema of the value, for checking it. */
  schema: JsonSchema;
}

export interface SheetSpec {
  /** Display name, unique, at most 31 characters. */
  name: string;
  /** JSON Pointer pattern of its items, `*` for any index, e.g. `/nodes/*`, `/workflows/*\/steps/*`; `''` for the Diagram sheet. */
  pattern: string;
  /** The field that identifies an item among its siblings, if any. */
  key?: string;
  /** The property holding items of the same kind, for a list that nests in itself (one sheet, a `parent` column). */
  tree?: string;
  /** The sheets of the enclosing items, outermost first; their keys (or positions) come first in each row. */
  parents: string[];
  /** Where the items sit in the enclosing item (or the document), as a dotted path, e.g. `to`, `gate.records`. */
  prop: string;
  /** Whether the enclosing item (or the document) requires the list. */
  required?: boolean;
  columns: ColumnSpec[];
  /** The Diagram sheet: a field per row. */
  vertical?: boolean;
}

type S = JsonSchema;
const obj = (v: unknown): S | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as S) : undefined);
const typeOf = (s: S) => (Array.isArray(s.type) ? (s.type as string[]).find((t) => t !== 'null') : (s.type as string | undefined));
const tag = (s: S | undefined, key: string) => (typeof s?.$comment === 'string' ? s.$comment.split(' ').find((t) => t.startsWith(`${key}:`))?.slice(key.length + 1) : undefined);
const DATE = '^\\d{4}-\\d{2}-\\d{2}$';
/** Nested objects are dotted columns this many levels down; deeper ones are JSON. */
const DOTTED = 2;

/** A schema with its local `$ref` followed and `allOf` merged. */
export function resolve(root: S, s: S | undefined, depth = 0): S | undefined {
  if (!s || depth > 20) return s;
  if (typeof s.$ref === 'string' && s.$ref.startsWith('#')) {
    let at: unknown = root;
    for (const seg of s.$ref.slice(1).split('/').filter(Boolean)) at = obj(at)?.[seg.replace(/~1/g, '/').replace(/~0/g, '~')];
    const { $ref: _, ...rest } = s;
    return resolve(root, { ...obj(at), ...rest }, depth + 1);
  }
  if (!Array.isArray(s.allOf)) return s;
  const { allOf, ...rest } = s;
  return (allOf as S[]).map((a) => resolve(root, a, depth + 1) ?? {}).reduce<S>((m, a) => ({ ...m, ...a, properties: { ...obj(m.properties), ...obj(a.properties) } }), rest);
}

const words = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1);
const title = (name: string) => {
  const w = words(name);
  return w[0]!.toUpperCase() + w.slice(1);
};

/** What kind of column holds a value of this schema; undefined for a list of objects (a sheet of its own). */
function kindOf(root: S, s: S): Omit<ColumnSpec, 'field' | 'required' | 'group' | 'schema' | 'description'> | undefined {
  const ref = tag(s, 'ref');
  if (ref) return { kind: 'ref', ref };
  const alts = (Array.isArray(s.anyOf) ? s.anyOf : Array.isArray(s.oneOf) ? s.oneOf : undefined) as S[] | undefined;
  if (alts) {
    const all = alts.map((a) => resolve(root, a) ?? {});
    return all.every((a) => Array.isArray(a.enum) || a.const !== undefined) ? { kind: 'choice', options: all.flatMap((a) => (Array.isArray(a.enum) ? (a.enum as unknown[]).map(String) : [String(a.const)])) } : { kind: 'json' };
  }
  if (Array.isArray(s.enum)) return { kind: 'choice', options: (s.enum as unknown[]).map(String) };
  const t = typeOf(s);
  if (t === 'string') return { kind: s.pattern === DATE ? 'date' : 'text' };
  if (t === 'integer' || t === 'number') return { kind: t };
  if (t === 'boolean') return { kind: 'boolean' };
  if (t === 'array') {
    const items = resolve(root, obj(s.items)) ?? {};
    const it = typeOf(items);
    const refs = tag(items, 'ref');
    if (refs) return { kind: 'refs', ref: refs };
    if (it === 'string' || Array.isArray(items.enum)) return { kind: 'list', item: 'text' };
    if (it === 'number' || it === 'integer') return { kind: 'list', item: it };
    if (it === 'object' || obj(items.properties)) return undefined;
    return { kind: 'json' };
  }
  if (!obj(s.properties) && obj(s.additionalProperties)) {
    const v = resolve(root, obj(s.additionalProperties)) ?? {};
    return ['string', 'number', 'integer', 'boolean'].includes(typeOf(v) ?? '') || Array.isArray(v.enum) ? { kind: 'map' } : { kind: 'json' };
  }
  return { kind: 'json' };
}

/** The sheets for a type's authoring schema, in schema order: Diagram first, then each list before the lists inside it. */
export function layoutOf(schema: S): SheetSpec[] {
  const root = schema;
  const sheets: SheetSpec[] = [];
  const names = new Set<string>();
  const unique = (n: string) => {
    let name = n.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31);
    for (let k = 2; names.has(name.toLowerCase()); k++) name = `${n.slice(0, 28)} ${k}`;
    names.add(name.toLowerCase());
    return name;
  };
  const ENVELOPE = new Set(['$schema', 'version', 'type']);

  /** Columns of an object's own fields; lists of objects become sheets under `pattern`. */
  /** `within`: whether the enclosing object is itself required; a field of an optional object is not. */
  const columnsOf = (s: S, prefix: string, depth: number, pattern: string, parents: string[], owner: string | undefined, ref: string | undefined, within = true, group = 'general'): ColumnSpec[] => {
    const required = new Set(Array.isArray(s.required) ? (s.required as string[]) : []);
    return Object.entries(obj(s.properties) ?? {}).flatMap(([name, raw]) => {
      if (!prefix && depth === 0 && !owner && ENVELOPE.has(name)) return [];
      const r = obj(raw) ?? {};
      const p = resolve(root, r) ?? {};
      const field = prefix ? `${prefix}.${name}` : name;
      const kind = kindOf(root, p);
      const base = { field, required: within && required.has(name), group: tag(p, 'group') ?? tag(r, 'group') ?? group, schema: p, ...(typeof p.description === 'string' && { description: p.description }) };
      if (!kind) {
        // A list of objects: a tree when it holds items like its owner, else a sheet of its own.
        const itemsRaw = obj(p.items) ?? {};
        if (owner && ref && itemsRaw.$ref === ref && !prefix) return [];
        sheetFor(field, `${pattern}/${field.replace(/\./g, '/')}/*`, itemsRaw, parents, owner, base.required);
        return [];
      }
      if (kind.kind === 'json' && typeOf(p) === 'object' && obj(p.properties) && depth < DOTTED) return columnsOf(p, field, depth + 1, pattern, parents, owner, ref, base.required, base.group);
      return [{ ...base, ...kind }];
    });
  };

  const sheetFor = (prop: string, pattern: string, itemsRaw: S, parents: string[], owner: string | undefined, required: boolean) => {
    const item = resolve(root, itemsRaw) ?? {};
    const props = obj(item.properties) ?? {};
    const req = new Set(Array.isArray(item.required) ? (item.required as string[]) : []);
    const key = 'id' in props ? 'id' : ['code', 'name'].find((k) => k in props && req.has(k));
    const ref = typeof itemsRaw.$ref === 'string' ? itemsRaw.$ref : undefined;
    // Its own children of the same kind make it a tree.
    const tree = ref ? Object.entries(props).find(([, v]) => obj(obj(v)?.items)?.$ref === ref)?.[0] : undefined;
    const last = prop.split('.').pop()!;
    // A child sheet is named after its owner's own items: "Steps – verdicts", not the whole chain.
    const name = unique(owner ? `${cap(owner.split(' – ').pop()!)} – ${words(last)}` : title(last));
    const spec: SheetSpec = { name, pattern, prop, ...(required && { required }), ...(key && { key }), ...(tree && { tree }), parents, columns: [] };
    sheets.push(spec);
    spec.columns = columnsOf(item, '', 0, pattern, [...parents, name], name, ref);
  };

  const diagram: SheetSpec = { name: unique('Diagram'), pattern: '', prop: '', parents: [], columns: [], vertical: true };
  sheets.push(diagram);
  diagram.columns = columnsOf(resolve(root, root) ?? {}, '', 0, '', [], undefined, undefined);
  return sheets;
}
