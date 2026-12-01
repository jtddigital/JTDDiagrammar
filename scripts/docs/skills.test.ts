import { compile, createRegistry, hasErrors, type JsonSchema } from '@jtd/core';
import { describe, expect, it } from 'vitest';
import { skills } from './skills.ts';

const reg = createRegistry();
const files = skills(reg);

/** Every property name anywhere in a schema. */
const names = (s: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(s)) s.forEach((x) => names(x, out));
  else if (s && typeof s === 'object')
    for (const [k, v] of Object.entries(s)) {
      if (k === 'properties') Object.keys(v as object).forEach((n) => out.add(n));
      names(v, out);
    }
  return out;
};

describe('agent skills, one per diagram type (URS-DOC-007)', () => {
  it.each(reg.types().map((t) => [t.id, t] as const))('%s: SKILL.md with valid front matter, its schema and its examples', (id, t) => {
    const md = files.get(`skills/jtd-${id}/SKILL.md`)!;
    const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(md);
    expect(front?.[1]).toBe(`jtd-${id}`);
    // Agent Skills limits: a lowercase, hyphenated name of at most 64 characters; a description of at most 1024.
    expect(front![1]).toMatch(/^[a-z0-9-]{1,64}$/);
    expect(front![2]!.length).toBeLessThanOrEqual(1024);
    expect(JSON.parse(files.get(`skills/jtd-${id}/schema.json`)!) as JsonSchema).toEqual(t.schema);
    for (const ex of t.examples) {
      expect(JSON.parse(files.get(`skills/jtd-${id}/examples/${ex.name}.json`)!)).toEqual(ex.source);
      expect(md).toContain(`(examples/${ex.name}.json)`);
    }
    expect(md).toContain('## How to ingest material');
    expect(md).toContain(t.ai.authoring!);
  });

  it.each(reg.types().map((t) => [t.id, t] as const))('%s: authoring rules name only fields the schema has, and the worked examples are valid', (_id, t) => {
    expect(t.ai.authoring, 'every built-in type has authoring rules').toBeTruthy();
    const known = names(t.schema);
    // Field names, not map keys written as examples ("Role": "Edit").
    for (const [, key] of t.ai.authoring!.matchAll(/"([a-z][A-Za-z]*)":/g)) expect(known, `"${key}"`).toContain(key);
    for (const [i, ex] of t.ai.examples.entries()) {
      const d = compile(t.ai.fromGenerated(ex.output), reg).diagnostics;
      expect(hasErrors(d), `example ${i + 1}: ${JSON.stringify(d)}`).toBe(false);
    }
  });

  it('lists every skill in the index', () => {
    const index = files.get('skills/README.md')!;
    for (const t of reg.types()) expect(index).toContain(`(jtd-${t.id}/SKILL.md)`);
  });
});
