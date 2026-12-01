/**
 * Every item of a document, by sheet (URS-WS-047): its place in the source, its enclosing items' keys (or
 * positions), and in a tree its parent's key. Shared by export and import, so both see the same rows.
 */
import type { SheetSpec } from './layout.ts';

export type Item = Record<string, unknown>;

export interface Ancestor {
  sheet: string;
  /** The enclosing item's key value, if its sheet has a key. */
  key?: string;
  /** Its position among its siblings, from 1. */
  pos: number;
}

export interface Row {
  ptr: string;
  item: Item;
  ancestors: Ancestor[];
  /** In a tree: the parent item's key; undefined at the top. */
  parent?: string;
  /** Position among its siblings, from 1. */
  pos: number;
}

const esc = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1');
export const ptrOf = (...segs: (string | number)[]) => segs.map((s) => `/${esc(String(s))}`).join('');
const dotted = (field: string) => field.split('.');

/** The value at a dotted field path. */
export const get = (o: unknown, field: string): unknown => dotted(field).reduce<unknown>((v, k) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Item)[k] : undefined), o);

const isItem = (v: unknown): v is Item => !!v && typeof v === 'object' && !Array.isArray(v);
const keyOf = (s: SheetSpec, item: Item) => (s.key && (typeof item[s.key] === 'string' || typeof item[s.key] === 'number') ? String(item[s.key]) : undefined);

/** Rows by sheet name, sheets in layout order (each after the sheets of the items enclosing it). */
export function rowsOf(doc: unknown, layout: readonly SheetSpec[]): Map<string, Row[]> {
  const out = new Map<string, Row[]>();
  const byName = new Map(layout.map((s) => [s.name, s]));
  for (const s of layout) {
    if (s.vertical) continue;
    const rows: Row[] = [];
    const owners: { ptr: string; item: unknown; ancestors: Ancestor[] }[] = s.parents.length
      ? (out.get(s.parents.at(-1)!) ?? []).map((r) => ({ ptr: r.ptr, item: r.item, ancestors: [...r.ancestors, { sheet: s.parents.at(-1)!, ...(keyOf(byName.get(s.parents.at(-1)!)!, r.item) !== undefined && { key: keyOf(byName.get(s.parents.at(-1)!)!, r.item) }), pos: r.pos }] }))
      : [{ ptr: '', item: doc, ancestors: [] }];
    for (const o of owners) {
      const walk = (list: unknown, base: string, parent: string | undefined) => {
        if (!Array.isArray(list)) return;
        list.forEach((item, i) => {
          if (!isItem(item)) return;
          const ptr = `${base}/${i}`;
          rows.push({ ptr, item, ancestors: o.ancestors, ...(parent !== undefined && { parent }), pos: i + 1 });
          if (s.tree) walk(item[s.tree], `${ptr}/${esc(s.tree)}`, keyOf(s, item));
        });
      };
      walk(get(o.item, s.prop), o.ptr + ptrOf(...dotted(s.prop)), undefined);
    }
    out.set(s.name, rows);
  }
  return out;
}

/** Header of an enclosing item's key (or position) column, e.g. `Workflows id`, `Shared actions #`. */
export const ancestorHeader = (sheet: SheetSpec | undefined, name: string) => `${name.split(' – ').pop()!.replace(/^./, (c) => c.toUpperCase())} ${sheet?.key ?? '#'}`;
/** Header of a tree's parent column. */
export const PARENT = 'Parent';
/** Header of the hidden column holding each row's place in the source. */
export const PTR = '_source';
/** Suffix of a read-only column's header. */
export const CALCULATED = ' (calculated)';
