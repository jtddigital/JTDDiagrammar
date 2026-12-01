import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { columnIndex, daySerial, isDateFormat, parseXml, readWorkbook, serialDay, textOf, unzip, workbook, zip, type Inflate } from '../src/index.ts';

const deflate = async (b: Uint8Array) => new Uint8Array(deflateRawSync(b));
const inflate: Inflate = async (b, limit) => new Uint8Array(inflateRawSync(b, { maxOutputLength: limit + 1 }));

describe('zip reader (URS-WS-054, D-007)', () => {
  it('reads back stored and deflated entries, by path, folders left out', async () => {
    const bytes = await zip([{ path: 'a/' }, { path: 'a/b.txt', text: 'hello ✓' }, { path: 'c.xml', text: '<x>'.repeat(200) }], deflate);
    const files = await unzip(bytes, inflate);
    expect([...files.keys()]).toEqual(['a/b.txt', 'c.xml']);
    expect(new TextDecoder().decode(files.get('a/b.txt'))).toBe('hello ✓');
    expect(files.get('c.xml')!.length).toBe(600);
  });

  it('refuses what is not a zip, too many entries, too many bytes, and deflate without an inflater', async () => {
    await expect(unzip(new Uint8Array(40))).rejects.toThrow(/not a zip/);
    const bytes = await zip([{ path: 'a', text: 'x'.repeat(5000) }, { path: 'b', text: 'y' }], deflate);
    await expect(unzip(bytes, inflate, { entries: 1, bytes: 1e6 })).rejects.toThrow(/more than 1 entries/);
    await expect(unzip(bytes, inflate, { entries: 10, bytes: 100 })).rejects.toThrow(/bytes unpacked/);
    await expect(unzip(bytes)).rejects.toThrow(/inflater/);
  });
});

describe('XML reader (URS-WS-054)', () => {
  it('reads elements, attributes, text, CDATA and references, skipping comments', () => {
    const x = parseXml('<?xml version="1.0"?><!-- c --><a:r xmlns:a="u" k="1 &amp; 2"><b>x &lt; y &#x2713;</b><![CDATA[<raw>]]><c/></a:r>');
    expect([x.name, x.local, x.attrs.k]).toEqual(['a:r', 'r', '1 & 2']);
    expect(textOf(x)).toBe('x < y ✓<raw>');
  });

  it('refuses DTDs, unknown entities and broken nesting', () => {
    expect(() => parseXml('<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>')).toThrow(/DTD/);
    expect(() => parseXml('<x>&nope;</x>')).toThrow(/entity/);
    expect(() => parseXml('<x><y></x>')).toThrow(/unexpected/);
    expect(() => parseXml('<x>')).toThrow(/not closed/);
  });
});

