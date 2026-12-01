/**
 * Values to cells and back (URS-WS-047, URS-WS-050): each column kind has one way to be written and read, so an
 * export imports back unchanged. Lists are one value per line; maps are `key = value` lines; anything else JSON.
 */
import type { ColumnSpec } from './layout.ts';

/** A date cell, as `YYYY-MM-DD`; the same shape as the workbook writer's and reader's. */
export interface Day {
  day: string;
}
export type Cell = string | number | boolean | Day | undefined;

const isDay = (v: unknown): v is Day => !!v && typeof v === 'object' && typeof (v as Day).day === 'string';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Days since 1899-12-30 as a date (Excel's 1900 system), for a date typed where Excel kept a number. */
const serialDay = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10);

/** The cell for a value. */
export function toCell(c: ColumnSpec, v: unknown): Cell {
  if (v === undefined || v === null) return undefined;
  switch (c.kind) {
    case 'number':
    case 'integer':
      return typeof v === 'number' ? v : String(v);
    case 'boolean':
      return typeof v === 'boolean' ? v : String(v);
    case 'date':
      return typeof v === 'string' && DATE.test(v) ? { day: v } : String(v);
    case 'list':
    case 'refs':
      return Array.isArray(v) && v.every((x) => typeof x !== 'object' || x === null) ? v.map(String).join('\n') : JSON.stringify(v);
    case 'map':
      return v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x !== 'object' || x === null)
        ? Object.entries(v)
            .map(([k, x]) => `${k} = ${String(x)}`)
            .join('\n')
        : JSON.stringify(v);
    case 'json':
      return JSON.stringify(v);
    default:
      return typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
}

/** A cell as text, as a person sees it. */
export const cellText = (v: Cell): string => (v === undefined ? '' : isDay(v) ? v.day : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v));

/** Whether a cell holds nothing. */
export const blank = (v: Cell) => v === undefined || (typeof v === 'string' && v.trim() === '');

const number = (v: Cell): number | undefined => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v.trim())) ? Number(v.trim()) : undefined);

/** One value of a list or map. */
const scalar = (kind: 'text' | 'number' | 'integer', s: string): unknown | { problem: string } => {
  if (kind === 'text') return s;
  const n = Number(s);
  if (!Number.isFinite(n)) return { problem: `“${s}” is not a number.` };
  if (kind === 'integer' && !Number.isInteger(n)) return { problem: `“${s}” is not a whole number.` };
  return n;
};
const isProblem = (v: unknown): v is { problem: string } => !!v && typeof v === 'object' && typeof (v as { problem?: unknown }).problem === 'string';

/** The value of a non-blank cell, or why it cannot be one. */
export function fromCell(c: ColumnSpec, v: Cell): { value: unknown } | { problem: string } {
  const text = cellText(v).trim();
  switch (c.kind) {
    case 'number':
    case 'integer': {
      const n = number(v);
      if (n === undefined) return { problem: c.kind === 'integer' ? 'Must be a whole number.' : 'Must be a number.' };
      if (c.kind === 'integer' && !Number.isInteger(n)) return { problem: 'Must be a whole number.' };
      return { value: n };
    }
    case 'boolean': {
      if (typeof v === 'boolean') return { value: v };
      const t = text.toLowerCase();
      if (['true', 'yes', 'y', '1'].includes(t)) return { value: true };
      if (['false', 'no', 'n', '0'].includes(t)) return { value: false };
      return { problem: 'Must be TRUE or FALSE.' };
    }
    case 'date':
      if (isDay(v)) return { value: v.day };
      if (typeof v === 'number') return { value: serialDay(v) };
      return DATE.test(text) ? { value: text } : { problem: 'Must be a date (yyyy-mm-dd).' };
    case 'choice':
      return c.options?.includes(text) ? { value: text } : { problem: `Must be one of: ${c.options?.join(', ')}.` };
    case 'list':
    case 'refs': {
      if (text.startsWith('[')) return json(text);
      const out = text
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => scalar(c.item ?? 'text', s));
      const bad = out.find(isProblem);
      return bad ? bad : { value: out };
    }
    case 'map': {
      if (text.startsWith('{')) return json(text);
      const out: Record<string, unknown> = {};
      for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
        const at = line.indexOf('=');
        if (at <= 0) return { problem: `“${line}” is not “key = value”.` };
        out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
      }
      return { value: out };
    }
    case 'json':
      return json(text);
    default:
      // Text keeps its spaces; a reference or code typed as a number comes back as text.
      return { value: c.kind === 'text' ? cellText(v) : text };
  }
}

const json = (text: string): { value: unknown } | { problem: string } => {
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return { problem: 'Not valid JSON.' };
  }
};
