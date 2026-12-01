---
name: jtd-orgchart
description: Turn documents, notes, lists or tables into a JTDDiagrammar org chart (JSON source, "type": "orgchart") that the JTDDiagrammar app or API draws as SVG. People and who they report to. For teams and organisations. Use when asked to create, draft, extract or update a org chart for JTDDiagrammar.
---

# Org chart (JTDDiagrammar)

People and who they report to. For teams and organisations. This skill turns source material into a JTDDiagrammar source document of type `orgchart`: plain JSON that the app and the API validate and draw. The rules, schema and examples here are generated from the app's own definitions (`pnpm docs:build`), so a document that follows them is accepted as it is.

Files in this skill:

- [schema.json](schema.json): the authoring JSON Schema, the contract the output must meet.
- [examples/basic.json](examples/basic.json): People and reporting lines, top to bottom.
- [examples/stacked.json](examples/stacked.json): `stack: true`: each team hangs in a column under its manager. The leadership team keeps its row with `stack: false` on its manager.
- [examples/departments.json](examples/departments.json): `department` on each person boxes everyone in it; `departments` styles the boxes and nests Product Design inside Product.
- [examples/multi.json](examples/multi.json): `multi: 2` on a manager: their team is stacked in two columns.
- [examples/tags.json](examples/tags.json): `tags` on people, styled once at the top: contractors dashed, open roles faded. A person's own `style` still wins.
- [examples/compact.json](examples/compact.json): `compact: "both"`: department boxes and teams are rearranged into balanced columns to make the chart small; `horizontal` keeps it narrow, `vertical` short.

## How to ingest material

1. **Read all of the material first.** It may be prose, meeting notes, a procedure, an email, a list, a table or spreadsheet export (CSV), slides, or an existing diagram or another tool's export. Note what it says, not what is usual.
2. **Find the elements a org chart draws**, and how they relate (see *What to draw* below). In a table, each row is usually one element and its columns its properties; map columns to fields by meaning, not by position.
3. **Give every element an `id`**: short, unique in the document, lowercase with hyphens, made from its name (`approve-order`). Ids must match `^[A-Za-z_][A-Za-z0-9_.-]*$`. References between elements use these ids.
4. **Use the material's own words** for labels and names, kept short. Keep the order the material gives.
5. **Record where things came from**: where the schema has a `quote` field, set it to a short verbatim excerpt (at most 20 words) that supports the element.
6. **Do not invent.** Leave out anything the material does not state, and let defaults apply. If something essential is missing or ambiguous, make the smallest reasonable assumption and say so in your reply.
7. **Write the document** (see *Output*), then **check it** against `schema.json` and the rules below, and fix every error.

## What to draw: org chart rules

- "people": one entry per person or role the material names. "name" is the person (or the role, if no name is given), "title" their role.
- "manager" is the id of the person they report to; only the people at the top have none. Do not invent people or reporting lines.
- "department": the department's name, spelt exactly the same for everyone in it; everyone with that name is boxed together under it. A department needs no head. Leave it out where the material gives none. "departments": [{ "name", "parent" }] only when the material says one department sits inside another.
- "tags" (e.g. "contractor", "vacant") mark people for styling; style them in the chart's "tags".
- "direction": "TB" (the default) for most charts; "stack": true, or "compact", for wide teams.

## Output

- One JSON object: `"version": "1"`, `"type": "orgchart"`, an optional `"title"`, and the type's fields. Required at the top: `version`, `type`, `people`.
- It must validate against [schema.json](schema.json) (JSON Schema 2020-12). Objects are closed: no field the schema does not list. Dates are `YYYY-MM-DD`; colours `#rrggbb`.
- When writing a file, write only the JSON (no prose, no code fences) to `<name>.json`. In a chat, reply with the JSON in one `json` block, then a short list of anything you assumed or left out.
- To see it drawn: open the file in the JTDDiagrammar app (Import, or paste it into the Source pane), or POST it to the API: `POST /v1/validate` returns diagnostics with JSON Pointer paths; `POST /v1/render` returns SVG. Fix every error; warnings are advice. The app draws a document with errors as far as it can, so a near miss is still useful to a person, but deliver a document without errors.

