import type { DiagramType, Registry } from '@jtd/core';
import { fieldTable } from './reference.ts';

/**
 * Agent skills, one per diagram type (URS-DOC-007): `skills/jtd-<type>/` with SKILL.md, the type's authoring
 * schema and its examples, generated from the registry so they never drift from what the app accepts. Each skill
 * tells an AI agent how to read material and write a source document of that type.
 */
export const SKILLS_DIR = 'skills';

const dir = (t: DiagramType) => `${SKILLS_DIR}/jtd-${t.id}`;
const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
const fence = (lang: string, body: string) => ['```' + lang, body.trimEnd(), '```'].join('\n');

/** What every type's skill says about reading material and writing source. */
const INGEST = (t: DiagramType) => `1. **Read all of the material first.** It may be prose, meeting notes, a procedure, an email, a list, a table or spreadsheet export (CSV), slides, or an existing diagram or another tool's export. Note what it says, not what is usual.
2. **Find the elements a ${t.title.toLowerCase()} draws**, and how they relate (see *What to draw* below). In a table, each row is usually one element and its columns its properties; map columns to fields by meaning, not by position.
3. **Give every element an \`id\`**: short, unique in the document, lowercase with hyphens, made from its name (\`approve-order\`). Ids must match \`^[A-Za-z_][A-Za-z0-9_.-]*$\`. References between elements use these ids.
4. **Use the material's own words** for labels and names, kept short. Keep the order the material gives.
5. **Record where things came from**: where the schema has a \`quote\` field, set it to a short verbatim excerpt (at most 20 words) that supports the element.
6. **Do not invent.** Leave out anything the material does not state, and let defaults apply. If something essential is missing or ambiguous, make the smallest reasonable assumption and say so in your reply.
7. **Write the document** (see *Output*), then **check it** against \`schema.json\` and the rules below, and fix every error.`;

const OUTPUT = (t: DiagramType) => {
  const required = ((t.schema.required ?? []) as string[]).map((r) => `\`${r}\``).join(', ');
  return `- One JSON object: \`"version": "1"\`, \`"type": "${t.id}"\`, an optional \`"title"\`, and the type's fields. Required at the top: ${required}.
- It must validate against [schema.json](schema.json) (JSON Schema 2020-12). Objects are closed: no field the schema does not list. Dates are \`YYYY-MM-DD\`; colours \`#rrggbb\`.
- When writing a file, write only the JSON (no prose, no code fences) to \`<name>.json\`. In a chat, reply with the JSON in one \`json\` block, then a short list of anything you assumed or left out.
- To see it drawn: open the file in the JTDDiagrammar app (Import, or paste it into the Source pane), or POST it to the API: \`POST /v1/validate\` returns diagnostics with JSON Pointer paths; \`POST /v1/render\` returns SVG. Fix every error; warnings are advice. The app draws a document with errors as far as it can, so a near miss is still useful to a person, but deliver a document without errors.`;
};

const UPDATE = `- Change only what is asked; keep every other field, the ids and the order as they are, so references and the person's own edits survive.
- New elements get new ids that are not used yet. Removing an element means removing the references to it too.
- Keep fields you do not recognise from a newer version of the schema rather than dropping them, unless validation says they are not allowed.`;

/** SKILL.md for one type. */
function skill(t: DiagramType): string {
  const worked = t.ai.examples.map((ex, i) => [`### Example ${i + 1}`, '', 'Material:', '', `> ${ex.input.replace(/\n/g, '\n> ')}`, '', 'Output:', '', fence('json', JSON.stringify(t.ai.fromGenerated(ex.output), null, 2)), ''].join('\n'));
  return [
    '---',
    `name: jtd-${t.id}`,
    // Quoted: a plain YAML value may not hold ": " (URS-DOC-007). A JSON string is a valid YAML double-quoted scalar.
    `description: ${JSON.stringify(`Turn documents, notes, lists or tables into a JTDDiagrammar ${t.title.toLowerCase()} (JSON source of type ${t.id}) that the JTDDiagrammar app or API draws as SVG. ${t.description} Use when asked to create, draft, extract or update a ${t.title.toLowerCase()} for JTDDiagrammar.`)}`,
    '---',
    '',
    `# ${t.title} (JTDDiagrammar)`,
    '',
    `${t.description} This skill turns source material into a JTDDiagrammar source document of type \`${t.id}\`: plain JSON that the app and the API validate and draw. The rules, schema and examples here are generated from the app's own definitions (\`pnpm docs:build\`), so a document that follows them is accepted as it is.`,
    '',
    'Files in this skill:',
    '',
    '- [schema.json](schema.json): the authoring JSON Schema, the contract the output must meet.',
    ...t.examples.map((ex) => `- [examples/${ex.name}.json](examples/${ex.name}.json): ${ex.description ?? `${ex.title}.`}`),
    '',
    '## How to ingest material',
    '',
    INGEST(t),
    '',
    `## What to draw: ${t.title.toLowerCase()} rules`,
    '',
    t.ai.authoring ?? '',
    '',
    '## Output',
    '',
    OUTPUT(t),
    '',
    '## Updating an existing document',
    '',
    UPDATE,
    '',
    '## Worked examples',
    '',
    ...worked,
    '## Fields',
    '',
    'Every field of the type, besides `version`, `type`, `title` and `theme`. `style` fields (colours, lines, text, sizes) and their full rules are in [schema.json](schema.json).',
    '',
    fieldTable(t.schema),
    '',
  ].join('\n');
}

/** The skills folder's index. */
const index = (reg: Registry) =>
  [
    '# Agent skills for JTDDiagrammar',
    '',
    'One skill per diagram type. Each tells an AI agent how to read material (documents, notes, lists, tables) and write a JTDDiagrammar source document of that type, with the type\'s JSON Schema and examples next to it. They follow the Agent Skills layout (a folder with a `SKILL.md` and its files), so they work in Claude Code (copy a folder into `.claude/skills/` or `~/.claude/skills/`), Claude.ai and the Claude API (upload the folder), and any agent that reads `SKILL.md`; for other assistants, paste `SKILL.md` and `schema.json` into the conversation.',
    '',
    '_Generated by `pnpm docs:build` from the diagram types; do not edit by hand._',
    '',
    '| Skill | Diagram type | Use it for |',
    '|-------|--------------|------------|',
    ...reg.types().map((t) => `| [jtd-${t.id}](jtd-${t.id}/SKILL.md) | \`${t.id}\` | ${t.description} |`),
    '',
  ].join('\n');

/** Every generated file under `skills/`, by path (URS-DOC-007). */
export function skills(reg: Registry): Map<string, string> {
  const out = new Map<string, string>([[`${SKILLS_DIR}/README.md`, index(reg)]]);
  for (const t of reg.types()) {
    out.set(`${dir(t)}/SKILL.md`, skill(t));
    out.set(`${dir(t)}/schema.json`, json(t.schema));
    for (const ex of t.examples) out.set(`${dir(t)}/examples/${ex.name}.json`, json(ex.source));
  }
  return out;
}
