import { compile, compileBestEffort, diffIR, importWorkbook, patches, type GraphIR, type ImportOptions, type SheetIn } from '@jtd/core';
import { useMemo, useState } from 'react';
import { registry } from '../registry.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { applyPatches } from './apply.ts';
import { readXlsx } from './bytes.ts';

interface Props {
  /** The open diagram, if any: its parsed source, text, format and file name. */
  current?: { doc: unknown; text: string; format: string; file?: string };
  /** Write the result: into the open file, or as a new file of that name. */
  onApply(r: { text: string; newFile?: string }): void | Promise<void>;
  onClose(): void;
}

const MAX_LISTED = 40;

/**
 * Import diagram data from Excel (URS-WS-050..053): choose the workbook and what missing columns and rows do,
 * see what will change and what does not fit (by cell) before anything is written, then apply or cancel.
 */
export function ImportDialog({ current, onApply, onClose }: Props) {
  const [sheets, setSheets] = useState<SheetIn[]>();
  const [name, setName] = useState<string>();
  const [readError, setReadError] = useState<string>();
  const [columns, setColumns] = useState<NonNullable<ImportOptions['columns']>>('keep');
  const [rows, setRows] = useState<NonNullable<ImportOptions['rows']>>('keep');
  const [asNew, setAsNew] = useState(!current);
  const [busy, setBusy] = useState(false);

  const result = useMemo(() => {
    if (!sheets) return undefined;
    if (!asNew && current && current.format !== 'json') return { refused: 'Data can be imported into JSON files only, so their formatting is kept. Import it as a new file instead.' };
    return importWorkbook(sheets, asNew || !current ? {} : { doc: current.doc, text: current.text }, registry, { columns, rows });
  }, [sheets, asNew, current, columns, rows]);

  // What the import changes in the drawing, and the diagram's own problems after it, by cell where possible.
  const preview = useMemo(() => {
    if (!result || 'refused' in result) return undefined;
    const before = !asNew && current ? compile(current.doc, registry).diagnostics : [];
    const seen = new Set(before.map((d) => `${d.code} ${d.path}`));
    const after = compile(result.doc, registry)
      .diagnostics.filter((d) => !seen.has(`${d.code} ${d.path}`))
      .map((d) => ({ severity: d.severity, at: result.cellOf(d.path) ?? (d.path || '/'), message: d.message }));
    const changes = !asNew && current ? diffIR(compileBestEffort(current.doc, registry).ir ?? emptyIR, compileBestEffort(result.doc, registry).ir ?? emptyIR).changes.map((c) => c.text) : [];
    return { after, changes };
  }, [result, asNew, current]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setReadError(undefined);
    setSheets(undefined);
    try {
      setSheets(await readXlsx(new Uint8Array(await file.arrayBuffer())));
      setName(file.name.replace(/\.xlsx$/i, ''));
    } catch (e) {
      setReadError(e instanceof Error ? e.message : String(e));
    }
  };

  const apply = async () => {
    if (!result || 'refused' in result) return;
    setBusy(true);
    try {
      if (asNew || !current) await onApply({ text: `${JSON.stringify(result.doc, null, 2)}\n`, newFile: `${name ?? 'Imported'}.json` });
      else await onApply({ text: applyPatches(current.text, patches(current.doc, result.doc)) });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const refused = result && 'refused' in result ? result.refused : undefined;
  const ok = result && !('refused' in result) ? result : undefined;
  const counts = ok?.counts.filter((c) => c.added || c.changed || c.removed) ?? [];
  return (
    <Dialog
      title="Import data from Excel"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn push-right" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn" data-variant="primary" disabled={!ok || busy} onClick={() => void apply()}>
            {asNew || !current ? 'Create file' : 'Apply'}
          </button>
        </>
      }
    >
      <label className="workbook__file stack">
        <span>Workbook exported from this app (.xlsx)</span>
        <input type="file" accept=".xlsx" aria-label="Workbook" onChange={(e) => void choose(e.target.files?.[0])} />
      </label>
      {readError && (
        <p className="workbook__problem" role="alert">
          {readError}
        </p>
      )}
      <fieldset className="workbook__options stack">
        <legend>Columns or sheets the workbook does not have</legend>
        <label className="cluster">
          <input type="radio" name="columns" checked={columns === 'keep'} onChange={() => setColumns('keep')} /> Keep the current values
        </label>
        <label className="cluster">
          <input type="radio" name="columns" checked={columns === 'remove'} onChange={() => setColumns('remove')} /> Remove those fields
        </label>
      </fieldset>
      <fieldset className="workbook__options stack">
        <legend>Rows the workbook does not have</legend>
        <label className="cluster">
          <input type="radio" name="rows" checked={rows === 'keep'} onChange={() => setRows('keep')} /> Keep the items
        </label>
        <label className="cluster">
          <input type="radio" name="rows" checked={rows === 'remove'} onChange={() => setRows('remove')} /> Remove them
        </label>
      </fieldset>
      {current && (
        <label className="cluster">
          <input type="checkbox" checked={asNew} onChange={(e) => setAsNew(e.target.checked)} /> As a new file, leaving the open one as it is
        </label>
      )}
      {refused && (
        <p className="workbook__problem" role="alert">
          {refused}
        </p>
      )}
      {ok && (
        <section className="workbook__preview stack" aria-label="Preview">
          <h3>{asNew || !current ? `A new ${registry.type(ok.type)?.title.toLowerCase() ?? 'diagram'}` : 'What will change'}</h3>
          {ok.notes.map((n) => (
            <p key={n} className="workbook__note text-small">
              {n}
            </p>
          ))}
          {!asNew && current && counts.length === 0 && preview?.changes.length === 0 && <p className="text-small text-muted">Nothing changes.</p>}
          {counts.length > 0 && (
            <table className="workbook__counts text-small">
              <thead>
                <tr>
                  <th>Sheet</th>
                  <th>Added</th>
                  <th>Changed</th>
                  <th>Removed</th>
                </tr>
              </thead>
              <tbody>
                {counts.map((c) => (
                  <tr key={c.sheet}>
                    <td>{c.sheet}</td>
                    <td>{c.added}</td>
                    <td>{c.changed}</td>
                    <td>{c.removed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {preview && preview.changes.length > 0 && (
            <ul className="workbook__changes text-small" aria-label="Changes">
              {preview.changes.slice(0, MAX_LISTED).map((c, i) => (
                <li key={i}>{c}</li>
              ))}
              {preview.changes.length > MAX_LISTED && <li>…and {preview.changes.length - MAX_LISTED} more</li>}
            </ul>
          )}
          {(ok.problems.length > 0 || (preview?.after.length ?? 0) > 0) && (
            <>
              <h3>Problems</h3>
              <ul className="workbook__problems text-small" aria-label="Problems">
                {ok.problems.map((p, i) => (
                  <li key={`v${i}`} data-severity="error">
                    <strong>{p.at}</strong>: {p.message} <span className="text-muted">Not written.</span>
                  </li>
                ))}
                {preview?.after.map((p, i) => (
                  <li key={`d${i}`} data-severity={p.severity}>
                    <strong>{p.at}</strong>: {p.message}
                  </li>
                ))}
              </ul>
              <p className="text-small text-muted">You can apply it anyway: the diagram is drawn as far as it can be, and the problems are listed under the editor.</p>
            </>
          )}
        </section>
      )}
    </Dialog>
  );
}

const emptyIR: GraphIR = { direction: 'LR', nodes: [], edges: [], containers: [] };
