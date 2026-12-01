/**
 * A diagram's data as workbook sheets (URS-WS-047..049, D-010): the sheets of its type's layout with the fields
 * chosen, drop-down lists, read-only columns of what the app works out, a hidden Lists sheet and a hidden,
 * protected About sheet. The result is plain data for the workbook writer, so core stays free of file formats.
 */
import { compileBestEffort } from '../best-effort.ts';
import type { Registry } from '../registry/registry.ts';
import { toCell, type Cell } from './cells.ts';
import { layoutOf, type ColumnSpec, type SheetSpec } from './layout.ts';
import { ancestorHeader, CALCULATED, get, PARENT, PTR, rowsOf, type Row } from './rows.ts';

export interface WorkbookColumn {
  format?: 'general' | 'text' | 'date';
  readOnly?: boolean;
  hidden?: boolean;
  note?: { title: string; text: string };
  list?: { range: string } | { values: readonly string[] };
}

export interface WorkbookSheet {
  name: string;
  rows: Cell[][];
  header?: boolean;
  columns?: (WorkbookColumn | undefined)[];
  hidden?: boolean | 'very';
  protect?: boolean;
}

/** The fields chosen per sheet; `false` leaves the sheet out. Keys and required fields are always included. */
export type Selection = Record<string, readonly string[] | false>;

export interface ExportOptions {
  selection?: Selection;
  /** Sheets without rows, for filling in (URS-WS-048). */
  template?: boolean;
  /** The source text, for the fingerprint (URS-WS-052). */
  text?: string;
  file?: string;
  /** Time of the export, ISO 8601. */
  now?: string;
}

export const ABOUT = 'About';
export const LISTS = 'Lists';
export const FORMAT = 'jtd-diagram-data';

/** FNV-1a of the source text, as hex: enough to tell whether it changed after the export. */
export const fingerprint = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
};

const letter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + letter(i % 26));
const quote = (name: string) => `'${name.replace(/'/g, "''")}'`;

/** Required fields, keys among them, are always exported; an optional key (e.g. a link's id) only when used. */
const locked = (_s: SheetSpec, c: ColumnSpec) => c.required;

/** The type of a document, from the registry. */
export const typeOf = (doc: unknown, reg: Registry) => {
  const id = (doc as { type?: unknown } | undefined)?.type;
  return typeof id === 'string' ? reg.type(id) : undefined;
};

/**
 * The default choice (URS-WS-048): on each sheet, the fields the diagram uses, its key and required fields; sheets
 * at the top always, sheets inside items when they have rows.
 */
export function defaultSelection(doc: unknown, layout: readonly SheetSpec[]): Selection {
  const rows = rowsOf(doc, layout);
  return Object.fromEntries(
    layout.map((s) => {
      const items = s.vertical ? [doc] : (rows.get(s.name) ?? []).map((r) => r.item);
      if (!s.vertical && s.parents.length && !items.length) return [s.name, false];
      return [s.name, s.columns.filter((c) => locked(s, c) || items.some((i) => get(i, c.field) !== undefined)).map((c) => c.field)];
    }),
  );
}

