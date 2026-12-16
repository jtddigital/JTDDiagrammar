import { num as n } from '../num.ts';
import type { Point } from '../geometry.ts';
import { MARKS } from './marks.ts';
import { boxPort, boxSize, circlePort, midPort, PAD_X, PAD_Y, type Shape, type Side } from './shape.ts';

const rect = (w: number, h: number) => `M0 0H${n(w)}V${n(h)}H0Z`;

const process: Shape = { id: 'process', size: boxSize(), outline: rect, port: boxPort() };

const terminator: Shape = {
  id: 'terminator',
  size: (tw, th) => {
    const { h } = boxSize()(tw, th);
    return { w: Math.max(h * 2, tw + h), h };
  },
  inner: (w, h) => ({ w: w - h, h: h - 2 * PAD_Y }),
  outline: (w, h) => {
    const r = h / 2;
    return `M${n(r)} 0H${n(w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w - r)} ${n(h)}H${n(r)}A${n(r)} ${n(r)} 0 0 1 ${n(r)} 0Z`;
  },
  // Rounded ends: spread along the arc.
  port: (side, w, h, t) =>
    side === 'N' || side === 'S' ? boxPort()(side, w, h, t) : circlePort(side === 'W' ? h / 2 : w - h / 2, h / 2, h / 2, side, t),
};

const decision: Shape = {
  id: 'decision',
  tips: true,
  // The text box (tw × th) fits inside the diamond when tw/w + th/h ≤ 1.
  size: (tw, th) => {
    const h = Math.max(56, 2 * (th + PAD_Y));
    return { w: Math.max(112, (tw + PAD_X) / (1 - (th + PAD_Y) / h)), h };
  },
  // The largest rectangle inside a diamond is half its width by half its height.
  inner: (w, h) => ({ w: w / 2 - PAD_X / 2, h: h / 2 - PAD_Y / 2 }),
  outline: (w, h) => `M${n(w / 2)} 0L${n(w)} ${n(h / 2)}L${n(w / 2)} ${n(h)}L0 ${n(h / 2)}Z`,
  // Branches use separate vertices: t < 0 → the lower-coordinate side vertex, t > 0 → the higher one.
  port: (side, w, h, t) => {
    if (Math.abs(t) < 0.5) return midPort(side, w, h);
    const horizontal = side === 'N' || side === 'S';
    return midPort(horizontal ? (t < 0 ? 'W' : 'E') : t < 0 ? 'N' : 'S', w, h);
  },
};

const wave = (h: number) => Math.max(4, h * 0.08);
const document: Shape = {
  id: 'document',
  size: (tw, th) => {
    const s = boxSize()(tw, th);
    return { w: s.w, h: s.h + wave(s.h) };
  },
  // Bottom edge is a symmetric S-curve whose midpoint is (w/2, h - a).
  outline: (w, h) => {
    const a = wave(h);
    return `M0 0H${n(w)}V${n(h - a)}C${n(w / 2)} ${n(h - 3 * a)} ${n(w / 2)} ${n(h + a)} 0 ${n(h - a)}Z`;
  },
  labelDy: (_w, h) => -wave(h) / 2,
  inner: (w, h) => ({ w: w - 2 * PAD_X, h: h - wave(h) - 2 * PAD_Y }),
  port: boxPort((side, _w, h) => (side === 'S' ? wave(h) : 0)),
};

const skew = (h: number) => h * 0.25;
const data: Shape = {
  id: 'data',
  size: (tw, th) => {
    const { h } = boxSize()(tw, th);
    return { w: Math.max(96, tw + 2 * PAD_X + 2 * skew(h)), h };
  },
  inner: (w, h) => ({ w: w - 2 * skew(h) - 2 * PAD_X, h: h - 2 * PAD_Y }),
  outline: (w, h) => `M${n(skew(h))} 0H${n(w)}L${n(w - skew(h))} ${n(h)}H0Z`,
  port: (side, w, h, t) =>
    side === 'N' || side === 'S'
      ? { x: w / 2 + t * (w - 2 * skew(h)) * 0.3, y: side === 'N' ? 0 : h }
      : { x: side === 'W' ? skew(h) / 2 : w - skew(h) / 2, y: h / 2 },
};

