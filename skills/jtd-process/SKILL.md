---
name: jtd-process
description: Turn documents, notes, lists or tables into a JTDDiagrammar process (JSON source, "type": "process") that the JTDDiagrammar app or API draws as SVG. An object’s states (in one or more regions), the operations, signals and rules that move it, what each state permits, and its workflows, written in the canonical process terms. For platforms without a type of their own, e.g. IBM Maximo, PTC Windchill, ServiceNow. Use when asked to create, draft, extract or update a process for JTDDiagrammar.
---

# Process (JTDDiagrammar)

An object’s states (in one or more regions), the operations, signals and rules that move it, what each state permits, and its workflows, written in the canonical process terms. For platforms without a type of their own, e.g. IBM Maximo, PTC Windchill, ServiceNow. This skill turns source material into a JTDDiagrammar source document of type `process`: plain JSON that the app and the API validate and draw. The rules, schema and examples here are generated from the app's own definitions (`pnpm docs:build`), so a document that follows them is accepted as it is.

Files in this skill:

- [schema.json](schema.json): the authoring JSON Schema, the contract the output must meet.
- [examples/work-order.json](examples/work-order.json): A platform without a type of its own (IBM Maximo), written in the canonical terms with free stereotypes. Two regions (status and hold, each one row with exactly one active state); transitions fired by operation calls and by time; permissions under each state; operations called on entry. A workflow with a decision on a named rule, a merge and a send node, started by the signal published when the order is created.
- [examples/incident.json](examples/incident.json): `profile: servicenow`: the stereotypes come from the ServiceNow profile and are checked against it. UI actions as operations with role permissions, a guard rule on Resolve, automatic closing after 7 days, and a signal that starts a flow and notifies a portal.
- [examples/mdg-change-request.json](examples/mdg-change-request.json): `profile: sap` with the MDG stereotypes: a material change request’s statuses (01 to 06, two of them final), its actions as operations, and the rule-based workflow whose BRF+ decision tables (named rules) choose the next step and status from the previous step and action, and the agents. Activation publishes a signal for data replication.

## How to ingest material

1. **Read all of the material first.** It may be prose, meeting notes, a procedure, an email, a list, a table or spreadsheet export (CSV), slides, or an existing diagram or another tool's export. Note what it says, not what is usual.
2. **Find the elements a process draws**, and how they relate (see *What to draw* below). In a table, each row is usually one element and its columns its properties; map columns to fields by meaning, not by position.
3. **Give every element an `id`**: short, unique in the document, lowercase with hyphens, made from its name (`approve-order`). Ids must match `^[A-Za-z_][A-Za-z0-9_.-]*$`. References between elements use these ids.
4. **Use the material's own words** for labels and names, kept short. Keep the order the material gives.
5. **Record where things came from**: where the schema has a `quote` field, set it to a short verbatim excerpt (at most 20 words) that supports the element.
6. **Do not invent.** Leave out anything the material does not state, and let defaults apply. If something essential is missing or ambiguous, make the smallest reasonable assumption and say so in your reply.
7. **Write the document** (see *Output*), then **check it** against `schema.json` and the rules below, and fix every error.

## What to draw: process rules

- For a platform without its own type (e.g. IBM Maximo, PTC Windchill). "profile" ("sap", "veeva", "servicenow") only when the material is about one of those; then stereotypes must be the profile's. "object": { "label" } is the object whose behaviour the chart shows.
- "regions": [{ "id", "label", "states": [{ "id", "label", "initial", "final", "entry" }] }]. A region is one independent dimension of the status (most objects have one, e.g. "status"; a hold flag is a second). Exactly one state per region is "initial"; end states are "final".
- "operations": [{ "id", "label", "callers": ["user" | "job"] }]: what can be invoked on the object.
- "transitions": [{ "from", "to", "trigger", "guard", "label" }] move between two states of the same region. "trigger" is exactly one of { "call": "<operation>" }, { "signal": "<signal>" }, { "after": "30d" }, { "at": "Year end" } or { "when": "<rule>" }; "guard" names a rule that must hold.
- "permissions": [{ "state", "operation", "role", "outcome": "allowed" | "forbidden" }]: what each state allows.
- "rules": [{ "id", "text" }] are named decisions; "signals": [{ "id", "label", "on": "<state>", "to": [{ "workflow" | "operation" | "handler" | "system", "channel" }] }] are facts published when a state is entered.
- "workflows": [{ "id", "label", "nodes": [{ "id", "kind", "label", "role", "calls", "signal" }], "flows": [{ "from", "to", "guard" }] }]. Node kinds: "initial", "final", "task", "decision" and "merge", "fork" and "join", "send" (publishes "signal"). A task's "calls" are the operations it invokes.

