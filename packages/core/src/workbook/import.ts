/**
 * A data workbook back into a diagram (URS-WS-050..053, D-010). Each row finds its item by key, else by its place
 * in the source (the hidden column), else is a new item; the row order is the order in the source; a tree is
 * rebuilt from its Parent column. A blank cell clears its field. Missing columns, sheets and rows keep the
 * current data or remove it, as asked. Values that do not fit are reported by cell and not written.
 */
import type { Registry } from '../registry/registry.ts';
import { blank, fromCell, type Cell } from './cells.ts';
import { ABOUT, fingerprint, FORMAT, LISTS } from './export.ts';
import { layoutOf, type ColumnSpec, type SheetSpec } from './layout.ts';
import { ancestorHeader, CALCULATED, get, PARENT, PTR, rowsOf, type Item } from './rows.ts';

export interface SheetIn {
  name: string;
  rows: readonly (readonly Cell[])[];
}

export interface ImportOptions {
  /** What a column or sheet the workbook lacks does to the fields it would hold: keep them (default) or remove them. */
  columns?: 'keep' | 'remove';
  /** What a row the workbook lacks does to its item: keep it (default) or remove it. */
  rows?: 'keep' | 'remove';
}

export interface ImportProblem {
  /** Where, e.g. `Tasks!E7`, or a sheet name. */
  at: string;
  message: string;
}

export interface SheetCount {
  sheet: string;
  added: number;
  changed: number;
  removed: number;
}

export type ImportResult =
  | {
      doc: Item;
      type: string;
      problems: ImportProblem[];
      /** Things left aside or worth knowing: unknown sheets and columns, a source changed after the export. */
      notes: string[];
      counts: SheetCount[];
      /** The cell a JSON Pointer of the new document came from, for its diagnostics, e.g. `Tasks!E7`. */
      cellOf(pointer: string): string | undefined;
    }
  | { refused: string };

const letter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + letter(i % 26));
const text = (v: Cell) => (v === undefined ? '' : typeof v === 'object' ? v.day : String(v)).trim();
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const isItem = (v: unknown): v is Item => !!v && typeof v === 'object' && !Array.isArray(v);

/** Set (or with `undefined` remove) a dotted field, making and pruning the objects on the way. */
function put(item: Item, field: string, value: unknown) {
  const path = field.split('.');
  const stack: Item[] = [item];
  let o = item;
  for (const k of path.slice(0, -1)) {
    if (!isItem(o[k])) {
      if (value === undefined) return;
      o[k] = {};
    }
    o = o[k] as Item;
    stack.push(o);
  }
  if (value === undefined) delete o[path.at(-1)!];
  else o[path.at(-1)!] = value;
  // An object left empty by a removal goes too.
  for (let k = path.length - 2; k >= 0 && value === undefined; k--) if (Object.keys(stack[k + 1]!).length === 0) delete stack[k]![path[k]!];
}

/** The About sheet: its settings and which sheet holds which list. */
function about(sheets: readonly SheetIn[]) {
  const rows = sheets.find((s) => s.name === ABOUT)?.rows ?? [];
  const get1 = (k: string) => text(rows.find((r) => text(r[0]) === k)?.[1]);
  return { format: get1('format'), type: get1('type'), fingerprint: get1('fingerprint'), sheets: new Map(rows.filter((r) => text(r[0]) === 'sheet').map((r) => [text(r[2]) === '/' ? '' : text(r[2]), text(r[1])])) };
}

