---
name: jtd-sap
description: Turn documents, notes, lists or tables into a JTDDiagrammar sap status and workflow (JSON source, "type": "sap") that the JTDDiagrammar app or API draws as SVG. An SAP object’s system and user statuses, the business transactions each allows, and the flexible workflows that approve it. For status profiles, transaction control and flexible workflow. Use when asked to create, draft, extract or update a sap status and workflow for JTDDiagrammar.
---

# SAP status and workflow (JTDDiagrammar)

An SAP object’s system and user statuses, the business transactions each allows, and the flexible workflows that approve it. For status profiles, transaction control and flexible workflow. This skill turns source material into a JTDDiagrammar source document of type `sap`: plain JSON that the app and the API validate and draw. The rules, schema and examples here are generated from the app's own definitions (`pnpm docs:build`), so a document that follows them is accepted as it is.

Files in this skill:

- [schema.json](schema.json): the authoring JSON Schema, the contract the output must meet.
- [examples/maintenance-order.json](examples/maintenance-order.json): System statuses set by business transactions over the user status profile: numbered statuses linked by their ranges, a flag, authorization keys. A flexible workflow started by an event, with start conditions, approval steps with recipients, deadlines and a step condition, rework, rejection, and the status set on release; an annotation and the legend.
- [examples/transaction-control.json](examples/transaction-control.json): `matrix: true`: one row per business transaction, with a mark per user status: allowed, allowed with a warning, forbidden, sets or deletes the status. Each transaction lists the transaction codes or apps that run it (`tcodes`), as do the approval steps. `annotate: true` puts the conditions into annotations, `annotationTarget: label` names what each is attached to, and `annotationGroups: [tag]` lists the notes by tag (one with two tags under both).
- [examples/document-flow.json](examples/document-flow.json): The documents the order creates, each in the status it is created in and joined to it by a dotted line, with arrows from preceding to subsequent documents. The purchase requisition’s release strategy: release conditions as a gate, release codes released after their prerequisites (two in parallel), release indicators, and release at once when the conditions do not hold.
- [examples/purchase-requisition.json](examples/purchase-requisition.json): An object with no status profile, charted from its documents and release strategy: one column per document. Both release codes can reject (`reject: true`): the requester changes the requisition and resubmits, which starts the strategy again.
- [examples/events.json](examples/events.json): Signals raised when a status is set, in a Signals row, each sent to subscribers in a Subscribers row: external systems over a channel (the arrow’s label) and a BAdI. A named rule, evaluated by BRF+, is the plant manager’s step condition.

## How to ingest material

1. **Read all of the material first.** It may be prose, meeting notes, a procedure, an email, a list, a table or spreadsheet export (CSV), slides, or an existing diagram or another tool's export. Note what it says, not what is usual.
2. **Find the elements a sap status and workflow draws**, and how they relate (see *What to draw* below). In a table, each row is usually one element and its columns its properties; map columns to fields by meaning, not by position.
3. **Give every element an `id`**: short, unique in the document, lowercase with hyphens, made from its name (`approve-order`). Ids must match `^[A-Za-z_][A-Za-z0-9_.-]*$`. References between elements use these ids.
4. **Use the material's own words** for labels and names, kept short. Keep the order the material gives.
5. **Record where things came from**: where the schema has a `quote` field, set it to a short verbatim excerpt (at most 20 words) that supports the element.
6. **Do not invent.** Leave out anything the material does not state, and let defaults apply. If something essential is missing or ambiguous, make the smallest reasonable assumption and say so in your reply.
7. **Write the document** (see *Output*), then **check it** against `schema.json` and the rules below, and fix every error.

## What to draw: sap status and workflow rules

