---
name: jtd-gantt
description: "Turn documents, notes, lists or tables into a JTDDiagrammar gantt chart (JSON source of type gantt) that the JTDDiagrammar app or API draws as SVG. Tasks, milestones and their dependencies over time. For project plans. Use when asked to create, draft, extract or update a gantt chart for JTDDiagrammar."
---

# Gantt chart (JTDDiagrammar)

Tasks, milestones and their dependencies over time. For project plans. This skill turns source material into a JTDDiagrammar source document of type `gantt`: plain JSON that the app and the API validate and draw. The rules, schema and examples here are generated from the app's own definitions (`pnpm docs:build`), so a document that follows them is accepted as it is.

Files in this skill:

- [schema.json](schema.json): the authoring JSON Schema, the contract the output must meet.
- [examples/basic.json](examples/basic.json): Phases with tasks inside (summaries roll up), finish-to-start links, an approval gate and a launch milestone. Weekends are shaded and skipped.
- [examples/links.json](examples/links.json): All four links: finish-to-start (with a buffer), start-to-start with a lag, finish-to-finish, and start-to-finish; a deliverable at the end.
- [examples/styled.json](examples/styled.json): Styles by owner and type, a tag, three levels of items, external work (dashed), a buffer, a gate and a deliverable; a holiday, a deadline and today. The legend lists what is used.

## How to ingest material

1. **Read all of the material first.** It may be prose, meeting notes, a procedure, an email, a list, a table or spreadsheet export (CSV), slides, or an existing diagram or another tool's export. Note what it says, not what is usual.
2. **Find the elements a gantt chart draws**, and how they relate (see *What to draw* below). In a table, each row is usually one element and its columns its properties; map columns to fields by meaning, not by position.
3. **Give every element an `id`**: short, unique in the document, lowercase with hyphens, made from its name (`approve-order`). Ids must match `^[A-Za-z_][A-Za-z0-9_.-]*$`. References between elements use these ids.
4. **Use the material's own words** for labels and names, kept short. Keep the order the material gives.
5. **Record where things came from**: where the schema has a `quote` field, set it to a short verbatim excerpt (at most 20 words) that supports the element.
6. **Do not invent.** Leave out anything the material does not state, and let defaults apply. If something essential is missing or ambiguous, make the smallest reasonable assumption and say so in your reply.
7. **Write the document** (see *Output*), then **check it** against `schema.json` and the rules below, and fix every error.

## What to draw: gantt chart rules

- "start" (required) is the project start, the earliest date in the material. All dates are "YYYY-MM-DD"; if the material leaves out the year, take the coming one and say so.
- "tasks": one item per task, milestone, deliverable or approval the material names, each with "id" and "name". Phases or work packages are items holding their items in their own "tasks" (any depth); they get no dates or duration: they span what is inside.
- "type": "task" (the default, a bar), "milestone" (a date, no time: due dates, go-lives, launches), "deliverable", "gate" (an approval that holds back what follows), "buffer" (reserve time), "external" (work outside the team).
- Timing, from what the material states: "start" and "end" only for dates it fixes; "duration" in working days (1 week = 5) for lengths; "after": ["<id>"] when one thing follows another (finish-to-start), or "<id> SS", "<id> FF", "<id> SF" and lags such as "<id> FS+2" only when the material says so. Never invent dependencies; a task with neither a duration nor both dates is taken as one day (a warning).
- "owner" for who does it. "deadline" for a final deadline (a red line); "today" for the date the plan is reported at (a green line), only when the material gives one. "calendar": { "holidays": [...] } for days off; "workdays" only if not Monday to Friday.
- "timescale": "day", "week" or "month" (or "quarter") when the person asks for the chart by that unit; leave it out to let the length of the work decide.
- "sort": "start" or "end" when the person wants rows by start or finish date; leave it out to keep the order of the material. "sortLevels" (e.g. [2]) limits sorting to those WBS levels, 1 being the top.
- "columns" chooses the table: e.g. ["wbs", "name", "owner", "start", "end", "duration"]; [] for none.

## Output

- One JSON object: `"version": "1"`, `"type": "gantt"`, an optional `"title"`, and the type's fields. Required at the top: `version`, `type`, `start`, `tasks`.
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

> Kick-off on 4 Jan 2027. Design takes two weeks, then build three weeks. Testing starts a week into build and ends with it. Launch when testing is done.

Output:

```json
{
  "version": "1",
  "type": "gantt",
  "title": "Project plan",
  "start": "2027-01-04",
  "tasks": [
    {
      "id": "design",
      "name": "Design",
      "duration": 10
    },
    {
      "id": "build",
      "name": "Build",
      "duration": 15,
      "after": [
        "design"
      ]
    },
    {
      "id": "test",
      "name": "Testing",
      "duration": 10,
      "after": [
        "build SS+5",
        "build FF"
      ]
    },
    {
      "id": "launch",
      "name": "Launch",
      "type": "milestone",
      "after": [
        "test"
      ]
    }
  ]
}
```

## Fields

Every field of the type, besides `version`, `type`, `title` and `theme`. `style` fields (colours, lines, text, sizes) and their full rules are in [schema.json](schema.json).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `start` | string | yes | Project start: items without fixed dates start no earlier. `YYYY-MM-DD`. |
| `deadline` | string |  | Finishing after this date is a warning; drawn as a red line. `YYYY-MM-DD`. |
| `timescale` | `auto` \| `day` \| `week` \| `month` \| `quarter` |  | The time axis: by `day`, `week`, `month` or `quarter`. `auto` (the default) picks one from the length of the work: days up to about six weeks, weeks up to about six months, then months, then quarters. |
| `sort` | `source` \| `start` \| `end` |  | Row order: `source` (the default) as written; `start` by start date or `end` by finish date, earliest first. Items are sorted among their siblings, so summaries keep their items under them. Ties go to the earlier other date, then the written order; WBS numbers stay with their items. |
| `sortLevels` | list of integer |  | With `sort`: the WBS levels to sort, 1 being the top-level items, 2 the items inside them, and so on; other levels keep the written order. E.g. `[2]` keeps the phases as written and sorts the tasks in each. Every level when absent. |
| `today` | string |  | Today, or the date the plan is reported at: drawn as a green line at the start of the day. `YYYY-MM-DD`. |
| `calendar` | object |  | Working days. Durations and lags count working days only. |
| `calendar.workdays` | list of `sun` \| `mon` \| `tue` \| `wed` \| `thu` \| `fri` \| `sat` |  | Days of the week that are worked (default Monday to Friday). List all seven to count calendar days. |
| `calendar.holidays` | list of string |  | Days off, shaded and skipped. |
| `columns` | list of `wbs` \| `name` \| `owner` \| `start` \| `end` \| `duration` |  | Table columns, in order (default: wbs, name, owner, start, end, duration). An empty list draws no table. |
| `styles` | styles by key |  | Default style per section (`tasks`, `links`); each item’s own `style` overrides it field by field. |
| `styleBy` | object |  | Styles by item type (and `summary` for items with items inside) and by owner. Precedence: `styles.tasks`, then type, then owner, then tags, then the item's own `style`. |
| `styleBy.type` | styles by key |  | Style for every item with this `type`, by value: `task`, `milestone`, `deliverable`, `gate`, `buffer`, `external`, `summary`. |
| `styleBy.owner` | object |  | Style for every item with this `owner`, by value. |
| `tags` | object |  | A style per tag name, for every item with that tag. A tag styled here that no item has is a warning. |
| `legend` | boolean |  | Draw a legend of the item types, styled owners and styled tags used. |
| `tasks` | list of objects | yes | Top-level items; each may hold items of its own, to any depth. |
| `tasks[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `tasks[].name` | string | yes | Shown in the table. |
| `tasks[].type` | `task` \| `milestone` \| `deliverable` \| `gate` \| `buffer` \| `external` |  | `task` (a bar), `milestone` (a diamond), `deliverable` (a page), `gate` (a hexagon: an approval), `buffer` (a hatched bar: reserve time) or `external` (a dashed bar: work outside your control). Milestones, deliverables and gates take no time. An item with items inside is a summary. |
| `tasks[].start` | string |  | Fixed start. The item keeps it even if a link says otherwise (that is a warning). `YYYY-MM-DD`. |
| `tasks[].end` | string |  | Fixed finish. The item keeps it even if a link says otherwise (that is a warning). `YYYY-MM-DD`. |
| `tasks[].duration` | integer |  | Working days. Without it, and without both dates, 1 day is assumed (a warning). |
| `tasks[].after` | list of string |  | Items this one depends on: `"id"` (finish-to-start), or with a link type and a lag or lead in working days: `"id SS"`, `"id FS+2"`, `"id FF-1"`, `"id SF"`. Links may point at summaries. |
| `tasks[].owner` | string |  | Who does it; shown in the table and matched by `styleBy.owner`. |
| `tasks[].tags` | list of string |  | Tag names; each tag styled in `tags` decorates the item, later tags winning. |
| `tasks[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `tasks[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `tasks[].tasks` | list of objects |  | Items inside this one, which makes it a summary spanning them. Same fields as `tasks[]`. |