export function importWorkbook(sheets: readonly SheetIn[], current: { doc?: unknown; text?: string }, reg: Registry, opts: ImportOptions = {}): ImportResult {
  const colPolicy = opts.columns ?? 'keep';
  const rowPolicy = opts.rows ?? 'keep';
  const a = about(sheets);
  if (a.format && a.format !== FORMAT) return { refused: 'This workbook was not made by a diagram data export.' };
  const currentType = (current.doc as { type?: unknown } | undefined)?.type;
  const typeId = a.type || (typeof currentType === 'string' ? currentType : '');
  const type = reg.type(typeId);
  if (!type) return { refused: typeId ? `This workbook holds a “${typeId}” diagram, a type this app does not know.` : 'This workbook does not say what type of diagram it holds (its About sheet is missing).' };
  if (current.doc !== undefined && typeof currentType === 'string' && currentType !== typeId) return { refused: `This workbook holds a “${typeId}” diagram; the open file is a “${currentType}” diagram.` };

  const layout = layoutOf(type.schema);
  const byName = new Map(layout.map((s) => [s.name, s]));
  const old = current.doc === undefined ? { version: '1', type: typeId } : (current.doc as Item);
  const doc: Item = clone(old);
  const problems: ImportProblem[] = [];
  const notes: string[] = [];
  const counts: SheetCount[] = [];
  /** Where each item came from (sheet, row), and each sheet's column letters by field. */
  const origin = new Map<Item, { sheet: string; row: number }>();
  const letters = new Map<string, Map<string, string>>();

  if (a.fingerprint && current.text !== undefined && a.fingerprint !== fingerprint(current.text)) notes.push('The diagram changed after this workbook was exported; rows are matched to items by key.');
  // Each layout sheet's sheet in the workbook: by the About sheet's map, else by name.
  const sheetFor = (s: SheetSpec) => sheets.find((w) => w.name === (a.sheets.get(s.pattern) ?? s.name));
  const known = new Set([ABOUT, LISTS, ...layout.map((s) => sheetFor(s)?.name).filter(Boolean)]);
  for (const w of sheets) if (!known.has(w.name)) notes.push(`Sheet “${w.name}” is not part of a ${type.title.toLowerCase()} and was left aside.`);

  /** Apply a row's cells to an item; `header` maps fields to column indexes. */
  const fill = (s: SheetSpec, sheetName: string, item: Item, cells: readonly Cell[], header: Map<string, number>, y: number, isNew: boolean) => {
    for (const c of s.columns) {
      const x = header.get(c.field);
      if (x === undefined) {
        if (colPolicy === 'remove' && !c.required && c.field !== s.key) put(item, c.field, undefined);
        continue;
      }
      const v = cells[x];
      const at = `${sheetName}!${letter(x)}${y + 1}`;
      if (blank(v)) {
        if (c.required) {
          if (isNew || get(item, c.field) === undefined) problems.push({ at, message: `${c.field} is required.` });
          else problems.push({ at, message: `${c.field} is required, so it was not cleared.` });
        } else put(item, c.field, undefined);
        continue;
      }
      const r = fromCell(c, v);
      if ('problem' in r) problems.push({ at, message: `${c.field}: ${r.problem}` });
      else put(item, c.field, r.value);
    }
  };

  // The Diagram sheet: a field per row.
  for (const s of layout.filter((x) => x.vertical)) {
    const w = sheetFor(s);
    if (!w) {
      if (colPolicy === 'remove') for (const c of s.columns) if (!c.required) put(doc, c.field, undefined);
      continue;
    }
    const header = new Map<string, number>();
    const cells: Cell[] = [];
    w.rows.forEach((r, y) => {
      if (y === 0) return;
      const f = text(r[0]);
      if (!f) return;
      if (!s.columns.some((c) => c.field === f)) return notes.push(`${w.name}: “${f}” is not a setting of a ${type.title.toLowerCase()} and was left aside.`);
      header.set(f, y);
      cells[y] = r[1];
    });
    // Rows stand in for columns here: the value of row y is in column B.
    for (const c of s.columns) {
      const y = header.get(c.field);
      if (y === undefined) {
        if (colPolicy === 'remove' && !c.required) put(doc, c.field, undefined);
        continue;
      }
      const v = cells[y];
      const at = `${w.name}!B${y + 1}`;
      if (blank(v)) {
        if (c.required) problems.push({ at, message: `${c.field} is required.` });
        else put(doc, c.field, undefined);
        continue;
      }
      const r = fromCell(c, v);
      if ('problem' in r) problems.push({ at, message: `${c.field}: ${r.problem}` });
      else put(doc, c.field, r.value);
    }
    letters.set(s.name, new Map([...header].map(([f, y]) => [f, `B${y + 1}`])));
  }

  // The lists, enclosing ones first, so their items are in place when the lists inside them are read.
  const original = rowsOf(doc, layout);
  for (const s of layout) {
    if (s.vertical) continue;
    const w = sheetFor(s);
    const before = original.get(s.name) ?? [];
    // Each enclosing item (or the document) and its list.
    const owners = s.parents.length ? (rowsOf(doc, layout).get(s.parents.at(-1)!) ?? []) : [{ ptr: '', item: doc, ancestors: [], pos: 1 }];
    if (!w) {
      if (colPolicy === 'remove' && before.length) {
        for (const o of owners) put(o.item, s.prop, s.required ? [] : undefined);
        counts.push({ sheet: s.name, added: 0, changed: 0, removed: before.length });
      }
      continue;
    }
    const head = (w.rows[0] ?? []).map(text);
    const header = new Map<string, number>();
    head.forEach((h, x) => {
      if (!h) return;
      if (s.columns.some((c) => c.field === h)) header.set(h, x);
      else if (h !== PTR && h !== PARENT && !h.endsWith(CALCULATED) && !s.parents.some((p) => ancestorHeader(byName.get(p), p) === h)) notes.push(`${w.name}: column “${h}” is not a field here and was left aside.`);
    });
    letters.set(s.name, new Map([...header].map(([f, x]) => [f, letter(x)])));
    const ancestorCols = s.parents.map((p) => head.indexOf(ancestorHeader(byName.get(p), p)));
    const parentCol = head.indexOf(PARENT);
    const ptrCol = head.indexOf(PTR);
    const keyCol = s.key ? header.get(s.key) : undefined;
    const ownerRows = s.parents.length ? (rowsOf(doc, layout).get(s.parents.at(-1)!) ?? []) : [];
    const ownerSheet = s.parents.length ? byName.get(s.parents.at(-1)!) : undefined;
    const oldByPtr = new Map(before.map((r) => [r.ptr, r.item]));
    /** Every item of this list, per owner, as it was (all levels of a tree): candidates for matching. */
    const pool = new Map<unknown, Item[]>();
    const flat = (list: unknown): Item[] => (Array.isArray(list) ? list.filter(isItem).flatMap((i) => [i, ...(s.tree ? flat(i[s.tree]) : [])]) : []);
    for (const o of owners) {
      const items = flat(get(o.item, s.prop));
      if (items.length) pool.set(o.item, items);
    }
    const claimed = new Set<Item>();
    const placed = new Map<unknown, { item: Item; parent?: string; y: number }[]>();
    let added = 0;
    let changed = 0;
    w.rows.forEach((cells, y) => {
      if (y === 0 || cells.every((c) => blank(c))) return;
      // The enclosing item: the one whose key (or position) and own enclosing items the row names.
      let owner: unknown = doc;
      if (s.parents.length) {
        const want = ancestorCols.map((x) => (x < 0 ? '' : text(cells[x])));
        const match = ownerRows.filter((o) => {
          const own = ownerSheet?.key ? String(o.item[ownerSheet.key] ?? '') : String(o.pos);
          return want.at(-1) === own && o.ancestors.every((an, k) => !want[k] || want[k] === (an.key ?? String(an.pos)));
        });
        if (match.length !== 1) {
          const x = ancestorCols.at(-1) ?? -1;
          problems.push({ at: `${w.name}!${x < 0 ? 'A' : letter(x)}${y + 1}`, message: match.length ? `More than one ${s.parents.at(-1)!.toLowerCase()} item matches “${want.at(-1)}”; the row was left aside.` : `No ${s.parents.at(-1)!.toLowerCase()} item “${want.at(-1) || '(blank)'}”; the row was left aside.` });
          return;
        }
        owner = match[0]!.item;
      }
      // Its item: by key, else by its place in the source, else a new one.
      const candidates = pool.get(owner) ?? [];
      const key = keyCol !== undefined ? text(cells[keyCol]) : '';
      let item = key ? candidates.find((c) => !claimed.has(c) && String(c[s.key!] ?? '') === key) : undefined;
      const ptr = ptrCol >= 0 ? text(cells[ptrCol]) : '';
      if (!item && ptr && oldByPtr.has(ptr) && !claimed.has(oldByPtr.get(ptr)!)) {
        const at = oldByPtr.get(ptr)!;
        // A keyed item found by place keeps its key only if the row has none.
        if (!key || !s.key || at[s.key] === undefined || String(at[s.key]) === key) item = at;
      }
      const isNew = !item;
      const snapshot = item ? JSON.stringify(item) : '';
      item ??= {};
      claimed.add(item);
      fill(s, w.name, item, cells, header, y, isNew);
      if (isNew) added++;
      else if (JSON.stringify(item) !== snapshot) changed++;
      origin.set(item, { sheet: w.name, row: y });
      const parent = s.tree && parentCol >= 0 ? text(cells[parentCol]) || undefined : undefined;
      placed.set(owner, [...(placed.get(owner) ?? []), { item, ...(parent && { parent }), y }]);
    });

    // Rebuild each owner's list: the rows in order, then what was not in the workbook, kept in place or removed.
    let removed = 0;
    for (const o of new Set([...pool.keys(), ...placed.keys()])) {
      const rows = placed.get(o) ?? [];
      const missing = (pool.get(o) ?? []).filter((c) => !claimed.has(c));
      if (rowPolicy === 'remove') removed += missing.length;
      const kept = rowPolicy === 'keep' ? missing : [];
      let list: Item[];
      if (s.tree) {
        const tree = s.tree;
        const all = [...rows.map((r) => r.item), ...kept];
        const byKey = new Map(all.filter((i) => s.key && i[s.key] !== undefined).map((i) => [String(i[s.key!]), i]));
        // Each kept item stays under its old parent.
        const oldParent = new Map(before.map((r) => [r.item, r.parent]));
        for (const i of all) delete i[tree];
        const roots: Item[] = [];
        const attach = (i: Item, parent: string | undefined, y: number | undefined) => {
          const p = parent !== undefined ? byKey.get(parent) : undefined;
          if (parent !== undefined && (!p || p === i)) {
            if (y !== undefined) problems.push({ at: `${w.name}!${letter(parentCol)}${y + 1}`, message: `No item “${parent}” to put this one inside; it was put at the top level.` });
            roots.push(i);
            return;
          }
          if (p) p[tree] = [...((p[tree] as Item[] | undefined) ?? []), i];
          else roots.push(i);
        };
        for (const r of rows) attach(r.item, r.parent, r.y);
        for (const k of kept) attach(k, oldParent.get(k), undefined);
        // A loop through Parent would lose its items: break it at the top.
        const reach = new Set<Item>();
        const walk = (i: Item) => {
          if (reach.has(i)) return;
          reach.add(i);
          for (const c of (i[tree] as Item[] | undefined) ?? []) walk(c);
        };
        roots.forEach(walk);
        for (const i of all)
          if (!reach.has(i)) {
            for (const p of all) if (Array.isArray(p[tree])) p[tree] = (p[tree] as Item[]).filter((c) => c !== i);
            roots.push(i);
            walk(i);
            problems.push({ at: w.name, message: `Items whose Parent leads round in a loop were put at the top level (${String(i[s.key ?? ''] ?? '')}).` });
          }
        for (const i of all) if (Array.isArray(i[tree]) && !(i[tree] as Item[]).length) delete i[tree];
        list = roots;
      } else {
        list = rows.map((r) => r.item);
        // A kept item goes back to its old place in the list.
        const was = pool.get(o) ?? [];
        for (const k of kept) list.splice(Math.min(was.indexOf(k), list.length), 0, k);
      }
      // A list the enclosing item requires stays, even empty.
      if (list.length || s.required) put(o as Item, s.prop, list);
      else put(o as Item, s.prop, undefined);
    }
    counts.push({ sheet: s.name, added, changed, removed });
  }

  const cellOf = (pointer: string) => {
    let best: { ptr: string; item: Item; sheet: SheetSpec } | undefined;
    for (const [name, rows] of rowsOf(doc, layout))
      for (const r of rows) if ((pointer === r.ptr || pointer.startsWith(`${r.ptr}/`)) && (!best || r.ptr.length > best.ptr.length)) best = { ...r, sheet: byName.get(name)! };
    if (!best) {
      // A setting of the diagram: its row on the Diagram sheet.
      const segs = pointer.split('/').slice(1);
      const l = layout.find((x) => x.vertical);
      for (let k = segs.length; k > 0 && l; k--) {
        const cell = letters.get(l.name)?.get(segs.slice(0, k).join('.'));
        if (cell) return `${l.name}!${cell}`;
      }
      return undefined;
    }
    const o = origin.get(best.item);
    if (!o) return undefined;
    const field = pointer.slice(best.ptr.length).split('/').slice(1).join('.');
    const col = field ? letters.get(best.sheet.name)?.get(field) : undefined;
    return `${o.sheet}!${col ?? 'A'}${o.row + 1}`;
  };
  return { doc, type: typeId, problems, notes, counts, cellOf };
}

export type { ColumnSpec };
