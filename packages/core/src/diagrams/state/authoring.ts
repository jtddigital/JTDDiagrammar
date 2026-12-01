/** Writing state diagram source directly, e.g. by an agent skill (URS-DOC-007). Field names are the authoring schema's. */
export const authoring = `- "states" are the conditions the subject can be in, labelled as conditions ("Waiting for payment"), not actions. "kind" is "state" (the default) or a pseudostate: "initial" (one per region, exactly one outgoing transition), "final" for ends, "choice" to branch on guards. Pseudostates have no "label".
- A composite state holds its sub-states in its own "states" (to any depth) and may have its own initial pseudostate.
- Transitions are written on the state they leave: "to": [{ "state": "<target id>", "event": "...", "guard": "...", "action": "..." }]. "event" is what triggers it, "guard" a condition without brackets, "action" what happens, without a slash. Leave out parts the material does not give. Targets may be any state, nested or not.
- "direction": "LR" unless the material is one long linear sequence ("TB").`;
