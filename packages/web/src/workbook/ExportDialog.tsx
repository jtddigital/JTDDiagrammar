import { defaultSelection, exportWorkbook, layoutOf, PROPERTY_GROUPS, type Selection, type SheetSpec } from '@jtd/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadBlob, fileName } from '../download.ts';
import { registry } from '../registry.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { writeXlsx, XLSX } from './bytes.ts';

interface Props {
  /** The diagram's source, parsed. */
  doc: unknown;
  text: string;
  /** The open file's name, for the download and for remembering the choice. */
  file?: string;
  onClose(): void;
}

const memoryKey = (type: string, file?: string) => `jtd:workbook:${type}:${file ?? ''}`;
const groupLabel = new Map<string, string>(PROPERTY_GROUPS.map((g) => [g.id, g.label]));

function remembered(type: string, file: string | undefined, layout: readonly SheetSpec[]): Selection | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(memoryKey(type, file)) ?? 'null') as Selection | null;
    // Only sheets and fields the type still has.
    return v ? Object.fromEntries(layout.map((s) => [s.name, v[s.name] === false ? false : Array.isArray(v[s.name]) ? (v[s.name] as string[]).filter((f) => s.columns.some((c) => c.field === f)) : s.columns.map((c) => c.field)])) : undefined;
  } catch {
    return undefined;
  }
}

/** A check box that can show "some" (URS-WS-048). */
function Check({ label, checked, some, disabled, onChange }: { label: string; checked: boolean; some?: boolean; disabled?: boolean; onChange(v: boolean): void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => void (ref.current && (ref.current.indeterminate = !!some && !checked)), [some, checked]);
  return (
    <label className="cluster workbook__check">
      <input ref={ref} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/**
 * Export a diagram's data to Excel (URS-WS-047..049): every field per sheet, by category, the fields in use
 * selected, keys and required fields always in; sheets can be left out; a template has no rows.
 */
export function ExportDialog({ doc, text, file, onClose }: Props) {
  const typeId = String((doc as { type?: unknown }).type);
  const type = registry.type(typeId)!;
  const layout = useMemo(() => layoutOf(type.schema), [type]);
  const [selection, setSelection] = useState<Selection>(() => remembered(typeId, file, layout) ?? defaultSelection(doc, layout));
  const [template, setTemplate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const fields = (s: SheetSpec) => {
    const v = selection[s.name];
    return new Set(v === false ? [] : (v ?? []));
  };
  const set = (s: SheetSpec, next: Set<string> | false) => setSelection((x) => ({ ...x, [s.name]: next === false ? false : s.columns.map((c) => c.field).filter((f) => next.has(f)) }));

  const go = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const sheets = exportWorkbook(doc, registry, { selection, template, text, ...(file && { file }), now: new Date().toISOString() });
      const bytes = await writeXlsx(sheets);
      localStorage.setItem(memoryKey(typeId, file), JSON.stringify(selection));
      const base = file ? file.replace(/\.[^.]+$/, '') : fileName((doc as { title?: string }).title);
      downloadBlob(new Blob([bytes as BlobPart], { type: XLSX }), `${base}${template ? ' template' : ''}.xlsx`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Export data to Excel"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn" onClick={() => setSelection(defaultSelection(doc, layout))}>
            Fields in use
          </button>
          <button type="button" className="btn push-right" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn" data-variant="primary" disabled={busy} onClick={() => void go()}>
            {busy ? 'Exporting…' : 'Export'}
          </button>
        </>
      }
    >
      <p className="text-small text-muted">
        One sheet per list, one column per field. Edit it in Excel, then use <strong>Import data</strong> to bring the changes back. Ids and required fields always go out, so each row can find its item again.
      </p>
      <Check label="Template: the sheets without rows, to fill in" checked={template} onChange={setTemplate} />
      <div className="workbook__sheets stack">
        {layout.map((s) => {
          const on = selection[s.name] !== false;
          const chosen = fields(s);
          const groups = PROPERTY_GROUPS.map((g) => ({ ...g, cols: s.columns.filter((c) => c.group === g.id) })).filter((g) => g.cols.length);
          const count = s.columns.filter((c) => c.required || chosen.has(c.field)).length;
          return (
            <div key={s.name} className="workbook__sheet" data-sheet={s.name}>
              <Check label={s.name} checked={on} onChange={(v) => set(s, v ? new Set(s.columns.filter((c) => c.required).map((c) => c.field)) : false)} />
              {on && (
                <details>
                  <summary className="text-small">
                    {count} of {s.columns.length} fields
                  </summary>
                <div className="workbook__groups">
                  {groups.map((g) => {
                    const n = g.cols.filter((c) => c.required || chosen.has(c.field)).length;
                    return (
                      <fieldset key={g.id} className="workbook__group">
                        <legend>
                          <Check
                            label={groupLabel.get(g.id) ?? g.id}
                            checked={n === g.cols.length}
                            some={n > 0}
                            onChange={(v) => {
                              const next = new Set(chosen);
                              for (const c of g.cols) {
                                if (v) next.add(c.field);
                                else next.delete(c.field);
                              }
                              set(s, next);
                            }}
                          />
                        </legend>
                        <div className="workbook__fields">
                          {g.cols.map((c) => (
                            <span key={c.field} title={c.description}>
                              <Check
                                label={c.field}
                                checked={c.required || chosen.has(c.field)}
                                disabled={c.required}
                                onChange={(v) => {
                                  const next = new Set(chosen);
                                  if (v) next.add(c.field);
                                  else next.delete(c.field);
                                  set(s, next);
                                }}
                              />
                            </span>
                          ))}
                        </div>
                      </fieldset>
                    );
                  })}
                </div>
                </details>
              )}
            </div>
          );
        })}
      </div>
      {error && (
        <p className="workbook__problem" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
