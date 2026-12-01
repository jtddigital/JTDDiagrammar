import { describe, expect, it } from 'vitest';
import { createRegistry, defaultSelection, exportWorkbook, fingerprint, importWorkbook, layoutOf, patches, type SheetIn, type WorkbookSheet } from '../src/index.ts';

const reg = createRegistry();
/** What a workbook writer and reader hand back: the sheets' cells as written. */
const asRead = (sheets: WorkbookSheet[]): SheetIn[] => sheets.map((s) => ({ name: s.name, rows: s.rows }));
const ok = (r: ReturnType<typeof importWorkbook>) => {
  if ('refused' in r) throw new Error(r.refused);
  return r;
};

describe('diagram data as a workbook (URS-WS-047, URS-WS-050, D-010)', () => {
  it.each(reg.types().map((t) => [t.id, t] as const))('%s: every example exports and imports back unchanged', (_id, t) => {
    for (const ex of t.examples) {
      const sheets = exportWorkbook(ex.source, reg, { text: JSON.stringify(ex.source) });
      const r = ok(importWorkbook(asRead(sheets), { doc: ex.source }, reg));
      expect(r.problems, ex.name).toEqual([]);
      expect(r.doc, ex.name).toEqual(ex.source);
      expect(r.counts.every((c) => c.added === 0 && c.removed === 0 && c.changed === 0), ex.name).toBe(true);
      // And into an empty workspace: the same diagram, made from the rows.
      const fresh = ok(importWorkbook(asRead(sheets), {}, reg));
      expect(fresh.doc, `${ex.name} as new`).toEqual(ex.source);
    }
  });
});

const flow = {
  version: '1',
  type: 'flowchart',
  lanes: [{ id: 'ops', label: 'Ops' }, { id: 'fin', label: 'Finance' }],
  nodes: [
    { id: 'a', label: 'Start', lane: 'ops', shape: 'terminator', to: [{ node: 'b', label: 'go' }] },
    { id: 'b', label: 'Pay', lane: 'fin', owner: 'Ann' },
  ],
};
const plan = {
  version: '1',
  type: 'gantt',
  start: '2027-01-04',
  tasks: [
    { id: 'p1', name: 'Phase 1', tasks: [{ id: 'a', name: 'A', duration: 3 }, { id: 'b', name: 'B', duration: 2, after: ['a'] }] },
    { id: 'p2', name: 'Phase 2', tasks: [{ id: 'c', name: 'C', duration: 1 }] },
  ],
};
/** The exported sheets, as rows of plain values, to edit like a person would. */
const sheetsOf = (doc: unknown) => exportWorkbook(doc, reg).map((s) => ({ name: s.name, rows: s.rows.map((r) => [...r]) }));
const sheet = (sheets: { name: string; rows: unknown[][] }[], name: string) => sheets.find((s) => s.name === name)!;
const col = (sh: { rows: unknown[][] }, header: string) => sh.rows[0]!.indexOf(header);