- "object" (e.g. "Maintenance order (PM01)") and "profile" (the status profile, e.g. "ZPMORD") head the chart.
- "systemStatuses": [{ "code", "label" }] in the order the object passes them (e.g. CRTD, REL, TECO, CLSD). Only business transactions set them.
- "userStatuses": the profile's user statuses, each with a "code" unique across system and user statuses. A numbered status ("number" 1–99) is one of the sequence; "low" and "high" bound the numbers that may follow it; exactly one numbered status is "initial". A status without "number" is a flag, active alongside others. "system" is the system status whose column it belongs in. "control": { "<transaction id>": "allowed" | "warning" | "forbidden" } is transaction control while it is active; "setBy" and "deletedBy" list the transactions that set or delete it.
- "transactions": [{ "id", "label", "tcodes", "sets" }]: business transactions (e.g. Release), the transaction codes or apps that run them (e.g. "IW32"), and the system statuses each sets.
- "workflows": flexible workflows, each with a "trigger": { "status", "event" }, start "conditions", "steps" in order ({ "id", "label", "recipients", "conditions", "deadline", "rework": "repeat" | "continue" | "restart", "status" }) and the statuses set when "released" or "rejected".
- "documents": the document flow ({ "id", "label", "kind", "status" it is created in, "from": [preceding document ids] }). "releaseStrategies": classic release strategies ({ "id", "label", "document", "conditions", "codes": [{ "code", "label", "prerequisites", "indicator", "reject" }] }), at most eight codes. An object without a status profile (e.g. a purchase requisition) has no statuses: chart its documents and release strategies.
- "rules": [{ "id", "text" }] are named decisions that conditions refer to in "rules"; "signals" are events published when a status is set.

## Output

- One JSON object: `"version": "1"`, `"type": "sap"`, an optional `"title"`, and the type's fields. Required at the top: `version`, `type`.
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

> Our PM orders use status profile ZPMORD. A new order starts in user status INIT (10), which can move to APPR (20); release is forbidden in INIT and allowed in APPR. Releasing sets REL. Orders over 10,000 EUR need approval by the planning manager within 2 days; approval sets APPR.

Output:

```json
{
  "version": "1",
  "type": "sap",
  "title": "Maintenance order status",
  "object": "Maintenance order",
  "profile": "ZPMORD",
  "systemStatuses": [
    {
      "code": "CRTD",
      "label": "Created"
    },
    {
      "code": "REL",
      "label": "Released",
      "quote": "Releasing sets REL"
    }
  ],
  "userStatuses": [
    {
      "code": "INIT",
      "label": "Initial",
      "number": 10,
      "low": 10,
      "high": 20,
      "initial": true,
      "system": "CRTD",
      "control": {
        "release": "forbidden"
      },
      "quote": "starts in user status INIT (10)"
    },
    {
      "code": "APPR",
      "label": "Approved",
      "number": 20,
      "low": 20,
      "high": 20,
      "system": "CRTD",
      "control": {
        "release": "allowed"
      }
    }
  ],
  "transactions": [
    {
      "id": "release",
      "label": "Release",
      "tcodes": [
        "IW32"
      ],
      "sets": [
        "REL"
      ]
    }
  ],
  "workflows": [
    {
      "id": "approval",
      "label": "Order approval",
      "trigger": {
        "status": "INIT",
        "event": "Order created"
      },
      "conditions": [
        "Estimated costs > 10,000 EUR"
      ],
      "steps": [
        {
          "id": "manager",
          "recipients": "Planning manager",
          "deadline": "2d",
          "quote": "approval by the planning manager within 2 days"
        }
      ],
      "released": "APPR"
    }
  ]
}
```

## Fields