## Output

- One JSON object: `"version": "1"`, `"type": "process"`, an optional `"title"`, and the type's fields. Required at the top: `version`, `type`, `regions`.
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

> A work order waits on approval, then is approved; users can cancel it before approval. The approval workflow has a manager approve it, which approves the work order.

Output:

```json
{
  "version": "1",
  "type": "process",
  "title": "Work order",
  "object": {
    "label": "Work order"
  },
  "regions": [
    {
      "id": "status",
      "states": [
        {
          "id": "WAPPR",
          "label": "Waiting on approval",
          "initial": true
        },
        {
          "id": "APPR",
          "label": "Approved"
        },
        {
          "id": "CAN",
          "label": "Cancelled",
          "final": true,
          "quote": "users can cancel it before approval"
        }
      ]
    }
  ],
  "operations": [
    {
      "id": "approve",
      "label": "Approve"
    },
    {
      "id": "cancel",
      "label": "Cancel",
      "callers": [
        "user"
      ]
    }
  ],
  "transitions": [
    {
      "from": "WAPPR",
      "to": "APPR",
      "trigger": {
        "call": "approve"
      }
    },
    {
      "from": "WAPPR",
      "to": "CAN",
      "trigger": {
        "call": "cancel"
      }
    }
  ],
  "signals": [
    {
      "id": "created",
      "label": "Work order created",
      "on": "WAPPR",
      "to": [
        {
          "workflow": "approval"
        }
      ]
    }
  ],
  "workflows": [
    {
      "id": "approval",
      "label": "Approval",
      "nodes": [
        {
          "id": "start",
          "kind": "initial"
        },
        {
          "id": "manager",
          "kind": "task",
          "label": "Approve",
          "role": "Manager",
          "calls": [
            "approve"
          ],
          "quote": "has a manager approve it"
        },
        {
          "id": "end",
          "kind": "final"
        }
      ],
      "flows": [
        {
          "from": "start",
          "to": "manager"
        },
        {
          "from": "manager",
          "to": "end"
        }
      ]
    }
  ]
}
```

## Fields