describe('the layout and the export (URS-WS-047..049)', () => {
  it('lays out sheets from the schema: settings, lists, lists inside items, trees', () => {
    const names = (id: string) => layoutOf(reg.type(id)!.schema).map((s) => [s.name, s.key ?? '', s.tree ?? '', s.parents.join('>')]);
    expect(names('flowchart').slice(0, 5)).toEqual([
      ['Diagram', '', '', ''],
      ['Lanes', 'id', '', ''],
      ['Phases', 'id', '', ''],
      ['Nodes', 'id', '', ''],
      ['Nodes – to', 'id', '', 'Nodes'],
    ]);
    expect(names('gantt')).toEqual([
      ['Diagram', '', '', ''],
      ['Tasks', 'id', 'tasks', ''],
    ]);
    expect(names('sap').find((n) => n[0] === 'System statuses')).toEqual(['System statuses', 'code', '', '']);
  });

  it('selects the fields the diagram uses, keys and required fields; inner sheets only with rows', () => {
    const sel = defaultSelection(flow, layoutOf(reg.type('flowchart')!.schema));
    expect(sel.Nodes).toEqual(['id', 'shape', 'label', 'owner', 'lane']);
    expect(sel['Nodes – to']).toEqual(['node', 'label']);
    expect(sel.Phases).toEqual(['id', 'label']);
    expect(sel['To – labels']).toBe(false);
    expect(sel.Diagram).toEqual([]);
  });

  it('writes keys of enclosing items first, a Parent column for trees, calculated columns and the hidden place', () => {
    const links = sheet(sheetsOf(flow), 'Nodes – to');
    expect(links.rows).toEqual([
      ['Nodes id', 'node', 'label', '_source'],
      ['a', 'b', 'go', '/nodes/0/to/0'],
    ]);
    const tasks = sheet(sheetsOf(plan), 'Tasks');
    expect(tasks.rows[0]).toEqual(['Parent', 'id', 'name', 'duration', 'after', 'WBS (calculated)', 'Task (calculated)', 'Owner (calculated)', 'Start (calculated)', 'End (calculated)', 'Days (calculated)', '_source']);
    expect(tasks.rows.slice(1).map((r) => [r[0], r[1], r[5], r[8]])).toEqual([
      [undefined, 'p1', '1', '2027-01-04'],
      ['p1', 'a', '1.1', '2027-01-04'],
      ['p1', 'b', '1.2', '2027-01-07'],
      [undefined, 'p2', '2', '2027-01-04'],
      ['p2', 'c', '2.1', '2027-01-04'],
    ]);
  });

  it('gives drop-downs: choices inline, references from the target sheet, yes/no; dates as dates; a protected About sheet', () => {
    const sheets = exportWorkbook({ ...flow, nodes: [...flow.nodes, { id: 'c', label: 'Bold', style: { bold: true } }] }, reg, { text: 'x', file: 'flow.json', now: '2026-12-01T00:00:00Z' });
    const nodes = sheets.find((s) => s.name === 'Nodes')!;
    const at = (h: string) => nodes.columns![nodes.rows[0]!.indexOf(h)]!;
    expect(at('shape').list).toEqual({ values: ['process', 'decision', 'terminator', 'document', 'data', 'subprocess', 'connector', 'hexagon'] });
    expect(at('lane').list).toEqual({ range: "'Lanes'!$A$2:$A$1048576" });
    expect(at('style.bold').list).toEqual({ values: ['TRUE', 'FALSE'] });
    expect(at('id')).toMatchObject({ format: 'text', note: { title: 'id' } });
    expect(at('_source')).toMatchObject({ hidden: true });
    const aboutSheet = sheets.at(-1)!;
    expect(aboutSheet).toMatchObject({ name: 'About', hidden: 'very', protect: true });
    expect(aboutSheet.rows.slice(0, 8)).toEqual([['format', 'jtd-diagram-data'], ['format version', '1'], ['type', 'flowchart'], ['source version', '1'], ['file', 'flow.json'], ['exported', '2026-12-01T00:00:00Z'], ['fingerprint', fingerprint('x')], ['template', 'no']]);
    const gantt = exportWorkbook(plan, reg).find((s) => s.name === 'Diagram')!;
    expect(gantt.rows.find((r) => r[0] === 'start')![1]).toEqual({ day: '2027-01-04' });
  });

  it('makes a template: the same sheets with no rows', () => {
    const t = exportWorkbook(plan, reg, { template: true });
    expect(t.find((s) => s.name === 'Tasks')!.rows).toHaveLength(1);
    expect(t.find((s) => s.name === 'Diagram')!.rows.slice(1).every((r) => r[1] === undefined)).toBe(true);
  });
});

