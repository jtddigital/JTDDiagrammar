import { fromUtf8 } from '../utf8.ts';

/**
 * A `.zip` reader (URS-WS-054, D-007): the central directory, stored and deflated entries (deflate undone by
 * the given function: the browser passes one on `DecompressionStream('deflate-raw')`, Node one on zlib).
 * Untrusted input is bounded: entry count, each entry's and the total unpacked size, and every offset checked.
 */

/** Raw INFLATE (RFC 1951), without zlib or gzip framing; it should stop past `limit` bytes, against zip bombs. */
export type Inflate = (bytes: Uint8Array, limit: number) => Promise<Uint8Array>;

export interface ZipLimits {
  entries: number;
  /** Total unpacked bytes. */
  bytes: number;
}

export const ZIP_LIMITS: ZipLimits = { entries: 1000, bytes: 50 * 1024 * 1024 };

export class ZipError extends Error {}

/** Every file in the archive, by path, unpacked. Folders are left out. */
export async function unzip(bytes: Uint8Array, inflate?: Inflate, limits: ZipLimits = ZIP_LIMITS): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => (at + 2 <= bytes.length ? view.getUint16(at, true) : fail('truncated'));
  const u32 = (at: number) => (at + 4 <= bytes.length ? view.getUint32(at, true) : fail('truncated'));
  // The end of central directory record: the last signature within its 64 KiB comment.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--)
    if (u32(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) fail('not a zip file');
  const count = u16(end + 10);
  if (count > limits.entries) fail(`more than ${limits.entries} entries`);
  let at = u32(end + 16);
  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (u32(at) !== 0x02014b50) fail('bad central directory');
    const flags = u16(at + 8);
    const method = u16(at + 10);
    const packed = u32(at + 20);
    const size = u32(at + 24);
    const [nameLen, extraLen, commentLen] = [u16(at + 28), u16(at + 30), u16(at + 32)];
    const local = u32(at + 42);
    const name = fromUtf8(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (flags & 1) fail(`${name} is encrypted`);
    total += size;
    if (total > limits.bytes) fail(`more than ${limits.bytes} bytes unpacked`);
    if (u32(local) !== 0x04034b50) fail(`bad entry ${name}`);
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + packed > bytes.length) fail(`${name} is truncated`);
    const data = bytes.subarray(start, start + packed);
    let raw: Uint8Array;
    if (method === 0) raw = data;
    else if (method === 8) {
      if (!inflate) fail('deflated entries need an inflater');
      raw = await inflate!(data, size);
    } else fail(`${name} uses an unsupported compression method (${method})`);
    if (raw!.length !== size) fail(`${name} unpacks to the wrong size`);
    out.set(name, raw!);
  }
  return out;
}

function fail(why: string): never {
  throw new ZipError(why);
}
