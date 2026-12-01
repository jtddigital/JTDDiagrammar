/**
 * A workbook of several sheets, made for editing (D-007, URS-WS-047, URS-WS-049): a styled, frozen and filtered
 * header row whose cells explain their column when selected; columns kept as text (so Excel leaves `01` and
 * `1.10` alone) or dates; yes/no cells; drop-down lists; read-only columns shaded grey; hidden columns and
 * hidden or protected sheets.
 */
import { zip, type Deflate } from '../zip/write.ts';
import type { Day } from './read.ts';
import { column, sheetName } from './write.ts';

export type CellOut = string | number | boolean | Day | undefined;

export interface ColumnOut {
  /** `text` keeps typed values as text; `date` shows dates as yyyy-mm-dd. */
  format?: 'general' | 'text' | 'date';
  readOnly?: boolean;
  hidden?: boolean;
  width?: number;
  /** Shown when the header cell is selected (Excel limits: title 32, text 255 characters). */
  note?: { title: string; text: string };
  /**
   * A drop-down list for the column's cells: a range such as `'Nodes'!$A$2:$A$1048576`, or values, which are
   * written inline when short enough, else the caller should pass a range.
   */
  list?: { range: string } | { values: readonly string[] };
}

export interface SheetOut {
  name: string;
  rows: readonly (readonly CellOut[])[];
  /** The first row is a header: bold, shaded, frozen and filtered. */
  header?: boolean;
  columns?: readonly (ColumnOut | undefined)[];
  /** `very`: only a program can show it again. */
  hidden?: boolean | 'very';
  protect?: boolean;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

/** Style indexes in styles.xml. */
export const XF = { Normal: 0, Header: 1, Text: 2, Date: 3, ReadOnly: 4, ReadOnlyDate: 5, ReadOnlyHeader: 6 } as const;

const STYLES = `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF595959"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE6F1"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEDED"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8EA9C1"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="2" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>
<xf numFmtId="49" fontId="1" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** Days from 1899-12-30, Excel's 1900 date system, of a `YYYY-MM-DD` date. */
export const daySerial = (iso: string): number | undefined => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return undefined;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(t) ? undefined : Math.round((t - Date.UTC(1899, 11, 30)) / 86_400_000);
};

const isDay = (v: CellOut): v is Day => typeof v === 'object' && v !== null;
const shown = (v: CellOut) => (v === undefined ? '' : isDay(v) ? v.day : String(v));
const LAST = 1048576;

function sheetXml(s: SheetOut): string {
  const cols = s.columns ?? [];
  const width = Math.max(1, cols.length, ...s.rows.map((r) => r.length));
  const style = (x: number, y: number, v: CellOut): number => {
    const c = cols[x];
    if (s.header && y === 0) return c?.readOnly ? XF.ReadOnlyHeader : XF.Header;
    if (c?.readOnly) return isDay(v) || c.format === 'date' ? XF.ReadOnlyDate : XF.ReadOnly;
    if (isDay(v) || c?.format === 'date') return XF.Date;
    return c?.format === 'text' ? XF.Text : XF.Normal;
  };
  const body = s.rows
    .map((r, y) => {
      const cells = r
        .map((v, x) => {
          if (v === undefined || v === '') return '';
          const ref = `${column(x)}${y + 1}`;
          const st = style(x, y, v);
          const sAttr = st ? ` s="${st}"` : '';
          if (typeof v === 'number') return `<c r="${ref}"${sAttr}><v>${v}</v></c>`;
          if (typeof v === 'boolean') return `<c r="${ref}"${sAttr} t="b"><v>${v ? 1 : 0}</v></c>`;
          if (isDay(v)) {
            const n = daySerial(v.day);
            if (n !== undefined) return `<c r="${ref}"${sAttr}><v>${n}</v></c>`;
          }
          const text = shown(v);
          const space = /^\s|\s$|\n/.test(text) ? ' xml:space="preserve"' : '';
          return `<c r="${ref}"${sAttr} t="inlineStr"><is><t${space}>${esc(text)}</t></is></c>`;
        })
        .join('');
      return `<row r="${y + 1}">${cells}</row>`;
    })
    .join('');
  const chars = Array.from({ length: width }, (_, x) => Math.max(0, ...s.rows.slice(0, 1000).map((r) => Math.max(...shown(r[x]).split('\n').map((l) => l.length)))));
  const colXml = Array.from({ length: width }, (_, x) => {
    const c = cols[x];
    const w = c?.width ?? Math.min(60, Math.max(8, chars[x]! + 2));
    const st = c?.readOnly ? (c.format === 'date' ? XF.ReadOnlyDate : XF.ReadOnly) : c?.format === 'text' ? XF.Text : c?.format === 'date' ? XF.Date : 0;
    return `<col min="${x + 1}" max="${x + 1}" width="${w}" customWidth="1"${st ? ` style="${st}"` : ''}${c?.hidden ? ' hidden="1"' : ''}/>`;
  }).join('');
  const views = s.header ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' : '';
  const protect = s.protect ? '<sheetProtection sheet="1" objects="1" scenarios="1"/>' : '';
  const filter = s.header && s.rows.length ? `<autoFilter ref="A1:${column(width - 1)}${Math.max(1, s.rows.length)}"/>` : '';
  const validations = cols.flatMap((c, x) => {
    if (!c) return [];
    const out: string[] = [];
    if (s.header && c.note) out.push(`<dataValidation allowBlank="1" showInputMessage="1" promptTitle="${esc(c.note.title.slice(0, 32))}" prompt="${esc(c.note.text.slice(0, 255))}" sqref="${column(x)}1"/>`);
    if (c.list && !c.readOnly) {
      const inline = 'values' in c.list ? `"${c.list.values.join(',')}"` : undefined;
      const formula = 'range' in c.list ? c.list.range : inline && inline.length <= 257 && !c.list.values.some((v) => v.includes(',') || v.includes('"')) ? inline : undefined;
      if (formula) out.push(`<dataValidation type="list" errorStyle="warning" allowBlank="1" showErrorMessage="1" sqref="${column(x)}${s.header ? 2 : 1}:${column(x)}${LAST}"><formula1>${esc(formula)}</formula1></dataValidation>`);
    }
    return out;
  });
  const dv = validations.length ? `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>` : '';
  return `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${views}<cols>${colXml}</cols><sheetData>${body}</sheetData>${protect}${filter}${dv}</worksheet>`;
}

/** The workbook's bytes. Sheet names are made valid and unique. */
export async function workbook(sheets: readonly SheetOut[], deflate?: Deflate): Promise<Uint8Array> {
  const names: string[] = [];
  for (const s of sheets) {
    let n = sheetName(s.name);
    for (let k = 2; names.some((x) => x.toLowerCase() === n.toLowerCase()); k++) n = `${sheetName(s.name).slice(0, 28)} ${k}`;
    names.push(n);
  }
  // Excel wants one visible sheet, and the first visible one active.
  const quoted = (n: string) => `'${n.replace(/'/g, "''")}'`;
  const filters = sheets.flatMap((s, i) => (s.header && s.rows.length ? [`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${esc(`${quoted(names[i]!)}!$A$1:$${column(Math.max(1, s.columns?.length ?? 0, ...s.rows.map((r) => r.length)) - 1)}$${s.rows.length}`)}</definedName>`] : []));
  const files: [string, string][] = [
    [
      '[Content_Types].xml',
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ],
    ['_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    [
      'xl/workbook.xml',
      `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="${Math.max(0, sheets.findIndex((s) => !s.hidden))}"/></bookViews><sheets>${sheets
        .map((s, i) => `<sheet name="${esc(names[i]!)}" sheetId="${i + 1}"${s.hidden ? ` state="${s.hidden === 'very' ? 'veryHidden' : 'hidden'}"` : ''} r:id="rId${i + 1}"/>`)
        .join('')}</sheets>${filters.length ? `<definedNames>${filters.join('')}</definedNames>` : ''}</workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml({ ...s, name: names[i]! })]),
  ];
  return zip(
    files.map(([path, text]) => ({ path, text })),
    deflate,
  );
}

/** A sheet name quoted for use in a formula. */
export const sheetRef = (name: string) => `'${sheetName(name).replace(/'/g, "''")}'`;
