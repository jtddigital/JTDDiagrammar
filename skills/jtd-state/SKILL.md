---
name: jtd-state
description: Turn documents, notes, lists or tables into a JTDDiagrammar state diagram (JSON source, "type": "state") that the JTDDiagrammar app or API draws as SVG. States and the transitions between them, with composite (nested) states. For lifecycles and modes. Use when asked to create, draft, extract or update a state diagram for JTDDiagrammar.
---

# State diagram (JTDDiagrammar)

States and the transitions between them, with composite (nested) states. For lifecycles and modes. This skill turns source material into a JTDDiagrammar source document of type `state`: plain JSON that the app and the API validate and draw. The rules, schema and examples here are generated from the app's own definitions (`pnpm docs:build`), so a document that follows them is accepted as it is.

Files in this skill:

- [schema.json](schema.json): the authoring JSON Schema, the contract the output must meet.
- [examples/basic.json](examples/basic.json): States, pseudostates and transitions (each state lists its outgoing ones in `to`), labelled `event [guard] / action`.
- [examples/composite.json](examples/composite.json): Nested states, a transition out of an inner state, and a self-transition.

## How to ingest material

1. **Read all of the material first.** It may be prose, meeting notes, a procedure, an email, a list, a table or spreadsheet export (CSV), slides, or an existing diagram or another tool's export. Note what it says, not what is usual.
2. **Find the elements a state diagram draws**, and how they relate (see *What to draw* below). In a table, each row is usually one element and its columns its properties; map columns to fields by meaning, not by position.
3. **Give every element an `id`**: short, unique in the document, lowercase with hyphens, made from its name (`approve-order`). Ids must match `^[A-Za-z_][A-Za-z0-9_.-]*$`. References between elements use these ids.
4. **Use the material's own words** for labels and names, kept short. Keep the order the material gives.
5. **Record where things came from**: where the schema has a `quote` field, set it to a short verbatim excerpt (at most 20 words) that supports the element.
6. **Do not invent.** Leave out anything the material does not state, and let defaults apply. If something essential is missing or ambiguous, make the smallest reasonable assumption and say so in your reply.
7. **Write the document** (see *Output*), then **check it** against `schema.json` and the rules below, and fix every error.

## What to draw: state diagram rules

- "states" are the conditions the subject can be in, labelled as conditions ("Waiting for payment"), not actions. "kind" is "state" (the default) or a pseudostate: "initial" (one per region, exactly one outgoing transition), "final" for ends, "choice" to branch on guards. Pseudostates have no "label".
- A composite state holds its sub-states in its own "states" (to any depth) and may have its own initial pseudostate.
- Transitions are written on the state they leave: "to": [{ "state": "<target id>", "event": "...", "guard": "...", "action": "..." }]. "event" is what triggers it, "guard" a condition without brackets, "action" what happens, without a slash. Leave out parts the material does not give. Targets may be any state, nested or not.
- "direction": "LR" unless the material is one long linear sequence ("TB").

## Output

- One JSON object: `"version": "1"`, `"type": "state"`, an optional `"title"`, and the type's fields. Required at the top: `version`, `type`, `states`.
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

> An order is created as pending. Paying it makes it paid; if payment fails three times it is cancelled. A paid order is shipped, then delivered, which ends the process.

Output:

```json
{
  "version": "1",
  "type": "state",
  "title": "Order lifecycle",
  "direction": "LR",
  "states": [
    {
      "id": "start",
      "kind": "initial",
      "to": [
        {
          "state": "pending"
        }
      ]
    },
    {
      "id": "pending",
      "label": "Pending",
      "to": [
        {
          "state": "paid",
          "event": "pay"
        },
        {
          "state": "cancelled",
          "event": "payment failed",
          "guard": "attempts = 3"
        }
      ]
    },
    {
      "id": "paid",
      "label": "Paid",
      "to": [
        {
          "state": "shipped",
          "event": "ship"
        }
      ]
    },
    {
      "id": "cancelled",
      "label": "Cancelled"
    },
    {
      "id": "shipped",
      "label": "Shipped",
      "to": [
        {
          "state": "end",
          "event": "deliver"
        }
      ]
    },
    {
      "id": "end",
      "kind": "final"
    }
  ]
}
```

## Fields

Every field of the type, besides `version`, `type`, `title` and `theme`. `style` fields (colours, lines, text, sizes) and their full rules are in [schema.json](schema.json).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `direction` | `LR` \| `TB` |  | Flow direction: left to right (default) or top to bottom. |
| `styles` | styles by key |  | Default style per section (`states`); each item’s own `style` overrides it field by field. |
| `states` | list of objects | yes | Top-level states. |
| `states[].id` | string | yes | Unique id: a letter or `_`, then letters, digits, `_`, `.` or `-`. |
| `states[].kind` | `state` \| `initial` \| `final` \| `choice` |  | `state` (default) or a pseudostate; pseudostates draw no label and cannot contain states. |
| `states[].label` | string |  | Defaults to the id for ordinary states. |
| `states[].states` | list of objects |  | Nested states make this a composite state. Same fields as `states[]`. |
| `states[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `states[].style` | style |  | Colours, lines, text and node sizing (see Styling). |
| `states[].to` | list of objects |  | Outgoing transitions; targets may be any state, composite or nested. |
| `states[].to[].state` | string | yes | Target state id. |
| `states[].to[].event` | string |  | Trigger. |
| `states[].to[].guard` | string |  | Condition, shown in brackets. |
| `states[].to[].action` | string |  | Effect, shown after a slash. |
| `states[].to[].labels` | list of objects |  | Labels on the connection, after `label`. Each sits `at` percent of the way along it, or wherever fits best when `at` is absent. |
| `states[].to[].labels[].text` | string | yes | Label text; `\n` breaks lines. |
| `states[].to[].labels[].at` | number |  | Position along the connection in percent of its length: 0 at the start, 50 in the middle, 100 at the end. |
| `states[].to[].id` | string |  | Optional; generated when absent. |
| `states[].to[].quote` | string |  | Supporting excerpt from the source material; shown as a tooltip. |
| `states[].to[].style` | style |  | Overrides `transitionStyle` field by field. |
| `transitionStyle` | style |  | Default style for every transition; each one’s own `style` overrides it field by field. |
