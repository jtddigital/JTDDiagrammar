import { compile, exportWorkbook, importWorkbook, type ImportOptions, type Selection, type SheetIn } from '@jtd/core';
import { readWorkbook, workbook, WorkbookError } from '@jtd/documents';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { readDoc } from '../input.ts';
import type { Ctx, Route } from './route.ts';

/** Diagram data workbooks through the API (URS-API-020, URS-WS-047..053). */
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const deflate = async (b: Uint8Array) => new Uint8Array(deflateRawSync(b));
const inflate = async (b: Uint8Array, limit: number) => new Uint8Array(inflateRawSync(b, { maxOutputLength: limit + 1 }));
const policy = <T extends string>(v: unknown, allowed: readonly T[]): T | undefined => (allowed.includes(v as T) ? (v as T) : undefined);
const fail = (code: string, message: string) => ({ diagnostics: [{ severity: 'error', code, message, path: '' }] });

export const workbookRoutes = ({ reg }: Ctx): Route[] => [
  {
    method: 'POST',
    url: '/v1/workbook',
    summary: 'A diagram’s data as an Excel workbook to edit and import back (URS-API-020). Body: `{ source, fields?, template?, file? }`; `fields` chooses the fields per sheet (`false` leaves a sheet out), else the fields in use.',
    requestBody: {
      required: true,
      content: { 'application/json': { schema: { type: 'object', required: ['source'], properties: { source: { $ref: '#/components/schemas/Diagram' }, fields: { type: 'object', additionalProperties: { oneOf: [{ type: 'array', items: { type: 'string' } }, { const: false }] } }, template: { type: 'boolean' }, file: { type: 'string' } } } } },
    },
    responses: { 200: XLSX, 400: 'Not a diagram of a known type: { diagnostics }' },
    handler: async (req, reply) => {
      const body = (req.body ?? {}) as { source?: unknown; fields?: Selection; template?: boolean; file?: string };
      const { doc, diagnostics } = readDoc(body.source, reg);
      if (doc === undefined) return reply.code(400).send({ diagnostics });
      let sheets;
      try {
        sheets = exportWorkbook(doc, reg, { ...(body.fields && { selection: body.fields }), template: body.template === true, text: JSON.stringify(doc), ...(typeof body.file === 'string' && { file: body.file }), now: new Date().toISOString() });
      } catch (e) {
        return reply.code(400).send(fail('workbook.type', e instanceof Error ? e.message : String(e)));
      }
      const bytes = await workbook(sheets, deflate);
      const name = String((doc as { title?: unknown }).title ?? 'diagram').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'diagram';
      return reply.type(XLSX).header('content-disposition', `attachment; filename="${name}.xlsx"`).send(Buffer.from(bytes));
    },
  },
  {
    method: 'POST',
    url: '/v1/workbook/import',
    summary: 'An edited data workbook back into a diagram (URS-API-020). Multipart: `workbook` (the .xlsx), `source` (the current diagram as JSON; leave it out for a new one), `columns` and `rows` (`keep` or `remove`). Or the .xlsx as the raw body, for a new diagram. Returns the new source, the changes per sheet, the values that did not fit (by cell) and the new diagram’s diagnostics.',
    requestBody: {
      required: true,
      content: {
        'multipart/form-data': { schema: { type: 'object', required: ['workbook'], properties: { workbook: { type: 'string', format: 'binary' }, source: { type: 'string' }, columns: { enum: ['keep', 'remove'] }, rows: { enum: ['keep', 'remove'] } } } },
        [XLSX]: { schema: { type: 'string', format: 'binary' } },
      },
    },
    responses: { 200: '{ source, counts, problems, notes, diagnostics }', 400: 'Not a data workbook, or of another type: { diagnostics }', 415: 'Not multipart/form-data or an .xlsx body' },
    handler: async (req, reply) => {
      let bytes: Uint8Array | undefined;
      let current: unknown;
      let text: string | undefined;
      const opts: ImportOptions = {};
      if (req.isMultipart()) {
        for await (const part of req.parts()) {
          if (part.type === 'file') {
            if (part.fieldname === 'workbook') bytes = new Uint8Array(await part.toBuffer());
            else await part.toBuffer();
          } else if (part.fieldname === 'source' && typeof part.value === 'string' && part.value.trim()) {
            text = part.value;
            try {
              current = JSON.parse(part.value) as unknown;
            } catch {
              return reply.code(400).send(fail('workbook.source', 'source is not valid JSON'));
            }
          } else if (part.fieldname === 'columns') {
            const v = policy(part.value, ['keep', 'remove'] as const);
            if (v) opts.columns = v;
          } else if (part.fieldname === 'rows') {
            const v = policy(part.value, ['keep', 'remove'] as const);
            if (v) opts.rows = v;
          }
        }
      } else if (Buffer.isBuffer(req.body)) bytes = new Uint8Array(req.body);
      else return reply.code(415).send(fail('request.media-type', `send multipart/form-data or ${XLSX}`));
      if (!bytes) return reply.code(400).send(fail('workbook.missing', 'send the workbook in the "workbook" field'));
      let sheets: SheetIn[];
      try {
        sheets = (await readWorkbook(bytes, inflate)).map((s) => ({ name: s.name, rows: s.rows }));
      } catch (e) {
        return reply.code(400).send(fail('workbook.read', e instanceof WorkbookError ? e.message : 'Not a workbook'));
      }
      const r = importWorkbook(sheets, current === undefined ? {} : { doc: current, ...(text !== undefined && { text }) }, reg, opts);
      if ('refused' in r) return reply.code(400).send(fail('workbook.refused', r.refused));
      const diagnostics = compile(r.doc, reg).diagnostics.map((d) => ({ ...d, ...(r.cellOf(d.path) && { cell: r.cellOf(d.path) }) }));
      return { source: r.doc, counts: r.counts, problems: r.problems, notes: r.notes, diagnostics };
    },
  },
];
