/**
 * The smallest set of changes from one document to another (URS-WS-052), as JSON Pointers with the new value
 * (none: remove), so they can be written into the source text by pointer and keep the rest of its formatting.
 * A list whose length or order changed is replaced whole.
 */
export interface Patch {
  path: string;
  /** Absent: remove the value at `path`. */
  value?: unknown;
}

const esc = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1');
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function patches(before: unknown, after: unknown, path = ''): Patch[] {
  if (same(before, after)) return [];
  if (isObj(before) && isObj(after) && path !== undefined) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
    return keys.flatMap((k) => (k in after ? (k in before ? patches(before[k], after[k], `${path}/${esc(k)}`) : [{ path: `${path}/${esc(k)}`, value: after[k] }]) : [{ path: `${path}/${esc(k)}` }]));
  }
  if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) return after.flatMap((v, i) => patches(before[i], v, `${path}/${i}`));
  return [{ path, value: after }];
}
