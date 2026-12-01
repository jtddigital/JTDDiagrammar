import type { Patch } from '@jtd/core';
import { applyEdits, modify, type JSONPath } from 'jsonc-parser';

/** JSON source text with the changes written in by pointer, keeping the rest of its formatting (URS-WS-052). */
const FORMAT = { formattingOptions: { insertSpaces: true, tabSize: 2 } };
const segments = (pointer: string): JSONPath =>
  pointer
    .split('/')
    .slice(1)
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))
    .map((s) => (/^\d+$/.test(s) ? Number(s) : s));

export function applyPatches(text: string, changes: readonly Patch[]): string {
  let out = text;
  for (const p of changes) out = p.path === '' ? `${JSON.stringify(p.value, null, 2)}\n` : applyEdits(out, modify(out, segments(p.path), p.value, FORMAT));
  return out;
}