/** The workbook's sheets for a document. */
export function exportWorkbook(doc: unknown, reg: Registry, opts: ExportOptions = {}): WorkbookSheet[] {
  const type = typeOf(doc, reg);
  if (!type) throw new Error('The source has no known diagram type');
  const layout = layoutOf(type.schema);
  const selection = opts.selection ?? defaultSelection(doc, layout);
  const rows = rowsOf(doc, layout);
  const byName = new Map(layout.map((s) => [s.name, s]));
  const chosen = (s: SheetSpec) => {
    const pick = selection[s.name];
    if (pick === false) return undefined;
    const want = new Set(pick ?? []);
    return s.columns.filter((c) => locked(s, c) || want.has(c.field));
  };
  // What the app works out, by source pointer: the drawing's table cells (e.g. a Gantt chart's dates and WBS).
  const ir = compileBestEffort(doc, reg).ir;
  const tableColumns = ir?.timeline?.columns ?? [];
  const cellsAt = new Map((ir?.nodes ?? []).filter((n) => n.src && n.cells).map((n) => [n.src!, n.cells!]));

  // Columns of every sheet first, so drop-downs can point at another sheet's key column.
  interface Col {
    header: string;
    spec?: ColumnSpec;
    out: WorkbookColumn;
    value(r: Row | undefined): Cell;
  }
  const lists: { name: string; values: string[] }[] = [];
  const plan = layout.flatMap((s) => {
    const cols = chosen(s);
    return cols ? [{ s, cols }] : [];
  });
  const keyColumn = new Map<string, number>();
  const sheets: { s: SheetSpec; cols: Col[] }[] = plan.map(({ s, cols }) => {
    const out: Col[] = [];
    if (!s.vertical) {
      s.parents.forEach((p, k) => out.push({ header: ancestorHeader(byName.get(p), p), out: { format: 'text', note: { title: 'Belongs to', text: `The ${p.toLowerCase()} item this row belongs to: its ${byName.get(p)?.key ?? 'position (1, 2, …)'}.` } }, value: (r) => (r ? (r.ancestors[k]?.key ?? r.ancestors[k]?.pos) : undefined) }));
      if (s.tree) out.push({ header: PARENT, out: { format: 'text', note: { title: PARENT, text: `The ${s.key} of the item this one sits inside; blank at the top level.` } }, value: (r) => r?.parent });
    }
    for (const c of cols) {
      if (c.field === s.key) keyColumn.set(s.name, out.length);
      out.push({ header: c.field, spec: c, out: { ...(c.kind === 'date' ? { format: 'date' } : ['text', 'ref', 'choice', 'list', 'refs', 'map', 'json'].includes(c.kind) ? { format: 'text' } : {}), note: { title: c.field, text: `${c.required ? 'Required. ' : ''}${c.description ?? ''}`.trim() || c.field } }, value: (r) => (r ? toCell(c, get(r.item, c.field)) : undefined) });
    }
    if (!s.vertical && tableColumns.length && (rows.get(s.name) ?? []).some((r) => cellsAt.has(r.ptr)))
      for (const t of tableColumns) out.push({ header: `${t.label}${CALCULATED}`, out: { readOnly: true, note: { title: t.label, text: 'Worked out by the app; ignored when the workbook is imported.' } }, value: (r) => (r ? cellsAt.get(r.ptr)?.[t.id] : undefined) });
    if (!s.vertical) out.push({ header: PTR, out: { hidden: true, format: 'text' }, value: (r) => r?.ptr });
    return { s, cols: out };
  });
  const present = new Set(sheets.map((x) => x.s.name));

  // Drop-downs: choices and yes/no from their values; references from the target sheet's key column, else a list.
  const listRange = (name: string, values: readonly string[]) => {
    let at = lists.findIndex((l) => l.name === name);
    if (at < 0) at = lists.push({ name, values: [...values] }) - 1;
    return { range: `${quote(LISTS)}!$${letter(at)}$2:$${letter(at)}$${values.length + 1}` };
  };
  for (const { cols } of sheets)
    for (const col of cols) {
      const c = col.spec;
      if (!c) continue;
      if (c.kind === 'choice' && c.options) col.out.list = c.options.join(',').length <= 255 && !c.options.some((o) => o.includes(',')) ? { values: c.options } : listRange(c.field, c.options);
      else if (c.kind === 'boolean') col.out.list = { values: ['TRUE', 'FALSE'] };
      else if (c.kind === 'ref' && c.ref) {
        const [names = '', key = 'id'] = c.ref.split('#');
        const targets = layout.filter((t) => !t.vertical && names.split(',').includes(t.prop.split('.').pop()!) && t.key === key);
        const target = targets.length === 1 && present.has(targets[0]!.name) ? targets[0]! : undefined;
        if (target && keyColumn.has(target.name)) {
          const x = letter(keyColumn.get(target.name)!);
          col.out.list = { range: `${quote(target.name)}!$${x}$2:$${x}$1048576` };
        } else {
          const values = [...new Set(targets.flatMap((t) => (rows.get(t.name) ?? []).map((r) => r.item[key]).filter((v): v is string => typeof v === 'string')))];
          if (values.length) col.out.list = listRange(`${c.field} (${c.ref})`, values);
        }
      }
    }

  const out: WorkbookSheet[] = sheets.map(({ s, cols }) => {
    if (s.vertical) {
      // The Diagram sheet: a field per row.
      const fields = cols.filter((c) => c.spec);
      return {
        name: s.name,
        header: true,
        columns: [{ format: 'text' }, { format: 'text', note: { title: 'Value', text: 'The setting; leave it blank to clear it. Lists take one value per line.' } }, { readOnly: true }],
        rows: [['Field', 'Value', 'About'], ...fields.map((c) => [c.header, opts.template ? undefined : c.value({ ptr: '', item: doc as Record<string, unknown>, ancestors: [], pos: 1 }), c.spec!.description])],
      };
    }
    const data = opts.template ? [] : (rows.get(s.name) ?? []);
    return { name: s.name, header: true, columns: cols.map((c) => c.out), rows: [cols.map((c) => c.header), ...data.map((r) => cols.map((c) => c.value(r)))] };
  });
  if (lists.length) out.push({ name: LISTS, hidden: true, rows: [lists.map((l) => l.name), ...Array.from({ length: Math.max(...lists.map((l) => l.values.length)) }, (_, i) => lists.map((l) => l.values[i]))] });
  out.push({
    name: ABOUT,
    hidden: 'very',
    protect: true,
    rows: [
      ['format', FORMAT],
      ['format version', '1'],
      ['type', type.id],
      ['source version', String((doc as { version?: unknown }).version ?? '1')],
      ['file', opts.file ?? ''],
      ['exported', opts.now ?? ''],
      ['fingerprint', opts.text === undefined ? '' : fingerprint(opts.text)],
      ['template', opts.template ? 'yes' : 'no'],
      ...sheets.map(({ s }) => ['sheet', s.name, s.pattern || '/']),
    ],
  });
  return out;
}
