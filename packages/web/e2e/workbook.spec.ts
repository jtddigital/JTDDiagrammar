import { expect, test, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { readWorkbook, workbook, type ReadSheet } from '../../documents/src/index.ts';
import { open, preview, setSource, status } from './helpers.ts';

const plan = {
  version: '1',
  type: 'gantt',
  title: 'Plan',
  start: '2027-01-04',
  tasks: [
    { id: 'design', name: 'Design', duration: 5, owner: 'UX' },
    { id: 'build', name: 'Build', duration: 10, after: ['design'] },
  ],
};
const source = (page: Page) => page.locator('.cm-content');
const dialog = (page: Page) => page.getByRole('dialog');
const read = async (path: string) => readWorkbook(new Uint8Array(readFileSync(path)), async (b, limit) => new Uint8Array(inflateRawSync(b, { maxOutputLength: limit + 1 })));
/** Write sheets back as a workbook, as Excel would after an edit. */
const write = async (sheets: ReadSheet[], path: string) => writeFileSync(path, await workbook(sheets.map((s) => ({ name: s.name, rows: s.rows, ...(s.hidden && { hidden: true }) })), async (b) => new Uint8Array(deflateRawSync(b))));

async function exportData(page: Page, path: string, setup?: () => Promise<void>) {
  await page.getByRole('button', { name: 'Export data to Excel' }).click();
  await expect(dialog(page)).toContainText('Export data to Excel');
  await setup?.();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Export', exact: true }).click()]);
  await download.saveAs(path);
  await expect(dialog(page)).toHaveCount(0);
  return download.suggestedFilename();
}

test('diagram data goes out to Excel and comes back with a preview (URS-WS-047..052)', async ({ page }, info) => {
  await open(page);
  await setSource(page, plan);
  await expect(status(page)).toHaveText('Valid');
  const out = info.outputPath('plan.xlsx');
  // The fields in use are chosen; ids are always in; owner is in use, so it is ticked.
  await exportData(page, out, async () => {
    const tasks = dialog(page).locator('[data-sheet="Tasks"]');
    await tasks.locator('summary').click();
    await expect(tasks.getByRole('checkbox', { name: 'id', exact: true })).toBeDisabled();
    await expect(tasks.getByRole('checkbox', { name: 'owner', exact: true })).toBeChecked();
    await expect(tasks.getByRole('checkbox', { name: 'quote', exact: true })).not.toBeChecked();
  });
  const sheets = await read(out);
  expect(sheets.map((s) => s.name)).toEqual(['Diagram', 'Tasks', 'About']);
  const tasks = sheets[1]!;
  expect(tasks.rows[0]!.slice(0, 6)).toEqual(['Parent', 'id', 'name', 'duration', 'after', 'owner']);
  // Edit like a person would: rename, a bad duration, a new row.
  tasks.rows[1]![2] = 'Design and research';
  tasks.rows[2]![3] = 'ten';
  tasks.rows.push([undefined, 'launch', 'Launch', 0, 'build']);
  const edited = info.outputPath('edited.xlsx');
  await write(sheets, edited);

  await page.getByRole('button', { name: 'Import data from Excel' }).click();
  await dialog(page).getByLabel('Workbook').setInputFiles(edited);
  const previewArea = dialog(page).getByRole('region', { name: 'Preview' });
  await expect(previewArea.locator('tbody tr')).toHaveText([/Tasks\s*1\s*1\s*0/]);
  await expect(previewArea.getByRole('list', { name: 'Problems' })).toContainText('Tasks!D3: duration: Must be a whole number.');
  await expect(previewArea.getByRole('list', { name: 'Changes' })).toContainText('“Launch” added');
  await dialog(page).getByRole('button', { name: 'Apply' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(source(page)).toContainText('"name": "Design and research"');
  await expect(source(page)).toContainText('"id": "launch"');
  // The bad value was not written.
  await expect(source(page)).toContainText('"duration": 10');
  await expect(preview(page).locator('[id="n-launch"]')).toBeVisible();
});

test('rows and columns left out are kept, or removed when asked (URS-WS-050)', async ({ page }, info) => {
  await open(page);
  await setSource(page, plan);
  await expect(status(page)).toHaveText('Valid');
  const out = info.outputPath('plan.xlsx');
  await exportData(page, out);
  const sheets = await read(out);
  const tasks = sheets[1]!;
  const owner = tasks.rows[0]!.indexOf('owner');
  tasks.rows = tasks.rows.slice(0, 2).map((r) => r.filter((_, x) => x !== owner));
  const edited = info.outputPath('edited.xlsx');
  await write(sheets, edited);
  await page.getByRole('button', { name: 'Import data from Excel' }).click();
  await dialog(page).getByLabel('Workbook').setInputFiles(edited);
  await expect(dialog(page)).toContainText('Nothing changes.');
  await dialog(page).getByRole('radio', { name: 'Remove those fields' }).check();
  await dialog(page).getByRole('radio', { name: 'Remove them' }).check();
  await expect(dialog(page).getByRole('region', { name: 'Preview' }).locator('tbody tr')).toHaveText([/Tasks\s*0\s*1\s*1/]);
  await dialog(page).getByRole('button', { name: 'Apply' }).click();
  await expect(source(page)).not.toContainText('"owner"');
  await expect(source(page)).not.toContainText('"id": "build"');
});

test('a template filled in becomes a new diagram file (URS-WS-048, URS-WS-053)', async ({ page }, info) => {
  await open(page);
  await setSource(page, plan);
  await expect(status(page)).toHaveText('Valid');
  const out = info.outputPath('template.xlsx');
  const name = await exportData(page, out, () => dialog(page).getByRole('checkbox', { name: /Template/ }).check());
  expect(name).toMatch(/template\.xlsx$/);
  const sheets = await read(out);
  expect(sheets[1]!.rows).toHaveLength(1);
  const diagram = sheets[0]!;
  diagram.rows.find((r) => r[0] === 'title')![1] = 'From Excel';
  diagram.rows.find((r) => r[0] === 'start')![1] = { day: '2027-03-01' };
  sheets[1]!.rows.push([undefined, 'one', 'First task', 3], [undefined, 'two', 'Second task', 2, 'one']);
  const filled = info.outputPath('Roadmap.xlsx');
  await write(sheets, filled);
  await page.getByRole('button', { name: 'Import data from Excel' }).click();
  await dialog(page).getByLabel('Workbook').setInputFiles(filled);
  await dialog(page).getByRole('checkbox', { name: /As a new file/ }).check();
  await expect(dialog(page)).toContainText('A new gantt chart');
  await dialog(page).getByRole('button', { name: 'Create file' }).click();
  await expect(page.getByRole('region', { name: 'Files' }).getByText('Roadmap.json')).toBeVisible();
  await expect(source(page)).toContainText('"title": "From Excel"');
  await expect(preview(page).locator('[id="n-two"]')).toBeVisible();
  await expect(status(page)).toHaveText('Valid');
});

test('a workbook of another type is refused, and so is a file that is not a workbook (URS-WS-052, URS-WS-054)', async ({ page }, info) => {
  await open(page);
  await setSource(page, plan);
  await expect(status(page)).toHaveText('Valid');
  const out = info.outputPath('plan.xlsx');
  await exportData(page, out);
  await setSource(page, { version: '1', type: 'flowchart', nodes: [{ id: 'a' }] });
  await expect(status(page)).toHaveText('Valid');
  await page.getByRole('button', { name: 'Import data from Excel' }).click();
  await dialog(page).getByLabel('Workbook').setInputFiles(out);
  await expect(dialog(page).getByRole('alert')).toHaveText('This workbook holds a “gantt” diagram; the open file is a “flowchart” diagram.');
  await expect(dialog(page).getByRole('button', { name: 'Apply' })).toBeDisabled();
  const junk = info.outputPath('junk.xlsx');
  writeFileSync(junk, 'not a workbook');
  await dialog(page).getByLabel('Workbook').setInputFiles(junk);
  await expect(dialog(page).getByRole('alert').first()).toContainText('Not a workbook');
});