const BAR = 10;
const subprocess: Shape = {
  id: 'subprocess',
  size: boxSize(2 * BAR),
  outline: rect,
  detail: (w, h) => `M${BAR} 0V${n(h)}M${n(w - BAR)} 0V${n(h)}`,
  inner: (w, h) => ({ w: w - 2 * BAR - 2 * PAD_X, h: h - 2 * PAD_Y }),
  port: boxPort(),
};

const connector: Shape = {
  id: 'connector',
  size: (tw, th) => {
    const d = Math.max(32, Math.hypot(tw, th) + PAD_Y);
    return { w: d, h: d };
  },
  inner: (w, h) => ({ w: Math.min(w, h) * 0.7 - PAD_Y, h: Math.min(w, h) * 0.7 - PAD_Y }),
  outline: (w) => {
    const r = n(w / 2);
    return `M0 ${r}A${r} ${r} 0 1 1 ${n(w)} ${r}A${r} ${r} 0 1 1 0 ${r}Z`;
  },
  port: (side, w, _h, t) => circlePort(w / 2, w / 2, w / 2, side, t),
};

const circle = (cx: number, cy: number, r: number) =>
  `M${n(cx - r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 1 ${n(cx + r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 1 ${n(cx - r)} ${n(cy)}Z`;
const fixed = (d: number) => () => ({ w: d, h: d });