Every field of the type, besides `version`, `type`, `title` and `theme`. `style` fields (colours, lines, text, sizes) and their full rules are in [schema.json](schema.json).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `object` | string |  | Object, e.g. "Maintenance order (PM01)"; the title when there is none, else shown in the title block. |
| `profile` | string |  | Status profile, e.g. `ZPMORD`; shown in the title block. |
| `info` | object |  | More of the title block, e.g. `{ "Order type": "PM01" }`. |
| `matrix` | boolean |  | Draw transaction control as a matrix: one row per business transaction, a mark per status that allows it (✓), allows it with a warning (!), forbids it (⊘), sets it (+) or deletes it (−). |
| `transitions` | `arrows` \| `ranges` |  | `arrows`: from each numbered user status to every status in its range. `ranges`: the range written under the status instead. |
| `annotate` | boolean |  | Put start and step conditions into annotations instead of on the chart. |
| `annotationTarget` | `none` \| `id` \| `label` |  | Name what each annotation is attached to, in bold above its note: by `id` or by `label`; `none` (default) leaves it out. |
| `annotationGroups` | list of `type` \| `owner` \| `tag` |  | Group the notes under headings, level after level: by `type` (kind of shape, e.g. Task, Gate), `owner` or `tag`. E.g. `["type", "owner"]`: by type, then by owner within each. A note with several tags is listed under each. |
| `legend` | boolean |  | Draw a legend of the shapes, marks and lines used. |
| `styles` | styles by key |  | Default style per section (`systemStatuses`, `userStatuses`, `steps`); each item’s own `style` overrides it field by field. |
| `edgeStyle` | style |  | Default style for every arrow. |
| `systemStatuses` | list of objects |  | System statuses in order, e.g. CRTD, REL, TECO, CLSD: the top row. Only business transactions set them. |
| `systemStatuses[].code` | string | yes | Status code, e.g. `REL` or `INIT`; unique across system and user statuses. |
| `systemStatuses[].label` | string |  | Text, e.g. "Released". |
| `systemStatuses[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `systemStatuses[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `systemStatuses[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `systemStatuses[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `userStatuses` | list of objects |  | The status profile’s user statuses: numbered ones in sequence (one active at a time) and flags without a number (any number active). |
| `userStatuses[].code` | string | yes | Status code, e.g. `REL` or `INIT`; unique across system and user statuses. |
| `userStatuses[].label` | string |  | Text, e.g. "Approved"; the column header. |
| `userStatuses[].number` | integer |  | Status number: its place in the sequence. Without one the status is a flag. |
| `userStatuses[].low` | integer |  | Lowest number the next status may have; default its own. |
| `userStatuses[].high` | integer |  | Highest number the next status may have; default its own. |
| `userStatuses[].initial` | boolean |  | Set when the object is created. |
| `userStatuses[].system` | string |  | System status it is used in, which places its column; default the previous numbered status’s. |
| `userStatuses[].auth` | string |  | Authorization key: who may set or delete it. |
| `userStatuses[].control` | object |  | Transaction control while it is active, by business transaction id: `allowed`, `warning` (allowed with a warning) or `forbidden`. |
| `userStatuses[].setBy` | list of string |  | Business transactions that set it. |
| `userStatuses[].deletedBy` | list of string |  | Business transactions that delete it. |
| `userStatuses[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `userStatuses[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `userStatuses[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `userStatuses[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `transactions` | list of objects |  | Business transactions, e.g. Release or Complete technically. |
| `transactions[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `transactions[].label` | string |  | Defaults to the id. |
| `transactions[].tcodes` | list of string |  | Transaction codes or apps that run it, e.g. `IW32`; shown after its name on arrows and under it in the matrix. |
| `transactions[].sets` | list of string |  | System statuses it sets; labels the arrow into each. |
| `transactions[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `transactions[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `transactions[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `transactions[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `workflows` | list of objects |  | Flexible workflows: one row each. |
| `workflows[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `workflows[].label` | string | yes | Workflow name. |
| `workflows[].trigger` | object |  | What starts it: a dashed arrow from the status. |
| `workflows[].trigger.status` | string | yes | Status whose setting raises the event that starts it. |
| `workflows[].trigger.event` | string |  | Event, e.g. "Order created"; default "<status> set". |
| `workflows[].conditions` | list of string |  | Start conditions: the workflow is used only when they hold. Drawn as a gate. |
| `workflows[].rules` | list of string |  | Rules (from `rules`) that are start conditions too; shown with them. |
| `workflows[].steps` | list of objects | yes | Approval steps, in order: Release leads on, Reject cancels the workflow. |
| `workflows[].steps[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `workflows[].steps[].label` | string |  | Defaults to "Approve". |
| `workflows[].steps[].recipients` | string |  | Who approves, e.g. a role found by agent determination; shown under the label. |
| `workflows[].steps[].conditions` | list of string |  | Step conditions: the step runs only when they hold, else it is skipped. Shown as "If: …" under the label, or in its annotation with `annotate`. |
| `workflows[].steps[].rules` | list of string |  | Rules (from `rules`) that are step conditions too; shown with them. |
| `workflows[].steps[].deadline` | string |  | Time allowed, e.g. "2d" (clock badge). |
| `workflows[].steps[].tcodes` | list of string |  | Transaction codes or apps the approver works in, e.g. "My Inbox"; shown under the recipients. |
| `workflows[].steps[].optional` | boolean |  | Optional step (dashed). |
| `workflows[].steps[].rework` | `repeat` \| `continue` \| `restart` |  | The approver can send it back to the requester for rework; after resubmission the workflow `repeat`s the step, `continue`s with the next, or `restart`s. |
| `workflows[].steps[].status` | string |  | Status the object is in during the step, which places it; default the workflow’s trigger status. |
| `workflows[].steps[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `workflows[].steps[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `workflows[].steps[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `workflows[].steps[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `workflows[].released` | string |  | Status set when it is released. |
| `workflows[].rejected` | string |  | Status set when it is rejected. |
| `workflows[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `workflows[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `workflows[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `workflows[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `releaseStrategies` | list of objects |  | Classic release strategies, e.g. for purchase requisitions: one row each. |
| `releaseStrategies[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `releaseStrategies[].label` | string | yes | Strategy name, e.g. "Z1 Requisitions over 10,000 EUR". |
| `releaseStrategies[].document` | string |  | Document it releases: a dashed arrow from the document starts it. |
| `releaseStrategies[].status` | string |  | Status the object is in while it runs, which places it; default the document’s. |
| `releaseStrategies[].conditions` | list of string |  | Release conditions (classification), e.g. "Total value > 10,000 EUR": the strategy applies only when they hold, else the document is released at once. Drawn as a gate. |
| `releaseStrategies[].rules` | list of string |  | Rules (from `rules`) that are release conditions too; shown with them. |
| `releaseStrategies[].codes` | list of objects | yes | Release codes (release points), at most eight. |
| `releaseStrategies[].codes[].code` | string | yes | Two-character release code, e.g. `P1`. |
| `releaseStrategies[].codes[].label` | string |  | Who releases, e.g. "Purchasing manager". |
| `releaseStrategies[].codes[].prerequisites` | list of string |  | Codes that must release first; none: released straight away. |
| `releaseStrategies[].codes[].indicator` | string |  | Release indicator once released, e.g. "2 – Released, changeable". |
| `releaseStrategies[].codes[].reject` | boolean |  | The holder can reject: the requester changes the document and resubmits, which starts the strategy again. |
| `releaseStrategies[].codes[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `releaseStrategies[].codes[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `releaseStrategies[].codes[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `releaseStrategies[].codes[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `releaseStrategies[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `releaseStrategies[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `releaseStrategies[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `releaseStrategies[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `rules` | list of objects |  | Named rules (decisions), e.g. "Amount > 50,000 EUR". Gates, steps and conditions refer to them by id in `rules`. |
| `rules[].id` | string | yes | Rule id. |
| `rules[].text` | string | yes | What the rule says. |
| `rules[].via` | `workflow condition` \| `classification` \| `BAdI` \| `BRF+` \| `script` \| `entry criteria` \| `other` |  | How it is evaluated. |
| `signals` | list of objects |  | Signals: facts published when a state is entered, delivered to subscribers. Drawn in a Signals row, with subscribers that are not workflows in a Subscribers row. |
| `signals[].id` | string | yes | Signal id. |
| `signals[].label` | string |  | Named in the past tense, e.g. "Order released"; defaults to the id. |
| `signals[].on` | string | yes | Status code whose setting publishes it. |
| `signals[].to` | list of objects |  | Subscribers: each names exactly one of `workflow`, `operation`, `handler` or `system`. |
| `signals[].to[].workflow` | string |  | Workflow it starts: a dashed arrow to its start. |
| `signals[].to[].operation` | string |  | Operation it calls. |
| `signals[].to[].handler` | string |  | Handler that receives it, e.g. a BAdI or a script. |
| `signals[].to[].system` | string |  | External system it is sent to. |
| `signals[].to[].channel` | string |  | How it is delivered, e.g. "event mesh", "IDoc"; the arrow’s label. |
| `signals[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `signals[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `signals[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `signals[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `documents` | list of objects |  | The document flow: documents created as the object moves on, e.g. a purchase requisition on release. One row. |
| `documents[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `documents[].label` | string | yes | Document, e.g. "Purchase requisition". |
| `documents[].kind` | string |  | Document type, e.g. "NB"; shown under the label. |
| `documents[].status` | string |  | Status in which it is created: its column, and a dotted line from that status. |
| `documents[].from` | list of string |  | Preceding documents: an arrow from each. |
| `documents[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `documents[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `documents[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `documents[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