describe('Excel reader and multi-sheet writer (URS-WS-049, URS-WS-054)', () => {
  it('converts dates and column letters both ways', () => {
    expect(daySerial('2027-01-04')).toBe(46391);
    expect(serialDay(46391)).toBe('2027-01-04');
    expect(serialDay(46391.75)).toBe('2027-01-04');
    expect(serialDay(0, true)).toBe('1904-01-01');
    expect(daySerial('nope')).toBeUndefined();
    expect(['A1', 'Z9', 'AA3', 'BA1'].map(columnIndex)).toEqual([0, 25, 26, 52]);
    expect(['yyyy-mm-dd', 'dd/mm/yyyy hh:mm', '0.00', '"day"0', '[Red]0'].map(isDateFormat)).toEqual([true, true, false, false, false]);
  });

  it('reads a workbook written by another program: shared strings, numbers, yes/no, dates, gaps, hidden sheets', async () => {
    const sheets = await readWorkbook(new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures/openpyxl.xlsx'))), inflate);
    expect(sheets.map((s) => [s.name, s.hidden])).toEqual([
      ['Tasks', false],
      ['About', true],
    ]);
    const rows = sheets[0]!.rows;
    expect(rows[0]).toEqual(['id', 'name', 'duration', 'done', 'start']);
    expect(rows[1]).toEqual(['design', 'Design ✓', 10, true, { day: '2027-01-04' }]);
    expect(rows[2]).toEqual(['build', 'Build & ship', 2.5, false, { day: '2027-02-28' }]);
    expect(rows[3]).toEqual([]);
    expect(rows[4]![0]).toBe('gap');
    expect(rows[4]![4]).toEqual({ day: '2027-03-01' });
  });

  it('writes sheets that read back as written, with formats, lists, notes, hidden and protected sheets', async () => {
    const bytes = await workbook(
      [
        {
          name: 'Tasks',
          header: true,
          columns: [{ format: 'text', note: { title: 'id', text: 'Unique id.' } }, { list: { values: ['task', 'milestone'] } }, { format: 'date' }, undefined, { readOnly: true }, { hidden: true, format: 'text' }],
          rows: [
            ['id', 'type', 'start', 'done', 'wbs', '_ptr'],
            ['01', 'task', { day: '2027-01-04' }, true, '1', '/tasks/0'],
            ['a\nb', undefined, undefined, false, '2', '/tasks/1'],
          ],
        },
        { name: 'Lists', rows: [['a'], ['b']], hidden: true },
        { name: 'About', rows: [['type', 'gantt']], hidden: 'very', protect: true },
        { name: 'Tasks', rows: [['dup']] },
      ],
      deflate,
    );
    const read = await readWorkbook(bytes, inflate);
    expect(read.map((s) => [s.name, s.hidden])).toEqual([
      ['Tasks', false],
      ['Lists', true],
      ['About', true],
      ['Tasks 2', false],
    ]);
    expect(read[0]!.rows).toEqual([
      ['id', 'type', 'start', 'done', 'wbs', '_ptr'],
      ['01', 'task', { day: '2027-01-04' }, true, '1', '/tasks/0'],
      ['a\nb', undefined, undefined, false, '2', '/tasks/1'],
    ]);
    // Every part is well-formed XML to Python too, and carries the validations and states asked for.
    const dir = mkdtempSync(join(tmpdir(), 'jtd-wb-'));
    writeFileSync(join(dir, 'a.xlsx'), bytes);
    writeFileSync(
      join(dir, 'read.py'),
      `import sys, zipfile, json, xml.etree.ElementTree as ET
m = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
parts = {n: ET.fromstring(z.read(n)) for n in z.namelist()}
s1 = parts['xl/worksheets/sheet1.xml']
dv = [[d.get('type'), d.get('sqref'), d.get('promptTitle'), (d.find(m + 'formula1').text if d.find(m + 'formula1') is not None else None)] for d in s1.iter(m + 'dataValidation')]
cols = [[c.get('min'), c.get('style'), c.get('hidden')] for c in s1.iter(m + 'col')]
states = [s.get('state') for s in parts['xl/workbook.xml'].iter(m + 'sheet')]
prot = parts['xl/worksheets/sheet3.xml'].find(m + 'sheetProtection') is not None
print(json.dumps({'dv': dv, 'cols': cols, 'states': states, 'prot': prot, 'filter': s1.find(m + 'autoFilter').get('ref')}))`,
    );
    const out = JSON.parse(execFileSync('python3', ['-I', join(dir, 'read.py'), join(dir, 'a.xlsx')], { encoding: 'utf8' })) as Record<string, unknown>;
    expect(out.dv).toEqual([
      [null, 'A1', 'id', null],
      ['list', 'B2:B1048576', null, '"task,milestone"'],
    ]);
    expect(out.cols).toEqual([
      ['1', '2', null],
      ['2', null, null],
      ['3', '3', null],
      ['4', null, null],
      ['5', '4', null],
      ['6', '2', '1'],
    ]);
    expect(out.states).toEqual([null, 'hidden', 'veryHidden', null]);
    expect(out.prot).toBe(true);
    expect(out.filter).toBe('A1:F3');
  });

  it('refuses files that are not workbooks, and too many cells', async () => {
    await expect(readWorkbook(new Uint8Array([1, 2, 3]))).rejects.toThrow(/Not a workbook/);
    const big = await workbook([{ name: 'S', rows: Array.from({ length: 30 }, () => Array.from({ length: 10 }, () => 'x')) }], deflate);
    await expect(readWorkbook(big, inflate, { cells: 100 })).rejects.toThrow(/More than 100 cells/);
  });
});
