/**
 * An Excel workbook reader (.xlsx, SpreadsheetML), built in the repo (D-007, URS-WS-054): every sheet's cells as
 * text, numbers, yes/no or dates (a number whose format is a date format), formulas as their last value. Bounded
 * for untrusted files: the zip limits, no DTDs, and at most `cells` cells.
 */
import { unzip, type Inflate, type ZipLimits } from '../zip/read.ts';
import { fromUtf8 } from '../utf8.ts';
import { kid, kids, parseXml, textOf, type XmlElement } from '../xml/parse.ts';

/** A date cell, as `YYYY-MM-DD`. */
export interface Day {
  day: string;
}
export type CellValue = string | number | boolean | Day;

export interface ReadSheet {
  name: string;
  hidden: boolean;
  /** Rows from the first, each a row of cells from column A; empty cells are undefined (never holes). */
  rows: (CellValue | undefined)[][];
}

export class WorkbookError extends Error {}

export const MAX_CELLS = 200_000;

/** Built-in number formats that are dates (ECMA-376 §18.8.30). */
const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** Whether a custom number format shows a date: d, m, y, h or s outside quotes, escapes and brackets. */
export const isDateFormat = (code: string) => /[dmyhs]/i.test(code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ''));

/** Column index of a cell reference: A1 → 0, AA3 → 26. */
export const columnIndex = (ref: string): number => {
  let n = 0;
  for (const c of /^[A-Z]+/.exec(ref)?.[0] ?? 'A') n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
};

/** A serial date as `YYYY-MM-DD` (the 1900 system counts from 1899-12-30; the 1904 one from 1904-01-01). */
export const serialDay = (serial: number, in1904 = false): string => new Date(Date.UTC(in1904 ? 1904 : 1899, in1904 ? 0 : 11, in1904 ? 1 : 30) + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10);

const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
/** A relationship target as a path in the archive. */
const resolve = (base: string, target: string) => {
  const parts = (target.startsWith('/') ? target.slice(1) : dirOf(base) + target).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.') out.push(p);
  }
  return out.join('/');
};

export async function readWorkbook(bytes: Uint8Array, inflate?: Inflate, limits?: { zip?: ZipLimits; cells?: number }): Promise<ReadSheet[]> {
  let files: Map<string, Uint8Array>;
  try {
    files = await unzip(bytes, inflate, limits?.zip);
  } catch (e) {
    throw new WorkbookError(`Not a workbook: ${e instanceof Error ? e.message : String(e)}`);
  }
  const xml = (path: string): XmlElement | undefined => {
    const b = files.get(path);
    if (!b) return undefined;
    try {
      return parseXml(fromUtf8(b));
    } catch (e) {
      throw new WorkbookError(`${path}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  // The workbook part, through the package relationships.
  const rels = (path: string) => {
    const r = xml(`${dirOf(path)}_rels/${path.slice(path.lastIndexOf('/') + 1)}.rels`);
    return new Map(kids(r, 'Relationship').map((x) => [x.attrs.Id ?? '', { target: resolve(path, x.attrs.Target ?? ''), type: x.attrs.Type ?? '' }]));
  };
  const main = [...rels('').values()].find((r) => r.type.endsWith('/officeDocument'))?.target ?? 'xl/workbook.xml';
  const book = xml(main);
  if (!book) throw new WorkbookError('Not a workbook: no workbook part');
  const in1904 = ['1', 'true'].includes(kid(book, 'workbookPr')?.attrs.date1904 ?? '');
  const bookRels = rels(main);
  const strings = kids(xml([...bookRels.values()].find((r) => r.type.endsWith('/sharedStrings'))?.target ?? `${dirOf(main)}sharedStrings.xml`), 'si').map((si) =>
    kids(si).filter((c) => c.local === 't' || c.local === 'r').map((c) => (c.local === 't' ? textOf(c) : textOf(kid(c, 't')))).join(''),
  );
  const styles = xml([...bookRels.values()].find((r) => r.type.endsWith('/styles'))?.target ?? `${dirOf(main)}styles.xml`);
  const custom = new Map(kids(kid(styles, 'numFmts'), 'numFmt').map((f) => [Number(f.attrs.numFmtId), f.attrs.formatCode ?? '']));
  const dateStyles = kids(kid(styles, 'cellXfs'), 'xf').map((xf) => {
    const id = Number(xf.attrs.numFmtId ?? 0);
    return DATE_FORMATS.has(id) || (custom.has(id) && isDateFormat(custom.get(id)!));
  });
  const max = limits?.cells ?? MAX_CELLS;
  let cells = 0;
  return kids(kid(book, 'sheets'), 'sheet').map((s) => {
    const id = Object.entries(s.attrs).find(([k]) => k === 'r:id' || k.endsWith(':id'))?.[1] ?? '';
    const part = bookRels.get(id)?.target;
    const sheet = part ? xml(part) : undefined;
    const rows: (CellValue | undefined)[][] = [];
    let next = 0;
    for (const row of kids(kid(sheet, 'sheetData'), 'row')) {
      const y = row.attrs.r ? Number(row.attrs.r) - 1 : next;
      next = y + 1;
      const out: (CellValue | undefined)[] = [];
      let x = 0;
      for (const c of kids(row, 'c')) {
        if (++cells > max) throw new WorkbookError(`More than ${max} cells`);
        x = c.attrs.r ? columnIndex(c.attrs.r) : x;
        const v = textOf(kid(c, 'v'));
        const t = c.attrs.t ?? 'n';
        let value: CellValue | undefined;
        if (t === 'inlineStr') value = kids(kid(c, 'is')).filter((e) => e.local === 't' || e.local === 'r').map((e) => (e.local === 't' ? textOf(e) : textOf(kid(e, 't')))).join('');
        else if (v === '') value = undefined;
        else if (t === 's') value = strings[Number(v)] ?? '';
        else if (t === 'b') value = v === '1';
        else if (t === 'str' || t === 'e') value = v;
        else if (t === 'd') value = { day: v.slice(0, 10) };
        else {
          const n = Number(v);
          value = !Number.isFinite(n) ? v : dateStyles[Number(c.attrs.s ?? 0)] ? { day: serialDay(n, in1904) } : n;
        }
        out[x] = value;
        x++;
      }
      // Dense: an empty cell is undefined, not a hole, so the row maps and filters as it looks.
      rows[y] = Array.from(out);
    }
    for (let k = 0; k < rows.length; k++) rows[k] ??= [];
    return { name: s.attrs.name ?? '', hidden: (s.attrs.state ?? 'visible') !== 'visible', rows };
  });
}