/** State: rounded rectangle. */
const state: Shape = {
  id: 'state',
  size: (tw, th) => ({ w: Math.max(80, tw + 2 * PAD_X), h: Math.max(36, th + 2 * PAD_Y) }),
  outline: (w, h) => {
    const r = Math.min(10, h / 2);
    return `M${r} 0H${n(w - r)}A${r} ${r} 0 0 1 ${n(w)} ${r}V${n(h - r)}A${r} ${r} 0 0 1 ${n(w - r)} ${n(h)}H${r}A${r} ${r} 0 0 1 0 ${n(h - r)}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
  },
  port: boxPort(),
};

/** Initial pseudostate: filled dot. */
const round = (side: Parameters<Shape['port']>[0], w: number, _h: number, t: number) => circlePort(w / 2, w / 2, w / 2, side, t);
const initial: Shape = { id: 'initial', unlabelled: true, size: fixed(18), outline: (w) => circle(w / 2, w / 2, w / 2), solid: (w) => circle(w / 2, w / 2, w / 2), port: round };

/** Final state: ring around a dot. */
const final: Shape = { id: 'final', unlabelled: true, size: fixed(22), outline: (w) => circle(w / 2, w / 2, w / 2), solid: (w) => circle(w / 2, w / 2, w / 2 - 4), port: round };

const ccw = (cx: number, cy: number, r: number) =>
  `M${n(cx - r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 0 ${n(cx + r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 0 ${n(cx - r)} ${n(cy)}Z`;
/** A solid ring, its hole open to the fill colour, for the workflow start and end symbols. */
const RING = 2.5;
const ring = (c: number) => circle(c, c, c) + ccw(c, c, c - RING);
/** A closed polygon. */
const poly = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;

/** Workflow start: a play button, a triangle pointing along the flow inside a ring (URS-TYP-009). */
const start: Shape = {
  id: 'start',
  unlabelled: true,
  size: fixed(22),
  outline: (w) => circle(w / 2, w / 2, w / 2),
  // Nudged right of centre, so the triangle looks centred.
  solid: (w) => {
    const c = w / 2;
    return ring(c) + poly([[c - 3, c - 5], [c + 5.5, c], [c - 3, c + 5]]);
  },
  port: round,
};

/** Workflow end: an X inside a ring the size of the start (URS-TYP-009). */
const end: Shape = {
  id: 'end',
  unlabelled: true,
  size: fixed(22),
  outline: (w) => circle(w / 2, w / 2, w / 2),
  // Two bars across the ring's hole, each wound the same way so they fill where they cross.
  solid: (w) => {
    const [c, a, t] = [w / 2, 5, 1.3];
    const bar = (dx: number, dy: number): [number, number][] => [
      [c - a * dx - t * dy, c - a * dy + t * dx],
      [c + a * dx - t * dy, c + a * dy + t * dx],
      [c + a * dx + t * dy, c + a * dy - t * dx],
      [c - a * dx + t * dy, c - a * dy - t * dx],
    ];
    const k = Math.SQRT1_2;
    return ring(c) + poly(bar(k, k)) + poly(bar(k, -k));
  },
  port: round,
};

/** Choice pseudostate: small diamond. */
const choice: Shape = { ...decision, id: 'choice', unlabelled: true, size: fixed(26) };

const FOLD = 10;
/** Note: rectangle with a folded corner (URS-DM-012). */
const note: Shape = {
  id: 'note',
  paint: 'noteFill',
  size: boxSize(FOLD),
  inner: (w, h) => ({ w: w - FOLD - 2 * PAD_X, h: h - 2 * PAD_Y }),
  outline: (w, h) => `M0 0H${n(w - FOLD)}L${n(w)} ${FOLD}V${n(h)}H0Z`,
  detail: (w) => `M${n(w - FOLD)} 0V${FOLD}H${n(w)}`,
  port: boxPort(),
};

const NOTCH = (h: number) => h / 3;
/** Chevron: a step that moves something on, e.g. a lifecycle state change (URS-TYP-008). */
const chevron: Shape = {
  id: 'chevron',
  size: (tw, th) => {
    const { h } = boxSize()(tw, th);
    return { w: Math.max(112, tw + 2 * PAD_X + 2 * NOTCH(h)), h };
  },
  inner: (w, h) => ({ w: w - 2 * NOTCH(h) - 2 * PAD_X, h: h - 2 * PAD_Y }),
  outline: (w, h) => `M0 0H${n(w - NOTCH(h))}L${n(w)} ${n(h / 2)}L${n(w - NOTCH(h))} ${n(h)}H0L${n(NOTCH(h))} ${n(h / 2)}Z`,
  port: (side, w, h, t) => (side === 'E' ? { x: w, y: h / 2 } : side === 'W' ? { x: NOTCH(h), y: h / 2 } : boxPort()(side, w, h, t)),
};

const POINT = (h: number) => h / 4;
/** Hexagon: an automated or system action, e.g. setting field values (URS-DM-022). */
const hexagon: Shape = {
  id: 'hexagon',
  size: (tw, th) => {
    const { h } = boxSize()(tw, th);
    return { w: Math.max(112, tw + 2 * PAD_X + 2 * POINT(h)), h };
  },
  inner: (w, h) => ({ w: w - 2 * POINT(h) - 2 * PAD_X, h: h - 2 * PAD_Y }),
  outline: (w, h) => `M${n(POINT(h))} 0H${n(w - POINT(h))}L${n(w)} ${n(h / 2)}L${n(w - POINT(h))} ${n(h)}H${n(POINT(h))}L0 ${n(h / 2)}Z`,
  // Side ports sit on the points; top and bottom ones spread along the flat edges.
  port: (side, w, h, t) =>
    side === 'E' ? { x: w, y: h / 2 } : side === 'W' ? { x: 0, y: h / 2 } : { x: w / 2 + t * (w - 2 * POINT(h)) * 0.3, y: side === 'N' ? 0 : h },
};

/** Bar: a parallel split or join (URS-DM-028). Thin and tall across the flow; edges spread along its long sides. */
const bar: Shape = { id: 'bar', unlabelled: true, across: true, size: () => ({ w: 8, h: 56 }), outline: rect, solid: rect, port: boxPort() };

/** Timeline shapes (URS-LY-015): bars take their width from the dates; moments are fixed. Edges meet the ends. */
const ends =
  (y: (h: number) => number) =>
  (side: Side, w: number, h: number): Point =>
    side === 'E' ? { x: w, y: y(h) } : side === 'W' ? { x: 0, y: y(h) } : { x: w / 2, y: side === 'N' ? 0 : h };
const mid = ends((h) => h / 2);
const roundBar = (w: number, h: number) => {
  const r = Math.min(3, w / 2);
  return `M${n(r)} 0H${n(w - r)}Q${n(w)} 0 ${n(w)} ${n(r)}V${n(h - r)}Q${n(w)} ${n(h)} ${n(w - r)} ${n(h)}H${n(r)}Q0 ${n(h)} 0 ${n(h - r)}V${n(r)}Q0 0 ${n(r)} 0Z`;
};
/** Task: a rounded bar. */
const task: Shape = { id: 'task', unlabelled: true, paint: 'barFill', size: () => ({ w: 34, h: 14 }), outline: roundBar, port: mid };
/** Summary: a thin solid bracket along the bottom of its row, over its items, with pointed caps. */
const SUMMARY_BAR = 1.75;
const summaryOutline = (w: number, h: number) => {
  const cap = Math.min(3, w / 2);
  return `M0 0H${n(w)}V${n(h)}L${n(w - cap)} ${n(SUMMARY_BAR)}H${n(cap)}L0 ${n(h)}Z`;
};
const summary: Shape = { id: 'summary', unlabelled: true, rowBottom: true, size: () => ({ w: 34, h: 3.5 }), outline: summaryOutline, solid: summaryOutline, port: mid };
/** Milestone: a solid diamond. */
const diamond = (w: number, h: number) => `M${n(w / 2)} 0L${n(w)} ${n(h / 2)}L${n(w / 2)} ${n(h)}L0 ${n(h / 2)}Z`;
const milestone: Shape = { id: 'milestone', unlabelled: true, size: () => ({ w: 16, h: 16 }), outline: diamond, solid: diamond, port: mid };
/** Deliverable: a page with a folded corner. */
const PAGE_FOLD = 5;
const deliverable: Shape = {
  id: 'deliverable',
  unlabelled: true,
  paint: 'barFill',
  size: () => ({ w: 14, h: 18 }),
  outline: (w, h) => `M0 0H${n(w - PAGE_FOLD)}L${n(w)} ${n(PAGE_FOLD)}V${n(h)}H0Z`,
  detail: (w) => `M${n(w - PAGE_FOLD)} 0V${n(PAGE_FOLD)}H${n(w)}`,
  port: mid,
};
/** Gate: a hexagon, an approval that holds back what follows. */
const gate: Shape = {
  id: 'gate',
  unlabelled: true,
  size: () => ({ w: 20, h: 16 }),
  outline: (w, h) => `M${n(h / 4)} 0H${n(w - h / 4)}L${n(w)} ${n(h / 2)}L${n(w - h / 4)} ${n(h)}H${n(h / 4)}L0 ${n(h / 2)}Z`,
  solid: (w, h) => `M${n(w / 2 - 2)} ${n(h / 4)}H${n(w / 2 + 2)}V${n((3 * h) / 4)}H${n(w / 2 - 2)}Z`,
  port: mid,
};
/** Buffer: a hatched bar, time held in reserve. */
const HATCH = 6;
const buffer: Shape = {
  id: 'buffer',
  unlabelled: true,
  size: () => ({ w: 34, h: 14 }),
  outline: rect,
  detail: (w, h) => {
    const d: string[] = [];
    for (let k = -h; k < w; k += HATCH) {
      const [x0, x1] = [Math.max(k, 0), Math.min(k + h, w)];
      if (x0 < x1) d.push(`M${n(x0)} ${n(h - (x0 - k))}L${n(x1)} ${n(h - (x1 - k))}`);
    }
    return d.join('');
  },
  port: mid,
};

/**
 * Record: a record with another behind it and a plus, for a child (related) record made in a state (URS-TYP-018).
 * The front sheet holds the label; the back one shows above and to the right.
 */
const SHEET = 6;
const record: Shape = {
  id: 'record',
  size: (tw, th) => {
    const { w, h } = boxSize()(tw, th);
    return { w: w + SHEET + 14, h: h + SHEET };
  },
  inner: (w, h) => ({ w: w - SHEET - 14 - 2 * PAD_X, h: h - SHEET - 2 * PAD_Y }),
  labelDy: () => SHEET / 2,
  outline: (w, h) => `M0 ${n(SHEET)}H${n(w - SHEET)}V${n(h)}H0Z`,
  detail: (w, h) => {
    // The sheet behind, then a plus in the front sheet's top-left corner.
    const [cx, cy, r] = [9, SHEET + 9, 4];
    return `M${n(SHEET)} ${n(SHEET)}V0H${n(w)}V${n(h - SHEET)}H${n(w - SHEET)}M${n(cx - r)} ${n(cy)}H${n(cx + r)}M${n(cx)} ${n(cy - r)}V${n(cy + r)}`;
  },
  port: boxPort(),
};

/**
 * Signal: a published fact (URS-PM-014), a box with BPMN's signal mark, a triangle in a circle, at its left.
 */
const GLYPH = 22;
const signal: Shape = {
  id: 'signal',
  size: (tw, th) => {
    const { w, h } = boxSize()(tw, th);
    return { w: w + GLYPH, h };
  },
  inner: (w, h) => ({ w: w - GLYPH - 2 * PAD_X, h: h - 2 * PAD_Y }),
  labelDx: () => GLYPH / 2,
  outline: rect,
  detail: (_w, h) => {
    const [cx, cy, r] = [GLYPH / 2 + 3, h / 2, 8];
    return `M${n(cx - r)} ${n(cy)}A${r} ${r} 0 1 1 ${n(cx + r)} ${n(cy)}A${r} ${r} 0 1 1 ${n(cx - r)} ${n(cy)}ZM${n(cx)} ${n(cy - 5)}L${n(cx + 4.5)} ${n(cy + 3)}H${n(cx - 4.5)}Z`;
  },
  port: boxPort(),
};

/**
 * Checkpoint: a small field gate, two posts with rails and a brace, that every way into a state passes
 * (URS-TYP-018). Its text goes beside it, or into an annotation.
 */
const POST = 4;
const posts = (w: number, h: number) => `M0 0H${n(POST)}V${n(h)}H0ZM${n(w - POST)} 0H${n(w)}V${n(h)}H${n(w - POST)}Z`;
const checkpoint: Shape = {
  id: 'checkpoint',
  aside: true,
  size: () => ({ w: 28, h: 36 }),
  outline: posts,
  solid: posts,
  // Top and bottom rails, and a brace from the bottom of the hinge post to the top of the latch post.
  detail: (w, h) => {
    const [top, bottom] = [h * 0.25, h * 0.78];
    return `M${n(POST)} ${n(top)}H${n(w - POST)}M${n(POST)} ${n(bottom)}H${n(w - POST)}M${n(POST)} ${n(bottom)}L${n(w - POST)} ${n(top)}`;
  },
  port: (side, w, h) => (side === 'W' ? { x: 0, y: h / 2 } : side === 'E' ? { x: w, y: h / 2 } : { x: w / 2, y: side === 'N' ? 0 : h }),
};

/** Card: rounded rectangle for people and entities. */
const card: Shape = { ...state, id: 'card' };

/** Shared shape library (URS-DM-004). */
export const SHAPES: ReadonlyMap<string, Shape> = new Map(
  [process, terminator, decision, document, data, subprocess, connector, state, initial, start, end, final, choice, note, card, chevron, hexagon, bar, record, signal, checkpoint, task, summary, milestone, deliverable, gate, buffer, ...MARKS].map((s) => [s.id, s]),
);

export const shape = (id: string): Shape => SHAPES.get(id) ?? process;