Every field of the type, besides `version`, `type`, `title` and `theme`. `style` fields (colours, lines, text, sizes) and their full rules are in [schema.json](schema.json).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `profile` | string |  | A registered platform profile (`sap`, `veeva`, `servicenow`) whose stereotypes and permission outcomes the chart uses. Without one, stereotypes are free text. |
| `object` | object |  | The object whose behaviour the chart shows. |
| `object.label` | string | yes | The object, e.g. "Work order"; the title when there is none. |
| `object.stereotype` | string |  | Stereotype, e.g. "Work Order"; free text unless `profile` names a profile, which must define it. |
| `object.values` | object |  | Tagged values of the stereotype, e.g. `{ "table": "wo" }`. |
| `info` | object |  | Title block, e.g. `{ "Platform": "Maximo" }`. |
| `annotationTarget` | `none` \| `id` \| `label` |  | Name what each annotation is attached to, in bold above its note: by `id` or by `label`; `none` (default) leaves it out. |
| `annotationGroups` | list of `type` \| `owner` \| `tag` |  | Group the notes under headings, level after level: by `type` (kind of shape, e.g. Task, Gate), `owner` or `tag`. E.g. `["type", "owner"]`: by type, then by owner within each. A note with several tags is listed under each. |
| `legend` | boolean |  | Draw a legend of the shapes and lines used. |
| `styles` | styles by key |  | Default style per section (`states`, `tasks`); each item’s own `style` overrides it field by field. |
| `edgeStyle` | style |  | Default style for every arrow. |
| `regions` | list of objects | yes | Regions: independent dimensions of the object’s status, one row each; exactly one state of each is active. |
| `regions[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `regions[].label` | string |  | Row label; defaults to the id. |
| `regions[].states` | list of objects | yes |  |
| `regions[].states[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `regions[].states[].label` | string |  | Defaults to the id. |
| `regions[].states[].stereotype` | string |  | Stereotype, e.g. "Work Order"; free text unless `profile` names a profile, which must define it. |
| `regions[].states[].values` | object |  | Tagged values of the stereotype, e.g. `{ "table": "wo" }`. |
| `regions[].states[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `regions[].states[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `regions[].states[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `regions[].states[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `regions[].states[].initial` | boolean |  | The region starts here. |
| `regions[].states[].final` | boolean |  | Entering it ends the region. |
| `regions[].states[].entry` | list of string |  | Operations called on entry. |
| `operations` | list of objects |  | Operations: what can be invoked on the object; transitions wait for them and workflow tasks call them. |
| `operations[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `operations[].label` | string |  | Defaults to the id. |
| `operations[].stereotype` | string |  | Stereotype, e.g. "Work Order"; free text unless `profile` names a profile, which must define it. |
| `operations[].values` | object |  | Tagged values of the stereotype, e.g. `{ "table": "wo" }`. |
| `operations[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `operations[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `operations[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `operations[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `operations[].callers` | list of `user` \| `job` |  | Who calls it directly, outside workflows. |
| `transitions` | list of objects |  | Moves between two states of one region. |
| `transitions[].id` | string |  | Optional; generated when absent. |
| `transitions[].from` | string | yes | State id. |
| `transitions[].to` | string | yes | State id, in the same region. |
| `transitions[].trigger` | object |  | Exactly one of `call`, `signal`, `after`, `at` or `when`. Without a trigger, the transition is reported. |
| `transitions[].trigger.call` | string |  | Operation it waits for. |
| `transitions[].trigger.signal` | string |  | Signal it waits for. |
| `transitions[].trigger.after` | string |  | Time after entering the state, e.g. "30d". |
| `transitions[].trigger.at` | string |  | A point in time, e.g. "Year end". |
| `transitions[].trigger.when` | string |  | Rule whose becoming true fires it. |
| `transitions[].guard` | string |  | Rule that must hold. |
| `transitions[].label` | string |  | Arrow label; defaults to the trigger. |
| `transitions[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `transitions[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `permissions` | list of objects |  | What each state allows: state × operation [× role] → outcome. Forbidden wins over allowed across the active states. |
| `permissions[].state` | string | yes | State id. |
| `permissions[].operation` | string | yes | Operation id. |
| `permissions[].role` | string |  | Role it applies to; any when absent. |
| `permissions[].outcome` | string | yes | `allowed`, `forbidden`, or an outcome the profile adds (e.g. `warning` for `sap`). |
| `rules` | list of objects |  | Named rules (decisions), e.g. "Amount > 50,000 EUR". Gates, steps and conditions refer to them by id in `rules`. |
| `rules[].id` | string | yes | Rule id. |
| `rules[].text` | string | yes | What the rule says. |
| `rules[].via` | `workflow condition` \| `classification` \| `BAdI` \| `BRF+` \| `script` \| `entry criteria` \| `other` |  | How it is evaluated. |
| `signals` | list of objects |  | Signals: facts published when a state is entered, delivered to subscribers. Drawn in a Signals row, with subscribers that are not workflows in a Subscribers row. |
| `signals[].id` | string | yes | Signal id. |
| `signals[].label` | string |  | Named in the past tense, e.g. "Order released"; defaults to the id. |
| `signals[].on` | string |  | State whose entry publishes it; or leave it out when only workflows send it. |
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
| `workflows` | list of objects |  | Workflows (activities): one row each. |
| `workflows[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `workflows[].label` | string | yes | Workflow name. |
| `workflows[].stereotype` | string |  | Stereotype, e.g. "Work Order"; free text unless `profile` names a profile, which must define it. |
| `workflows[].values` | object |  | Tagged values of the stereotype, e.g. `{ "table": "wo" }`. |
| `workflows[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `workflows[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `workflows[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `workflows[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `workflows[].nodes` | list of objects | yes |  |
| `workflows[].nodes[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `workflows[].nodes[].label` | string |  | Defaults to the id. |
| `workflows[].nodes[].stereotype` | string |  | Stereotype, e.g. "Work Order"; free text unless `profile` names a profile, which must define it. |
| `workflows[].nodes[].values` | object |  | Tagged values of the stereotype, e.g. `{ "table": "wo" }`. |
| `workflows[].nodes[].annotation` | string |  | Annotation: a numbered marker on the shape, with the text in the notes beside the chart. |
| `workflows[].nodes[].tags` | list of string |  | Tags, e.g. for grouping annotations with `annotationGroups: ["tag"]`. |
| `workflows[].nodes[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `workflows[].nodes[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `workflows[].nodes[].kind` | `initial` \| `final` \| `task` \| `decision` \| `merge` \| `fork` \| `join` \| `send` | yes | `initial`, `final`, `task`, `decision` and `merge` (exclusive), `fork` and `join` (parallel), or `send` (publishes a signal). |
| `workflows[].nodes[].role` | string |  | Who performs it; shown under the label. |
| `workflows[].nodes[].calls` | list of string |  | Operations it calls. |
| `workflows[].nodes[].signal` | string |  | For `send`: the signal it publishes. |
| `workflows[].flows` | list of objects | yes |  |
| `workflows[].flows[].from` | string | yes | Node id. |
| `workflows[].flows[].to` | string | yes | Node id. |
| `workflows[].flows[].guard` | string |  | Outcome or rule id it is taken on; the arrow label. |
