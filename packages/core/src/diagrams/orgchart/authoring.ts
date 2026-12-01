/** Writing org chart source directly, e.g. by an agent skill (URS-DOC-007). Field names are the authoring schema's. */
export const authoring = `- "people": one entry per person or role the material names. "name" is the person (or the role, if no name is given), "title" their role.
- "manager" is the id of the person they report to; only the people at the top have none. Do not invent people or reporting lines.
- "department": the department's name, spelt exactly the same for everyone in it; everyone with that name is boxed together under it. A department needs no head. Leave it out where the material gives none. "departments": [{ "name", "parent" }] only when the material says one department sits inside another.
- "tags" (e.g. "contractor", "vacant") mark people for styling; style them in the chart's "tags".
- "direction": "TB" (the default) for most charts; "stack": true, or "compact", for wide teams.`;
