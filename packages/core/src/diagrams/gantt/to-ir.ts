import type { GraphIR, IREdge, IRNode } from '../../ir/types.ts';
import { over } from '../section-styles.ts';
import { COLUMNS, type Column, type Gantt } from './model.ts';
import { scheduleOf, type Placed, type Schedule } from './schedule.ts';
import { itemStyle, legendOf, SHAPE, kindOf } from './style.ts';

const HEADER: Record<Column, { label: string; align: 'left' | 'center' | 'right' }> = {
  wbs: { label: 'WBS', align: 'left' },
  name: { label: 'Task', align: 'left' },
  owner: { label: 'Owner', align: 'left' },
  start: { label: 'Start', align: 'center' },
  end: { label: 'End', align: 'center' },
  duration: { label: 'Days', align: 'right' },
};
/** Days around the work worth shading, so a padded axis is shaded to its edges. */
const SHADE_MARGIN = 100;

/** Green: the status date, at the start of its day (URS-TYP-030). */
const TODAY = '#16a34a';

/** Lines down the chart: the deadline at the end of its day (red), today at the start of its day (green). */
const markers = (s: Schedule) => [
  ...(s.deadline !== undefined ? [{ day: s.deadline + 1, label: 'Deadline' }] : []),
  ...(s.today !== undefined ? [{ day: s.today, label: 'Today', style: { stroke: TODAY } }] : []),
];

/**
 * Rows in the chart's order (URS-TYP-032): as written, or each item's siblings sorted by start or end date
 * (the other date, then the written order, breaking ties), depth first so summaries keep their items; only at
 * the given WBS levels, when given.
 */
function ordered(rows: readonly Placed[], sort: Gantt['sort'], levels?: readonly number[]): Placed[] {
  if (!sort || sort === 'source') return [...rows];
  // Siblings at depth d are WBS level d + 1.
  const sorted = (depth: number) => !levels || levels.includes(depth + 1);
  const key = (r: Placed): [number, number] => (sort === 'start' ? [r.from, r.to] : [r.to, r.from]);
  const kids = new Map<string | undefined, Placed[]>();
  for (const r of rows) kids.set(r.parent?.path, [...(kids.get(r.parent?.path) ?? []), r]);
  const walk = (parent: string | undefined, depth: number): Placed[] => {
    const list = [...(kids.get(parent) ?? [])];
    if (sorted(depth)) list.sort((a, b) => key(a)[0] - key(b)[0] || key(a)[1] - key(b)[1]);
    return list.flatMap((r) => [r, ...walk(r.path, depth + 1)]);
  };
  return walk(undefined, 0);
}

/** One row per item in the chart's order, a link per dependency, on the timeline engine (URS-TYP-015, URS-LY-015). */
export function toIR(m: Gantt): GraphIR {
  const s = scheduleOf(m);
  const nodes: IRNode[] = ordered(s.rows, m.sort, m.sortLevels).map((r) => ({
    id: r.item.id,
    shape: SHAPE[kindOf(r)],
    label: r.item.name,
    span: [r.from, r.to],
    depth: r.depth,
    ...(r.summary && { strong: true }),
    cells: { wbs: r.wbs, name: r.item.name, owner: r.item.owner ?? '', start: r.first, end: r.last, duration: `${r.days}` },
    ...over(undefined, itemStyle(m, r)),
    ...(r.item.quote !== undefined && { quote: r.item.quote }),
    src: r.path,
  }));
  // A link leaves the predecessor's start (S…) or finish (F…) and enters the successor's start (…S) or finish (…F).
  const edges: IREdge[] = s.rows.flatMap((r) =>
    r.links.map(({ link, from, path }) => ({
      id: `link:${path}`,
      from: from.item.id,
      to: r.item.id,
      ports: { from: link.type[0] === 'S' ? ('W' as const) : ('E' as const), to: link.type[1] === 'S' ? ('W' as const) : ('E' as const) },
      ...over(m.styles?.links, undefined),
      src: path,
    })),
  );
  const lo = Math.min(s.start, ...s.rows.map((r) => r.from)) - SHADE_MARGIN;
  const hi = Math.max(s.finish, ...s.rows.map((r) => r.to)) + SHADE_MARGIN;
  const legend = legendOf(m, s.rows);
  return {
    ...(m.title !== undefined && { title: m.title }),
    ...(m.theme && { theme: m.theme }),
    direction: 'LR',
    nodes,
    edges,
    containers: [],
    timeline: {
      columns: (m.columns ?? COLUMNS).map((id) => ({ id, ...HEADER[id] })),
      shade: s.offDays(lo, hi),
      ...(markers(s).length && { markers: markers(s) }),
      ...(m.timescale && m.timescale !== 'auto' && { unit: m.timescale }),
    },
    ...(legend.length && { legend }),
  };
}