describe('importing changes (URS-WS-050, URS-WS-051)', () => {
  it('changes cells, adds rows, and clears a field with a blank cell', () => {
    const sheets = sheetsOf(flow);
    const nodes = sheet(sheets, 'Nodes');
    nodes.rows[2]![col(nodes, 'label')] = 'Pay invoice';
    nodes.rows[2]![col(nodes, 'owner')] = '';
    nodes.rows.push(['c', undefined, 'Archive', undefined, 'ops', undefined]);
    sheet(sheets, 'Nodes – to').rows.push(['b', 'c', undefined, undefined]);
    const r = ok(importWorkbook(sheets as SheetIn[], { doc: flow }, reg));
    expect(r.problems).toEqual([]);
    expect(r.doc.nodes).toEqual([
      { id: 'a', label: 'Start', lane: 'ops', shape: 'terminator', to: [{ node: 'b', label: 'go' }] },
      { id: 'b', label: 'Pay invoice', lane: 'fin', to: [{ node: 'c' }] },
      { id: 'c', label: 'Archive', lane: 'ops' },
    ]);
    expect(r.counts.find((c) => c.sheet === 'Nodes')).toEqual({ sheet: 'Nodes', added: 1, changed: 1, removed: 0 });
  });

  it('follows the row order, and finds rows by key even when the hidden place is stale', () => {
    const sheets = sheetsOf(flow);
    const nodes = sheet(sheets, 'Nodes');
    nodes.rows = [nodes.rows[0]!, nodes.rows[2]!, nodes.rows[1]!];
    const r = ok(importWorkbook(sheets as SheetIn[], { doc: flow }, reg));
    expect((r.doc.nodes as { id: string }[]).map((n) => n.id)).toEqual(['b', 'a']);
    expect((r.doc.nodes as { to?: unknown }[])[1]!.to).toEqual([{ node: 'b', label: 'go' }]);
  });

  it('keeps or removes rows and columns the workbook lacks, as asked; never a required field or key', () => {
    const sheets = sheetsOf(flow);
    const nodes = sheet(sheets, 'Nodes');
    const ownerAt = col(nodes, 'owner');
    nodes.rows = nodes.rows.slice(0, 2).map((r) => r.filter((_, x) => x !== ownerAt && x !== col(nodes, 'shape')));
    const keep = ok(importWorkbook(sheets as SheetIn[], { doc: flow }, reg));
    expect((keep.doc.nodes as { id: string; owner?: string; shape?: string }[]).map((n) => [n.id, n.owner, n.shape])).toEqual([
      ['a', undefined, 'terminator'],
      ['b', 'Ann', undefined],
    ]);
    const remove = ok(importWorkbook(sheets as SheetIn[], { doc: flow }, reg, { columns: 'remove', rows: 'remove' }));
    expect(remove.doc.nodes).toEqual([{ id: 'a', label: 'Start', lane: 'ops', to: [{ node: 'b', label: 'go' }] }]);
    expect(remove.counts.find((c) => c.sheet === 'Nodes')!.removed).toBe(1);
    // A sheet left out: its lists kept, or removed.
    const noLinks = sheetsOf(flow).filter((s) => s.name !== 'Nodes – to');
    expect((ok(importWorkbook(noLinks as SheetIn[], { doc: flow }, reg)).doc.nodes as { to?: unknown }[])[0]!.to).toEqual([{ node: 'b', label: 'go' }]);
    expect((ok(importWorkbook(noLinks as SheetIn[], { doc: flow }, reg, { columns: 'remove' })).doc.nodes as { to?: unknown }[])[0]!.to).toBeUndefined();
  });

  it('reports values that do not fit, by cell, and leaves them unwritten', () => {
    const sheets = sheetsOf(flow);
    const nodes = sheet(sheets, 'Nodes');
    nodes.rows[1]![col(nodes, 'shape')] = 'star';
    nodes.rows[2]![col(nodes, 'id')] = '';
    const r = ok(importWorkbook(sheets as SheetIn[], { doc: flow }, reg));
    expect(r.problems).toEqual([
      { at: 'Nodes!B2', message: 'shape: Must be one of: process, decision, terminator, document, data, subprocess, connector, hexagon.' },
      { at: 'Nodes!A3', message: 'id is required, so it was not cleared.' },
    ]);
    expect((r.doc.nodes as { shape?: string }[])[0]!.shape).toBe('terminator');
    expect(r.cellOf('/nodes/1/lane')).toBe('Nodes!E3');
    expect(r.cellOf('/nodes/0/to/0/node')).toBe('Nodes – to!B2');
  });

  it('moves items in a tree by their Parent, and puts an unknown parent at the top with a problem', () => {
    const sheets = sheetsOf(plan);
    const tasks = sheet(sheets, 'Tasks');
    tasks.rows[5]![0] = 'p1';
    tasks.rows[3]![0] = 'nowhere';
    const r = ok(importWorkbook(sheets as SheetIn[], { doc: plan }, reg));
    expect((r.doc.tasks as { id: string; tasks?: { id: string }[] }[]).map((t) => [t.id, t.tasks?.map((x) => x.id)])).toEqual([
      ['p1', ['a', 'c']],
      ['b', undefined],
      ['p2', undefined],
    ]);
    expect(r.problems).toEqual([{ at: 'Tasks!A4', message: 'No item “nowhere” to put this one inside; it was put at the top level.' }]);
  });

  it('refuses another type, notes unknown sheets and columns and a source changed since the export', () => {
    expect(importWorkbook(sheetsOf(plan) as SheetIn[], { doc: flow }, reg)).toEqual({ refused: 'This workbook holds a “gantt” diagram; the open file is a “flowchart” diagram.' });
    const sheets = exportWorkbook(flow, reg, { text: 'old' }).map((s) => ({ name: s.name, rows: s.rows.map((r) => [...r]) }));
    sheets.push({ name: 'Scratch', rows: [['x']] });
    sheet(sheets, 'Lanes').rows[0]!.push('colour');
    const r = ok(importWorkbook(sheets as SheetIn[], { doc: flow, text: 'new' }, reg));
    expect(r.notes).toEqual(['The diagram changed after this workbook was exported; rows are matched to items by key.', 'Sheet “Scratch” is not part of a flowchart and was left aside.', 'Lanes: column “colour” is not a field here and was left aside.']);
  });
});

describe('patches (URS-WS-052)', () => {
  it('lists only what changed, by pointer, replacing lists whose length changed', () => {
    expect(patches({ a: 1, b: { c: [1, 2] }, d: 'x' }, { a: 1, b: { c: [1, 3] }, e: true })).toEqual([
      { path: '/b/c/1', value: 3 },
      { path: '/d' },
      { path: '/e', value: true },
    ]);
    expect(patches({ l: [1] }, { l: [1, 2] })).toEqual([{ path: '/l', value: [1, 2] }]);
    expect(patches({ 'a/b': 1 }, { 'a/b': 2 })).toEqual([{ path: '/a~1b', value: 2 }]);
  });
});