## Updating an existing document

- Change only what is asked; keep every other field, the ids and the order as they are, so references and the person's own edits survive.
- New elements get new ids that are not used yet. Removing an element means removing the references to it too.
- Keep fields you do not recognise from a newer version of the schema rather than dropping them, unless validation says they are not allowed.

## Worked examples

### Example 1

Material:

> Dana leads the clinic. Two nurses, Eli and Fay, report to Dana.

Output:

```json
{
  "version": "1",
  "type": "orgchart",
  "title": "Clinic",
  "people": [
    {
      "id": "dana",
      "name": "Dana",
      "title": "Clinic lead"
    },
    {
      "id": "eli",
      "name": "Eli",
      "title": "Nurse",
      "manager": "dana"
    },
    {
      "id": "fay",
      "name": "Fay",
      "title": "Nurse",
      "manager": "dana"
    }
  ]
}
```

### Example 2

Material:

> Gale, the finance director, runs Finance. Hal and Ivy work in Payroll and report to Gale.

Output:

```json
{
  "version": "1",
  "type": "orgchart",
  "title": "Finance",
  "people": [
    {
      "id": "gale",
      "name": "Gale",
      "title": "Finance director",
      "department": "Finance"
    },
    {
      "id": "hal",
      "name": "Hal",
      "manager": "gale",
      "department": "Payroll"
    },
    {
      "id": "ivy",
      "name": "Ivy",
      "manager": "gale",
      "department": "Payroll"
    }
  ]
}
```

## Fields

Every field of the type, besides `version`, `type`, `title` and `theme`. `style` fields (colours, lines, text, sizes) and their full rules are in [schema.json](schema.json).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `direction` | `TB` \| `LR` |  | Top to bottom (default) or left to right. |
| `styles` | styles by key |  | Default style per section (`people`, `lines`, `departments`); each item’s own `style` overrides it field by field. |
| `departments` | list of objects |  | Optional: a style, or a parent department, for departments named on people. Each department is drawn as a box around its people. |
| `departments[].name` | string | yes | As written in `people[].department`. |
| `departments[].parent` | string |  | The department this one is drawn inside. |
| `departments[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `tags` | object |  | A style per tag name, e.g. `{ "contractor": { "dash": "dashed" } }`. It decorates everyone whose `tags` include that name, over `styles.people`; a person's own `style` overrides it field by field. A tag styled here that no one has is a warning. |
| `compact` | `horizontal` \| `vertical` \| `both` |  | Save space by moving department boxes and teams: each team is laid out in a row or in balanced columns, whichever fits best. `horizontal` keeps the chart no wider than it is tall, `vertical` no taller than it is wide (neither ever longer that way than one row), `both` makes it as small as it can. Spacing is tighter that way too. Overrides the chart's `stack` and `multi`; a person's own `stack` or `multi` still wins. |
| `legend` | boolean |  | Draw a legend under the chart: a sample card in each styled tag's style, with the tag's name. Only tags someone has are shown. |
| `stack` | boolean |  | Stack each team under its manager instead of spreading it in a row: a column when top to bottom, a row when left to right. |
| `multi` | integer |  | Split each stacked team into this many columns (rows when left to right). Implies `stack`. |
| `people` | list of objects | yes | Everyone in the chart. |
| `people[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `people[].name` | string | yes | Shown first, on its own line. |
| `people[].title` | string |  | Role, shown under the name. |
| `people[].manager` | string |  | Id of the person this person reports to; omit at the top. |
| `people[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `people[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `people[].stack` | boolean |  | This person's team: stacked (true) or in a row (false). Default: the chart's `stack`. |
| `people[].multi` | integer |  | This person's team stacked in this many columns (rows when left to right). |
| `people[].tags` | list of string |  | Tag names, e.g. `["contractor", "remote"]`. Each tag styled in the chart's `tags` decorates this person; where tags set the same field, the later one wins, and this person's own `style` wins over all of them. |
| `people[].department` | string |  | Department name. People in a department are boxed together, labelled with it; it needs no head, and their manager may be outside it. People reporting to different managers get a box under each. |
