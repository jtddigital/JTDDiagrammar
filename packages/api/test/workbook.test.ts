import { readWorkbook, workbook } from '@jtd/documents';
import type { FastifyInstance } from 'fastify';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { fromEnv, type Config } from '../src/config.ts';
import { XLSX } from '../src/routes/workbook.ts';

const cfg = (): Config => ({ ...fromEnv({}), webDist: undefined, renderWorkers: 1, registryModule: new URL('./registry-with-fixture.ts', import.meta.url).href }) as Config;
const plan = { version: '1', type: 'gantt', title: 'Plan', start: '2027-01-04', tasks: [{ id: 'a', name: 'A', duration: 3 }, { id: 'b', name: 'B', duration: 2, after: ['a'] }] };
const inflate = async (b: Uint8Array, limit: number) => new Uint8Array(inflateRawSync(b, { maxOutputLength: limit + 1 }));
const deflate = async (b: Uint8Array) => new Uint8Array(deflateRawSync(b));

async function form(fields: Record<string, string>, xlsx?: Uint8Array) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (xlsx) fd.append('workbook', new Blob([xlsx as BlobPart], { type: XLSX }), 'data.xlsx');
  const req = new Request('http://local/', { method: 'POST', body: fd });
  return { headers: { 'content-type': req.headers.get('content-type')! }, payload: Buffer.from(await req.arrayBuffer()) };
}

let app: FastifyInstance;
beforeAll(async () => {
  app = await buildApp(cfg());
});
afterAll(() => app.close());

describe('workbooks through the API (URS-API-020)', () => {
  it('exports the data, takes back an edited workbook, and reports problems by cell', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/workbook', payload: { source: plan } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX);
    expect(res.headers['content-disposition']).toBe('attachment; filename="plan.xlsx"');
    const sheets = await readWorkbook(new Uint8Array(res.rawPayload), inflate);
    expect(sheets.map((s) => s.name)).toEqual(['Diagram', 'Tasks', 'About']);
    const tasks = sheets[1]!;
    tasks.rows[1]![2] = 'Alpha';
    tasks.rows[2]![3] = 'two';
    const edited = await workbook(sheets.map((s) => ({ name: s.name, rows: s.rows })), deflate);
    const back = await app.inject({ method: 'POST', url: '/v1/workbook/import', ...(await form({ source: JSON.stringify(plan), columns: 'keep', rows: 'keep' }, edited)) });
    expect(back.statusCode).toBe(200);
    const body = back.json();
    expect(body.source.tasks).toEqual([{ id: 'a', name: 'Alpha', duration: 3 }, { id: 'b', name: 'B', duration: 2, after: ['a'] }]);
    expect(body.counts).toEqual([{ sheet: 'Tasks', added: 0, changed: 1, removed: 0 }]);
    expect(body.problems).toEqual([{ at: 'Tasks!D3', message: 'duration: Must be a whole number.' }]);
    expect(body.diagnostics).toEqual([]);
  });

  it('makes a template, and a new diagram from a workbook sent as the raw body', async () => {
    const t = await app.inject({ method: 'POST', url: '/v1/workbook', payload: { source: plan, template: true } });
    const sheets = await readWorkbook(new Uint8Array(t.rawPayload), inflate);
    expect(sheets[1]!.rows).toHaveLength(1);
    sheets[0]!.rows.find((r) => r[0] === 'start')![1] = { day: '2027-02-01' };
    sheets[1]!.rows.push([undefined, 'x', 'X', 4]);
    const filled = await workbook(sheets.map((s) => ({ name: s.name, rows: s.rows })), deflate);
    const res = await app.inject({ method: 'POST', url: '/v1/workbook/import', headers: { 'content-type': XLSX }, payload: Buffer.from(filled) });
    expect(res.statusCode).toBe(200);
    expect(res.json().source).toEqual({ version: '1', type: 'gantt', start: '2027-02-01', tasks: [{ id: 'x', name: 'X', duration: 4 }] });
  });

  it('refuses what is not a diagram, not a workbook, or another type', async () => {
    expect((await app.inject({ method: 'POST', url: '/v1/workbook', payload: { source: { version: '1', type: 'nope' } } })).statusCode).toBe(400);
    const junk = await app.inject({ method: 'POST', url: '/v1/workbook/import', headers: { 'content-type': XLSX }, payload: Buffer.from('nope') });
    expect(junk.statusCode).toBe(400);
    expect(junk.json().diagnostics[0].message).toMatch(/Not a workbook/);
    const out = await app.inject({ method: 'POST', url: '/v1/workbook', payload: { source: plan } });
    const other = await app.inject({ method: 'POST', url: '/v1/workbook/import', ...(await form({ source: JSON.stringify({ version: '1', type: 'flowchart', nodes: [] }) }, new Uint8Array(out.rawPayload))) });
    expect(other.statusCode).toBe(400);
    expect(other.json().diagnostics[0].message).toBe('This workbook holds a “gantt” diagram; the open file is a “flowchart” diagram.');
    expect((await app.inject({ method: 'POST', url: '/v1/workbook/import', payload: { a: 1 } })).statusCode).toBe(415);
  });
});
