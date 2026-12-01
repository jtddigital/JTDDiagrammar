import type { SheetIn, WorkbookSheet } from '@jtd/core';
import { readWorkbook, workbook } from '@jtd/documents';

/** Diagram data workbooks as bytes and back (URS-WS-047, URS-WS-054), compressed by the browser. */
const pipe = (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) => new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer().then((b) => new Uint8Array(b));

export const deflateRaw = (bytes: Uint8Array) => pipe(bytes, new CompressionStream('deflate-raw'));

/** Inflate, stopping once past `limit` bytes so a zip bomb cannot fill memory. */
export async function inflateRaw(bytes: Uint8Array, limit: number): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('an entry unpacks to more than it says');
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const writeXlsx = (sheets: WorkbookSheet[]) => workbook(sheets, deflateRaw);

export const readXlsx = async (bytes: Uint8Array): Promise<SheetIn[]> => (await readWorkbook(bytes, inflateRaw)).map((s) => ({ name: s.name, rows: s.rows }));
