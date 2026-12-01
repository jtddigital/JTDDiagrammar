# Architecture & Plan — JTDDiagrammar

## 1. Principle
Diagram types are plugins, each carrying its own schema, IR converter, AI generation assets and README example. Everything downstream of a type plugin (layout, routing, shapes, SVG, API, web app) is type-agnostic and works only on a shared **Graph IR**. A cross-functional flowchart is a flowchart with partitions. A state diagram is a graph with containers. Neither gets special code outside its own plugin. (URS-EXT-001..006)

## 2. Pipeline
```
source ─adapter─▶ doc ─registry[type]─▶ DiagramType
                         │ validate (schema + semantic hook)
                         │ toIR()
                         ▼
                      Graph IR ─engine[type.engine].layout()─▶ Geometry ─svg.render()─▶ SVG
```
| Layer | Knows about | Never knows about |
|-------|-------------|-------------------|
| adapters (json, xml*) | text formats | diagram types |
| diagrams/* | its own source model, the IR | layout internals, SVG |
| layout/* | IR, geometry, text metrics | types |
| render/svg | geometry, shape registry | types, layout |

Enforced with `no-restricted-imports` (URS-EXT-004, URS-NF-001).

**Best effort (URS-WEB-032).** `render(doc, reg, { bestEffort: true })` still draws a document with errors (`best-effort.ts`, type-agnostic). Each pass compiles; where there are errors, it leaves out what each error's JSON Pointer names (a value, a property, or the item holding it: an array item is spliced out, a property deleted; the outermost of nested paths; the whole document never), and compiles again, up to 16 passes. Leaving out one thing can show the next (a node without an id goes, then links to it), which the next pass takes care of. Every IR `src` is mapped back to the original document by undoing each pass's splices, so clicks and edits still find the right place; `omitted` lists what was left out in the same terms. The diagnostics are the original document's, exactly as a plain compile reports them, not what followed from leaving things out. The API and the AI loop do not ask for it: there an error still means no drawing.

## 3. Core contracts
```ts
// As implemented in P0: packages/core/src/registry/diagram-type.ts
interface DiagramType<M = unknown> {
  id: string;                          // "flowchart" | "state" | …
  title: string; description: string;
  schema: JSONSchema;                  // authoring schema with unique $id (URS-EXT-006); allowed shapes are an enum (URS-DM-004)
  engine: string;                      // "layered" (URS-EXT-005)
  validate?(m: M): Diagnostic[];       // semantic hook (URS-EXT-007)
  toIR(m: M): GraphIR;
  examples: [Example, ...Example[]];   // README + web templates (URS-EXT-010, URS-DOC-002, URS-WEB-007)
  ai: {                                // added in P4 (URS-EXT-009)
    schema: JSONSchema;                // generation schema: structured-output-safe subset (URS-AI-004)
    fromGenerated(g: unknown): M;      // deterministic: generation output → authoring source
    guide: string;                     // type-specific prompt guidance
    examples: { input: string; output: unknown }[];
  };
}

// As implemented in P0: packages/core/src/ir/types.ts. Every element carries `src` (JSON Pointer) for diagnostics.
interface GraphIR {
  direction: 'LR' | 'TB';
  nodes: { id; shape; label; parent?; order?; lane?; phase?; src? }[];   // lane/phase on the node, not in a lookup map
  edges: { id; from; to; label?; src? }[];                               // ports/marker/style added with DM-009/010
  containers: { id; label?; parent?; src? }[];                           // URS-DM-013
  partitions?: { lanes: Band[]; phases?: Band[] };                       // URS-DM-001/002
}

interface LayoutEngine { id: string; layout(ir: GraphIR, m: Measurer): Geometry }
interface Shape { id: string; textBox(w, h): Box; outline(w, h): PathData; ports(w, h): PortMap }
```
`Geometry` = `{ width, height, bands, corner?, nodes, edges }` (`core/src/geometry.ts`): positioned lane/phase bands with header cells, nodes, edge polylines and label boxes. Containers are added in P5. The renderer turns it into SVG with no type knowledge.

## 4. Repo layout (pnpm workspaces, TypeScript strict)
```
packages/
  core/src/
    registry/                 diagram-type.ts, layout-engine.ts, registry.ts
    ir/                       types.ts
    schema/                   fragments.ts (envelope, id, band), combined.ts
    adapters/                 json.ts, xml.ts*
    validate/                 envelope.ts, schema.ts (Ajv), common.ts (ids, refs, partitions)
    compile.ts                envelope → schema → type rules + IR + common rules
    diagrams/                 index.ts (createRegistry)
      flowchart/              schema.ts, model.ts, to-ir.ts, validate.ts, examples.ts, index.ts
      state/                  (P5)
    shapes/                   shape.ts (contract, port helpers), library.ts (7 flowchart shapes; state shapes P5)
    builtins.ts               createRegistry(): built-in types + engines
    render.ts                 compile → engine.layout → renderSvg
    geometry.ts               engine output, renderer input
    style.ts                  typography shared by layout and render
    num.ts                    stable number formatting
    measure/                  font-metrics.ts (generated), text.ts
    layout/
      flow.ts                 (main, cross) ↔ (x, y) per direction
      pack.ts                 ordered packing (isotonic regression)
      simplify.ts, normalize.ts
      layered/                graph.ts, constants.ts, cycles.ts, rank.ts, layering.ts (phases), order.ts, place.ts (lanes),
                              main-axis.ts (phase spans), route.ts, bands.ts, index.ts; containers in P5
      tree/                   block.ts, arrange.ts (row or stacks), index.ts: hierarchies, e.g. org charts (URS-LY-014)
      timeline/               scale.ts (axis unit and ticks), route.ts (links between bar ends), index.ts: rows on a time axis with a table, e.g. Gantt charts (URS-LY-015)
    render/svg/               index.ts, bands.ts, text.ts, escape.ts, theme.ts; containers in P5
    index.ts                  render(src) → { svg, diagnostics }
  ai/src/                     Node only; core never imports it (URS-NF-009)
    client/                   claude.ts (Anthropic SDK), mock.ts, types.ts   (URS-AI-020)
    ingest/                   pdf.ts (pass-through document block), docx.ts, html.ts, text.ts, limits.ts
    prompt/                   system.ts, build.ts (cache-stable prefix ordering)
    generate.ts               select type → generate → convert → validate → repair loop
    repair.ts                 diagnostics → correction message
    eval/                     corpus/, run.ts, metrics.ts   (URS-AI-018)
  api/src/routes/             render.ts, validate.ts, schema.ts, types.ts, generate.ts, refine.ts, health.ts
  web/src/                    editor/, preview/, export/, generate/, examples/<type>/
fixtures/<type>/              samples + golden SVGs + README example
scripts/docs/                 readme.ts + cli.ts (P0: example sources, check); images.ts (P1: examples → docs/img/*.svg, Playwright → *.png); reference.ts
docs/img/                     generated; never hand-edited
README.md
```

## 5. Source formats (schema v1, drafts)
Each type picks the source structure that fits it best; the IR is what they share (URS-IN-003).

**Flowchart, with lanes = cross-functional** (URS-TYP-001/002). Nodes are a flat list with ID references, so edges can cross lanes and diffs stay small. Since v0.22 each node lists its outgoing connections in `to` (URS-IN-009), so a node and where it leads read together; `edgeStyle` is the default style for all of them.
```json
{
  "version": "1", "type": "flowchart", "direction": "LR",
  "lanes":  [{ "id": "cust", "label": "Customer" }, { "id": "wh", "label": "Warehouse" }],
  "phases": [{ "id": "order", "label": "Order" }, { "id": "fulfil", "label": "Fulfil" }],
  "nodes": [
    { "id": "start", "shape": "terminator", "label": "Start",     "lane": "cust", "phase": "order",
      "to": [{ "node": "stock" }] },
    { "id": "stock", "shape": "decision",   "label": "In stock?", "lane": "wh",   "phase": "order",
      "to": [{ "node": "ship", "label": "Yes", "exitSide": "S" }] },
    { "id": "ship",  "shape": "process",    "label": "Ship",      "lane": "wh",   "phase": "fulfil" }
  ]
}
```
Drop `lanes`/`phases` and the same file is a plain flowchart.

**State** (URS-TYP-003..005). Nested, because the hierarchy is the meaning.
```json
{
  "version": "1", "type": "state", "direction": "LR",
  "states": [
    { "id": "init", "kind": "initial", "to": [{ "state": "idle" }] },
    { "id": "idle", "label": "Idle", "to": [{ "state": "active", "event": "start", "guard": "ready", "action": "boot()" }] },
    { "id": "active", "label": "Active", "to": [{ "state": "done", "event": "stop" }], "states": [
        { "id": "a0", "kind": "initial", "to": [{ "state": "run" }] },
        { "id": "run", "label": "Running", "to": [{ "state": "paused", "event": "pause" }, { "state": "run", "event": "tick" }] },
        { "id": "paused", "label": "Paused" } ] },
    { "id": "done", "kind": "final" }
  ]
}
```
`toIR` turns composite states into containers and builds labels from the `event [guard] / action` parts. Transitions are nested under their source state (`to`), at any depth; `transitionStyle` is their default style.

Both types flatten their nested connections with one helper (`linksOf`, `transitionsOf`). Each connection keeps its source, a generated id (`edge:<source>:<n>` unless the author set `id`) and its JSON Pointer (`/nodes/2/to/0`), so diagnostics point at the right entry. AI generation keeps flat `edges`/`transitions` (`from`, `to`), which are easier for a model to produce reliably; `fromGenerated` nests them (URS-AI-004). Refine edits the authoring source directly (URS-AI-013).

## 6. Layout
One engine at first, `layered` (Sugiyama-style), with optional constraint modules. Types turn features on by populating the IR. Engines never check the type.

1. **Cycles**: DFS to find back-edges, which are reversed for ranking. (URS-LY-004)
2. **Rank**: longest-path layering. When `phases` are present, ranks are scoped per phase and phases stay in order. (`constraints/partitions.ts`)
3. **Order**: barycenter crossing reduction. Nodes are confined to their lane band and to their container's span; `order` hints are respected. (URS-LY-007, URS-DM-008)
4. **Place**: compute coordinates, size bands and containers to their content, recursing bottom-up for nested containers. (URS-LY-002/003/012)
5. **Route**: orthogonal A* over a channel graph built from the gaps between nodes and bands, with a dedicated self-loop router. (URS-LY-005/006/011)
6. **Labels**: place on the longest segment, then nudge off obstacles. (URS-LY-008)
7. **Direction**: lay out in LR coordinates, then swap axes for TB. (URS-DM-003)

Future types that don't fit a layered layout (sequence, ER) add a new engine and change nothing else. The second engine, `tree` (`layout/tree/`), lays out hierarchies such as org charts: children in a row under their parent, or in `IRNode.stack` stacks, with orthogonal connectors; left to right is the top-to-bottom layout turned (URS-LY-014). The third, `timeline` (`layout/timeline/`), draws one row per node across its `span` of days, with a table of `cells` and a two-row time axis, and routes links between bar ends along the gaps between rows (URS-LY-015). Days are numbers since 1970-01-01, so the engine needs no calendar: the Gantt type schedules (working days, links, fixed dates) and hands it finished spans, shaded days and markers.

**Text measurement** (URS-LY-009), as built in P1: `scripts/fonts/metrics.ts` generates a table of advance widths (code points 32–255, regular and bold) from **Liberation Sans** (OFL), committed as `measure/font-metrics.ts`. Liberation Sans is metric-compatible with Arial, and Arial is close to Helvetica. The SVG declares `Arial, 'Liberation Sans', Helvetica, sans-serif` with kerning and ligatures off, so text measures the same everywhere **without embedding a font**. Chromium measurements match the table to within 0.02 px. Characters outside the table count as 1 em, which over-estimates and is safe. Embedding a font remains an option (URS-RN-006) if a non-Arial font is ever wanted.

**P1 implementation notes.** Ranks come from longest-path layering; sources are then pulled next to their earliest successor. Crossings are reduced with 8 barycenter sweeps, keeping the best result. Cross-axis placement uses neighbour-mean targets packed with isotonic regression (`layout/pack.ts`), which gives no overlaps and least-squares alignment. Routing is orthogonal through the gaps between layers: jogs are assigned to tracks by interval colouring, ports spread along each side, and diamonds use their side tips for branches. Each edge label sits in its edge's first gap. Not yet done: obstacle avoidance beyond the layer grid, label collision handling, and containers (a warning is emitted).

**Layout quality, as built in P6.**
- **Measuring.** `layout/metrics.ts` counts crossings, collinear overlaps, edges through nodes or headers, labels on nodes, label pairs and lines through labels. `test/quality-baseline.json` records the counts per fixture, random graphs included. `quality.test.ts` fails if any count rises, and holds edges-through-nodes and labels-on-nodes at zero (URS-LY-006/008). `pnpm quality --update` lowers the baseline after an improvement. From baseline to now: crossings 3452 → 3007, overlaps 7 → 1, labels on nodes 18 → 0, label collisions 3 → 0, lines through labels 121 → 10. Every hand-written fixture has 0 crossings and 0 overlaps.
- **Ordering.** Crossings are counted with a Fenwick tree (O(n log n)). After the barycenter sweeps, a transpose pass swaps adjacent same-lane vertices while that removes crossings. Order hints are re-applied after every sort, and transpose never swaps two hinted vertices (URS-DM-008).
- **Routing.** Jog tracks in each gap are reordered by adjacent swaps, using an exact pairwise crossing cost. Self-loops take part in port spreading, sorted to the corner they turn towards. Rounded sides (terminator ends, circles) spread ports along the arc. Diamonds (`Shape.tips`) get their four tips allocated jointly by brute force (≤ 4 edges): the start tip for arrivals, the end tip for departures, otherwise the side facing the first hop, ties going to the edge whose far end is best aligned. No edge is routed through the diamond; beyond 4 edges the shared-tip fallback applies.
- **Fewer bends (URS-LY-013).** Three steps.
  - Placement ends by *straightening*: blocks of vertices already in line, joined by edges that would run straight (one edge on each facing side, or a diamond tip), move together onto a neighbour's line when that straightens more edges than it bends, within their layer's room.
  - The router keeps every end perpendicular to its side. Diamond side tips are routed like side hints, with a stub straight out of the tip. Tracks keep `clear` (arrowhead + 6 px) from the nodes on both sides of a gap, so the last leg always shows its line past the arrowhead.
  - `layout/polish.ts` is engine-agnostic, after routing. Each edge takes the first clean route with fewer bends: straight, then L, then Z or U, then three bends. "Clean" means a free port, side hints honoured, no node, header, callout or unrelated container border in the way, no line on or hugging another edge, and no extra crossings. Within a bend count it prefers the router's sides, then the shortest. Polish takes about 130 ms of the 170 ms for the 200-node random benchmark.
- **Edge labels (URS-DM-024).** An edge carries a list of labels. Pinned ones (`at`, percent of the polyline's length) sit exactly there; the router reserves gap room for all of an edge's labels side by side.
- **Decorations (URS-DM-025..027).** Badges are drawn only: they straddle the node's top edge and take no layout room. Label icons widen the label box the router reserves. The legend is laid out after styles are attached (`layout/legend.ts`, called from `render.ts`), so it works with any engine. Annotations (URS-DM-029) work the same way: `layout/notes.ts` numbers the nodes with a `note` and places the Notes box right of the drawing before the legend; balloons, like badges, take no layout room. The title block is drawn by the SVG renderer from `GraphIR.meta`.
- **Process (URS-PM-020).** The generic type sits beside the shared library in `diagrams/process/type/`: its source is the canonical model in authoring form, so `to-model.ts` maps it almost one to one and the library's checks run on it. It draws one row per region, the signal rows and one row per workflow.
- **SAP (URS-TYP-019..021). Everything SAP-specific is in `diagrams/sap/`: columns from the status profile, arrows from number ranges, the transaction-control matrix as ordinary lanes with small mark nodes (`shapes/marks.ts`), workflow and release-strategy rows, and the document flow row. It produces only generic IR for the layered engine.
- **Process model (URS-PM, Proposed).** Process-oriented types share one canonical model, a UML subset with profiles; see §13.
- **Lifecycle (URS-TYP-009/010).** Everything Vault-specific is in `diagrams/lifecycle/`. It produces only generic IR: verdict edges, badges, `bar` nodes, dashed start edges, main-path styles, state tints, legend items and band groups for role lanes. Layout and render never branch on it.
- **Labels.** `layout/labels.ts` is a generic pass over finished geometry, so both engines' output goes through it. Candidates are the router's spot, five points along each segment, and spots just beside the line; they're scored for collisions using a spatial grid (`layout/grid.ts`).
- **Styling.** Styles live in the IR and are attached to geometry by id in `render/styles.ts`, after layout, so engines never see them. The renderer takes a `Palette` per theme and makes one arrowhead marker per edge colour. Colours must match `^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$`.
- **Performance.** Two quadratic spots were fixed (an `indexOf` sort key and array copying in the grid). A random 1000-node / 2000-edge graph renders in about 2.3 s; real diagrams are far smaller, and URS-LY-010 holds with margin.
- **Deferred to P7:** port side hints (URS-DM-009). Honouring arbitrary sides needs routing outside the layer gaps.

**Compound layout, as built in P5** (`compound.ts`, used when the IR has containers and no partitions; flat diagrams keep the original path, and their golden SVGs are byte-identical). Hierarchical ports, as in ELK's separate-children mode:
1. Every edge is planned at its lowest common scope. Each container border it crosses gets a zero-size port item.
2. **Top-down**, each scope is ranked with `layering()`: entry ports in a first phase, content in the middle, exit ports in a last phase. The ranking at an edge's lowest common scope decides which side, flow start or flow end, it uses at every border below.
3. **Bottom-up**, each scope runs build → order → place → route with child containers as sized boxes. The router's new `fixed` hook pins a crossing edge to the exact border point the child produced.
4. Containers are sized around their content, with the label and a divider at the top.
5. Edges are stitched from their pieces, innermost on the source side to innermost on the target side. Labels come from the piece at the lowest common scope (self-loops from their own level).

Not supported, with a warning: an edge between a container and its own content; containers inside lanes or phases.

**State type** (`diagrams/state/`): nested source; composite states become IR containers, pseudostates become the `initial`, `final` and `choice` shapes (solid fills via `Shape.solid`, no label via `Shape.unlabelled`); transition labels are `event [guard] / action`. The AI generation schema is flat with `parent` refs (no recursion in structured outputs); `fromGenerated` nests them, and unknown or cyclic parents fall back to the top level.

**Partitions, as built in P2.** Phases are hard column groups: `layering.ts` reverses links that point into an earlier phase, ranks each phase on its own, and offsets the ranks, so every phase owns at least one layer (empty phases included). `main-axis.ts` pads each phase, enforces a minimum length that fits its header label, and puts phase boundaries inside the gaps between layers. Lanes are hard row groups: ordering sorts by lane first, then by barycenter. `place.ts` places each lane on its own (alignment uses only same-lane neighbours), then stacks the lanes as bands, each at least as tall as its header label, with the content centred. Dummy vertices join the lane of their chain's first vertex, so a cross-lane edge stays in its source lane until its last gap. `bands.ts` builds the lane and phase boxes and their header cells in flow coordinates. Lane headers sit at the flow start and phase headers at the cross start, so `LR` gets lanes on the left and phases on top, and `TB` the reverse, from the same code. Lane labels are horizontal and wrap at 140 px.

## 7. API (Fastify)
| Method | Path | Out |
|--------|------|-----|
| POST | `/v1/render` | `image/svg+xml`, or 400 with diagnostics |
| POST | `/v1/validate` | `{ valid, diagnostics[] }` |
| POST | `/v1/generate` | `{ source, valid, diagnostics, attempts, usage, svg? }`, or an SSE stream |
| POST | `/v1/refine` | as `generate` |
| GET  | `/v1/types` | registered types |
| GET  | `/v1/schema[/{type}]` | JSON Schema |
| GET  | `/v1/openapi.json` | OpenAPI |
| GET  | `/health` | 200 |

Limits (URS-API-006): 1 MB body (413), 1000 nodes and 2000 edges (413, checked by core `render()` after compiling and before layout), and a **5 s** render time (422 `limit.time`). The planned 2 s was raised after benchmarking: a random 1000-node / 2000-edge graph takes about 2.4 s. Diagnostic shape: `{ severity, code, message, path }`, where `path` is a JSON Pointer.

**As built in P3** (`packages/api`). Routes are declared once as a table (`routes/*.ts`). The server registers them, and `openapi.ts` derives the OpenAPI 3.1 document from the same table, so the two can't drift. Rendering runs in a `RenderPool` of worker threads (`pool.ts`, `render-worker.ts`): one job per worker, and a job past the timeout has its worker terminated and replaced. Validation is cheap and runs on the main thread. The registry is loaded from a configurable module, so tests can register the fixture type in the server and its workers (URS-EXT-002). Only JSON bodies are accepted (`text/plain` parser removed). Fastify request errors map to diagnostics (`errors.ts`). Bodies are never logged. SVG responses carry a `default-src 'none'` CSP. The built web app is served at `/` when present. Node runs the TypeScript sources directly (type stripping, no build step); workspace packages resolve through symlinks, which keeps them outside `node_modules` and so allowed to be stripped. The Docker image relies on the same property.

## 8. Web app
Three resizable, hideable panes (URS-WEB-015): an AI conversation, a CodeMirror editor and an SVG preview with pan and zoom. Rendering happens client-side through `@jtd/core`. The editor fetches its schema from the registry using the document's `type`, so it contains no type-specific code (URS-WEB-010). Export downloads the SVG string that is already rendered (URS-WEB-003). The AI pane calls the API (the key never reaches the browser), loads results into the editor and keeps the source from before each change so it can be stepped back (URS-WEB-011..017). The preview is interactive through the IR's source pointers: cursor ↔ element selection, hover highlights, and in-place label edits written with `jsonc-parser` so formatting is kept (URS-WEB-020).

AI providers (URS-AI-023) implement one `AiClient` interface in `packages/ai`: `anthropicClient` (structured outputs, falling back to instructions) and `copilotClient` (Microsoft Graph Copilot Chat API, instructions only). The API builds a Copilot client per request from the user's delegated Graph token (`X-Graph-Token`); the browser gets that token from Microsoft sign-in (MSAL, loaded on demand, returning to `auth-redirect.html`).

Styles follow CUBE CSS over design tokens (`web/src/styles`): tokens, then global element defaults, compositions (`cluster`, `stack`, `frame`, `measure`), utilities, and one file per block. Variants are data attributes, not new classes.

**As built in P3** (`packages/web`, Vite + React + CodeMirror 6). `useDiagram` re-renders 250 ms after the last edit, client-side, best effort (URS-WEB-032): with errors it draws what it can and says so, and JSON that does not parse yet is read as far as it goes with `jsonc-parser` (drawn, but not edited from the drawing). Only when nothing can be drawn does it keep the last valid SVG. While the render is behind the editor, the status reads "Updating…" and Export is disabled. E2E found that without this, Export could save the previous diagram. `editor/locate.ts` maps each diagnostic's JSON Pointer to a source range with `jsonc-parser` (property → key; array element → opening bracket; missing → nearest ancestor; parse errors → parser offset), shown with `@codemirror/lint`. The preview is an `<img>` of a blob URL, so SVG content can never run script in the app, scaled to fit the pane. Not yet: moving rendering into a Web Worker for very large diagrams. The bundle is about 600 kB minified (React, CodeMirror, Ajv); code-splitting is deferred.

**As built in Sweep E.** The preview is now inline SVG, so it can pan and zoom (a CSS transform on a stage; the user's zoom survives edits), show native `<title>` tooltips (provenance quotes, URS-WEB-014) and map clicks back to source. Inlining is only safe sanitised: `preview/sanitize.ts` parses with `DOMParser` and keeps only the SVG 1.1 elements and attributes the renderer emits (the URS-RN-001 allowlist), with colour, transform, marker and style values pattern-checked so nothing can reference an external resource. Click to source: `render()` now also returns the IR; an element's SVG id (`n-`, `e-`, `c-`, `l-`, `p-` + model id, URS-RN-005) gives its IR `src` pointer, and `locate()` gives the range to select. Autocomplete (`editor/complete.ts`) walks the registered schema of the document's `type` along the `jsonc-parser` path: property names at keys, `enum`/`const` values at values. `persist.ts` keeps the source in localStorage and encodes share links as base64url deflate-raw (`CompressionStream`) in the fragment. The generate client asks for SSE and parses the fetch stream, so stages show as they happen; plain JSON replies still work. PNG export draws the SVG into a canvas at 2×. The registry comes from the `@jtd/registry` alias, set from `REGISTRY_MODULE` at build time (URS-EXT-008).

## 9. AI generation (`@jtd/ai`)
```
files/text ─ingest─▶ content blocks ─(type=auto? select)─▶ Claude + output_config.format(type.ai.schema)
   ─▶ JSON ─type.ai.fromGenerated─▶ source ─core: schema + semantic + layout─▶ ok? ─▶ { source, svg }
                                                   └─ fail ─▶ repair msg (diagnostics) ─▶ Claude … ≤ N
```
- **Two schemas per type.** The *authoring* schema is the full schema used by the editor, the API and Ajv. The *generation* schema is the subset structured outputs supports: no recursion, no `minLength`/`minimum`, `additionalProperties: false` everywhere. For example, a state diagram is generated flat with `parent` refs, and `fromGenerated` nests it. The authoring validators remain the source of truth, so a constraint the generation schema had to drop is still enforced. (URS-AI-004/005)
- **Repair loop.** Diagnostics (JSON Pointer + message) go back to Claude as a follow-up turn. The default is 2 retries, and the best attempt is always returned with an honest `valid` flag. (URS-AI-006)
- **Ingest.** PDF is passed through as a `document` block (≤ 32 MB, ≤ 600 pages). DOCX, HTML and MD are converted to text server-side. Inputs over the limits are rejected after a `count_tokens` pre-check, never truncated. (URS-AI-001/009)
- **Request.** The model defaults to `claude-opus-5-5`, with adaptive thinking and effort configurable. Requests are streamed. Server-side `fallbacks` handle refusals, and `stop_reason` is checked before parsing. (URS-AI-002/008)
- **Caching.** Prefix order: system prompt → type guide → examples → [cache breakpoint] → documents → instruction. Nothing volatile goes in the prefix. (URS-AI-016)
- **Safety.** No tools are exposed, and the server fixes the type and schema, so document text can only influence field *values*, which the renderer escapes. Nothing is logged or persisted by default. (URS-AI-010..012)
- **Provenance.** An optional `source` quote is stored per node or edge as a schema field, because Citations can't be combined with structured outputs. (URS-AI-014)
- **Tests.** `ClaudeClient` is an interface; CI uses a deterministic mock and the live eval runs on demand. (URS-AI-018/020)

**As built in P4** (`packages/ai`; `DiagramType.ai` in core).
- `client.ts` defines `ClaudeClient` (`complete`, `countTokens`). `anthropic.ts` implements it with the official SDK: `beta.messages.stream(...).finalMessage()`, `output_config: { effort, format: { type: 'json_schema', schema } }`, `max_tokens` 64000, the system prompt marked `cache_control: ephemeral`, and server-side refusal fallbacks (`betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default'`, switch with `AI_FALLBACKS`). Thinking is left at Opus 5.5's adaptive default and tuned with effort. SDK errors map to `ai.config`, `ai.rate-limit` and `ai.upstream`. `mock.ts` replays scripted replies for tests.
- `ingest/files.ts` passes PDFs through as base64 `document` blocks. DOCX goes through mammoth, HTML through html-to-text (scripts and images dropped), and TXT/MD are decoded. Every text is wrapped in `<document name=…>`, with any `</document>` inside it neutralised. Limits: file count, size per file, total size (32 MB request cap including base64).
- `prompt.ts` builds a byte-stable system prompt per type (rules + `ai.guide` + few-shot examples) and keeps all material in the user turn. The repair turn lists each diagnostic as `- <pointer> (<code>): <message>`.
- `generate.ts` steps: ingest → (`auto`: a low-effort selection call constrained to the registered type ids) → `count_tokens` against `AI_MAX_INPUT_TOKENS` → generate → `ai.fromGenerated` → the injected `render` (the API passes its worker pool, so generated diagrams get the same time and size limits) → repair until valid or out of attempts. `refusal` and `max_tokens` stop reasons throw before any parsing. Assistant turns are echoed back verbatim, which keeps the history append-only so thinking blocks stay valid.
- API: `POST /v1/generate` takes multipart or JSON. If the client disconnects, the Claude call is aborted. `GET /v1/ai` reports availability. Without credentials the client is never constructed and generate returns 503.
- Web: `GeneratePanel` posts multipart, loads `source` into the editor (also when `valid: false`, with a note), and supports Cancel.
- Known gaps: no PDF page count check (the API's limit applies), no staged progress events, no provenance quotes, and no cost estimate. Diagnostic pointers assume the generation and authoring shapes line up, which holds for flowchart; a nested type such as state must translate pointers. The live smoke check (`pnpm ai:live`, three cases) passes, but output quality is not measured against reference diagrams until the full evaluation suite (URS-AI-018) exists.

## 10. Documentation
- `README.md` is for end users: overview, install, the workspace, AI, shortcuts, a per-type section (source + rendered image) and the language reference. `docs/ADMIN.md` is for administrators (install, settings, updates, AI setup, API, security); `CONTRIBUTING.md` for developers. (URS-DOC-001/002)
- `pnpm docs:images` renders every type's README fixture through core into `docs/img/<type>.svg` and captures the web app (workspace, AI pane) to PNG with Playwright. (URS-DOC-003/005)
- A CI job re-runs the script and fails on any diff, or when a registered type has no fixture. That ties the docs to the registry, so a new type can't ship undocumented. (URS-DOC-004, URS-EXT-010)
- Agent skills (URS-DOC-007): `pnpm docs:build` also writes `skills/jtd-<type>/` for every registered type (`scripts/docs/skills.ts`): `SKILL.md` (Agent Skills front matter; shared ingest, output and update rules; the type's `ai.authoring` rules in authoring field names; worked examples, which are the AI few-shot examples run through `fromGenerated` so they are authoring source; the field table), `schema.json` (the authoring schema) and `examples/*.json`, plus an index. `docs:check` fails when any of it is stale or a file under `skills/` is not generated. `ai.guide` is not reused because it speaks of the generation schema, whose names differ for nested types.

### Styling engine (URS-DM-010, DM-014..017)
Styles reach the IR already merged: each type's `toIR` lays the item's `style` over its section default from `styles` (`diagrams/section-styles.ts`). Layout reads only the IR style fields that change geometry: font size and weight through `fontOf`, `width`/`height`, and `label`. Render reads the rest. For `label: callout | auto`, `sized()` keeps the shape's standard size, judged by each shape's `inner(w, h)` text area, and records the callout's size. The vertex reserves room for it (`after` across the flow, `reach` along it), so spacing, lane bands and layer widths include the callout while ports and centres still use the shape. After routing, `placeLabels` starts each callout in its reserved spot and moves it only when something blocks it, then places edge labels around it.

### Object lifecycles (URS-TYP-008, DM-019, DM-020)
`lifecycle` is a plugin, like the other types. States become one partition axis; workflows, plus the optional *Lifecycle actions* band, become the other. States go on the phase axis when `statesAs: columns` meets `direction: LR`, or `rows` meets `TB`, and on the lane axis otherwise. So orientation and flow direction are independent, and the engine never knows which is which.

Stages become **band groups**, a generic IR feature (`partitions.laneGroups` / `phaseGroups`). The layered engine draws them as a header strip just outside the band headers, and adds empty filler cells over ungrouped bands. It widens member bands when a group label needs more room. Entry criteria and actions use the generic **header detail** (`Band.detail`), drawn smaller under the label.

Lifecycle rules report unknown states, bad stages and missing targets in lifecycle terms. `toIR` keeps those references out of the IR, so the common lane/phase rules never repeat them. State changes use the shared `chevron` shape.

## 10a. Distribution
A release is one archive, `jtddiagrammar.tar.gz`. It holds the same files as the Docker image: the TypeScript sources of `core`, `ai` and `api`, the built web app, and the lockfile, plus the launchers. The installers (`install.sh`, `install.ps1`) take the latest or a named GitHub release, using the API asset URLs so private repos work with a token. They verify the SHA-256 and extract into `versions/<tag>`, then run `pnpm install --prod --frozen-lockfile` there through corepack. `current` (a symlink, or a one-line file on Windows) selects the version; the previous version is kept. `config.env` sits outside the version directories, so updates keep it. The `jtddiagrammar` launcher loads it, binds to 127.0.0.1, waits for `/health`, then opens the browser. Installing dependencies on the target avoids shipping pnpm's symlinked `node_modules`, which Windows tar cannot extract reliably. The cost is that the npm registry must be reachable at install time. Windows is the primary target (URS-NF-013). `install.ps1` runs under Windows PowerShell 5.1 and PowerShell 7, installs Node.js LTS with winget when it is missing, and adds Start Menu and desktop shortcuts plus a user PATH entry. It writes a `.cmd` shim that runs the launcher with `-ExecutionPolicy Bypass`. `uninstall` deletes files from a detached `cmd` after exit, because the shim is still open while it runs. (URS-NF-010..013)

## 11. Delivery phases
| Phase | Scope | Key URS |
|-------|-------|---------|
| **P0** Foundations | monorepo, CI, registry, IR, schema composition, common validation, README skeleton + docs-image pipeline | EXT-001..007, EXT-010, IN-001..005, NF-001..004, NF-008, DOC-001, DOC-003/004 |
| **P1** Flowchart | measuring, layered engine, basic router, flowchart shapes, SVG, README example | TYP-001, DM-003..006, LY-001..005, LY-009, RN-001..005, DOC-002 |
| **P2** Cross-functional | partitions constraint, band rendering | TYP-002, DM-001/002/005, LY-002/003, RN-002 |
| **P3** API + Web (thin) | render/validate/types/schema routes, editor, preview, export | API-001..009, API-011, WEB-001..004, WEB-010, DOC-005 |
| **P4** AI generation | `ai` package, ingest, generation schemas, repair loop, generate API, generate panel, mock + eval | AI-001..012, AI-020, EXT-009, API-012/015, WEB-011, NF-009 |
| **P5** State | containers, compound layout, self-loops, state shapes | TYP-003..005, DM-013, LY-011/012 |
| **P6** Layout quality | obstacle avoidance, crossing minimisation, label placement, wrapping, styling | LY-006..008, LY-010, DM-007..010 |
| **P7** Extras (sweeps A–E) | AI refine/provenance/streaming/eval, XML/YAML adapters, hints, notes, org chart, autocomplete, share links, PNG | AI-013..021, API-013/014, WEB-005..009, WEB-012..014, IN-006/007, DM-009/012, TYP-006, RN-007, EXT-008, DOC-006 |

Cross-functional (P2) was moved ahead of the API and web app (P3) at the user's request, so the main target type exists first. AI generation (P4) follows them. P5 then tests the plugin seams, generation included, with a very different type. Each phase updates the README images; CI enforces it.

## 12. Risks
| Risk | Mitigation |
|------|------------|
| The IR is shaped around flowcharts and doesn't fit later types | Build partitions (P2) and containers (P5) before stabilising the IR. Add new engines rather than bending `layered`. |
| Edge routing quality makes or breaks the product | Keep it isolated behind the `route/` interface; maintain a fixture suite of hard cases. |
| Font metrics drift between runtimes | Generated width table for an Arial-compatible font; never measure through the DOM. Residual risk: a viewer with no Arial or Liberation Sans falls back to Helvetica or another sans-serif (small width differences). |
| Schema churn breaks users | `version` field per document, plus adapters from older major versions. |
| Generated diagrams are schema-valid but semantically wrong (missed steps, wrong lane) | Run the eval corpus with recall and lane-accuracy metrics; the user reviews in the editor before export; provenance quotes. |
| The generation schema drifts from the authoring schema | A property test proves that every generated output converts to an authoring-valid source shape (URS-AI-004). |
| Large documents cost money and are slow | `count_tokens` pre-check, a per-request token budget, prompt caching, and configurable effort. |
| Prompt injection via documents | No tools; type and schema fixed by the server; output is data only and escaped. |

## 13. Process model (URS-PM-001..021, D-002..D-005)
Status: library **implemented** (2026-11-18) in `core/src/diagrams/process/`: `model.ts` (the allowlist), `profiles.ts` (Process, SAP, Veeva, ServiceNow), `semantics.ts` (permission, operation calls, direct triggers, delivery), `checks.ts` (token flow and state machine checks, profile conformance), `diagnose.ts` (findings as `process.*` diagnostics), `draw.ts` (shared drawing conventions). `lifecycle/to-process.ts` and `sap/to-process.ts` map each type onto it, and both validators run its checks. The generic `process` type, BPMN export and the pipeline stage are still to come.

### 13.1 Shape
```
Platform types (lifecycle, sap, …)      generic `process` type (fallback)
            │ map onto                          │ written in
            ▼                                   ▼
   Process model: UML subset + Process profile + platform profiles   ← diagrams/process/ (library)
            │ drawn by shared helpers in each type's toIR
            ▼
   Graph IR → layout → render   (unchanged)
```
Authors never write UML. Platform types keep their own vocabulary (user status, release code, verdict) and describe how it maps onto the model. The model is a library today (D-005), not a pipeline stage: each type still produces Graph IR itself, using the library's helpers and checks.

### 13.2 Glossary (one meaning each; URS-PM-003)
| Term | Meaning | UML | Never call it |
|------|---------|-----|---------------|
| Object | A business thing with an identity, properties and behaviour (a maintenance order, a document, an incident). | Class / instance | Record (except as a profile term), entity |
| Object relation | A link between objects: association, composition, or dependency «derive»/«create». | Association, Dependency | Flow |
| Region | One independent dimension of an object's status; exactly one of its states is active. | Region | Lane, status type |
| State | A condition an object is in, within one region. | State | Status (except as a profile term) |
| Transition | A move between two states of one region, fired by a trigger, optionally guarded, with effects. | Transition | Action, step |
| Trigger | What fires a transition: an operation call, a signal, a time, or a change. | Trigger + CallEvent / SignalEvent / TimeEvent / ChangeEvent | Event (on its own) |
| Operation | Something invoked on an object (release, approve, resolve). The hub between layers. | Operation | Action, transaction |
| Task | A workflow step that calls operations, needs a person (a role), or both. | Action (CallOperationAction, OpaqueAction) | Action (user-facing) |
| Workflow | An ordered set of tasks, gateways and outcomes that drives objects through operations. | Activity | Process (on its own) |
| Gateway | A split or merge in a workflow: exclusive (decision/merge) or parallel (fork/join). | DecisionNode, MergeNode, ForkNode, JoinNode | — |
| Role | Who performs a task or holds a permission (owner, approver, authorization key holder). | ActivityPartition, Actor | Owner (except as a profile term) |
| Signal | A published fact, named in the past tense (PR approved). | Signal, SignalEvent, SendSignalAction | Event (on its own), message |
| Subscription | Delivery of a signal to one consumer (a workflow start, an operation call, a handler, an external system). | Process profile | Listener |
| Channel | The route a subscription uses: local, an event broker, an integration service. | Process profile | Bus, queue |
| Permission | State × Operation [× Role] → outcome. | Process profile «permits» | Rule, guard |
| Rule | A named decision used as a guard, a condition, or a change trigger; records how it is evaluated (`via`). | Constraint | Permission |
| Profile | A set of stereotypes and tagged values specialising the model for a platform. | Profile, Stereotype | Adapter |

### 13.3 UML subset (allowlist; URS-PM-001, PM-002)
| Area | Metaclasses |
|------|-------------|
| Structure | Class, Property, Association (incl. composition), Dependency (stereotypes «derive», «create») |
| Behaviour | StateMachine, Region, State (with entry behaviour), Pseudostate (initial; fork and join within a region), Transition, Constraint (guards), Operation |
| Triggers | Trigger, CallEvent, SignalEvent, TimeEvent, ChangeEvent, Signal |
| Workflow | Activity, CallOperationAction, SendSignalAction, OpaqueAction, ControlFlow, DecisionNode, MergeNode, ForkNode, JoinNode, InitialNode, ActivityFinalNode, ActivityPartition |
| Extension | Profile, Stereotype, tagged values |

Excluded, and invalid in the model: interactions (sequence, communication, timing, interaction overview), use cases, components and ports, composite structures, deployment, information flows, templates. A metaclass is added only by a URS change.

### 13.4 Triggers and the operation hub (URS-PM-006..009, PM-013)
Two paths fire transitions:

```
Operation path:  caller (task, user, job) ─► operation call
                     ─► permission check over every active state (State × Operation × Role)
                     ─► refused: nothing happens
                     ─► allowed: fire every transition waiting for the operation, in every region at once
                     ─► run their effects ─► publish signals ─► subscriptions ─► next operation calls / workflow starts

Direct path:     signal / time / change trigger ─► transitions ─► effects ─► signals ─► …   (no permission check)
```
- A call is all or nothing: either every waiting transition fires or none does.
- Core permission combination over the active states: forbidden if any forbids; else allowed if any allows; else the profile's default (Process: allowed). Profiles may add outcomes and replace the combination (SAP: warning; at least one allows and none forbids).
- Workflows and objects share no state. A workflow changes an object only by calling its operations; an object reaches a workflow only through a signal and a subscription.

### 13.5 Worked examples (become tests; URS-PM-007, PM-013)
1. **SAP maintenance order, Release.** Task or user calls `release()`. Transaction control over the active states CRTD and APPR: APPR allows release, nothing forbids it → allowed. In one call: system region CRTD → REL, user region APPR → INWK (`setBy: release`). Signal *Order released*. With the HOLD flag active (it forbids release), the call is refused and nothing changes.
2. **SAP purchase requisition with flexible workflow (corrected order).** User saves the requisition → signal *PR created* → subscription starts the approval workflow → tasks run (start conditions and step conditions are rules, `via: workflow condition`) → outcome approved → final task calls `release()` on the requisition → release status changes → signal *PR approved*. Exactly one subscription and one operation call link the two state machines.
3. **Veeva document, approval verdict.** Review task's verdict *Approve* → state-change task calls the lifecycle operation `approve()` → permission (atomic security: state In Review × approve × role Approver → allowed) → In Review → Approved; entry behaviour sets the approval date → signal *Document approved*.
4. **Veeva, scheduled expiry.** Time trigger (after 2 years in Effective) → Effective → Expired directly; no permission check.
5. **ServiceNow incident, Resolve.** UI action calls `resolve()`; the UI action's condition is a rule guard; In Progress → Resolved → signal *Incident resolved* → subscription sends the caller notification.

### 13.6 Profiles (URS-PM-015)
- **Process** (base): Permission «permits» (outcomes allowed, forbidden), Rule (`via`), Subscription, Channel, the workflow state machine (Started, Running, Completed with outcome, Cancelled, Error).
- **Platform profiles** extend Process only; no profile extends another. They may add stereotypes and tagged values, add permission outcomes, replace the combination rule, add workflow states and add checks. They may not change what a core construct means. Two stereotypes from different profiles on one element are an error.

### 13.7 Mappings (URS-PM-016)
Presentation settings (styles, `styleBy`, legend, annotations, `annotate`, `showOwners`, `matrix`, `transitions`, `statesAs`, `direction`, `roleLanes`, `view`) are not part of the model.

**Veeva profile ← lifecycle type**
| Lifecycle construct | Canonical | Stereotype / tagged values |
|---------------------|-----------|----------------------------|
| `object` | Object | «Veeva Object» `apiName` |
| `states[]` | State in one region *Lifecycle* | «Veeva State» `stateType` |
| `stateType: initial` | Initial pseudostate → that state | — |
| `stages[]` | (tagged value on states) | «Veeva State» `stage` |
| `entryCriteria`, `gate.criteria` | Rule guarding every transition into the state | Rule `via: entry criteria` |
| `gate.fields` | Rule guarding every transition into the state | Rule `via: required fields`, `fields` |
| `entryActions` | State entry behaviour | — |
| `security` | Permission State × read/edit × Role | «Veeva Atomic Security» |
| `records[]` | Dependency «create» to the child Object; entry behaviour calls its create operation | «Veeva Child Record» `fields` |
| `states[].to[]` (user action) | Operation + transition triggered by its call | «Veeva User Action» `label` |
| `by: job`, `after` | Time trigger (direct path) | «Veeva Job» `after` |
| `sharedActions[]` | One operation with transitions from each source state | «Veeva User Action» |
| `workflows[]` | Workflow | «Veeva Workflow» |
| `start` (user / entry / job) | Operation call / subscription to *entered state* / time trigger | — |
| step `start`, `end` | Initial node, activity final node | — |
| step `task` | Task in the owner's partition | «Veeva Task» `fields`, `due`, `completion`, `signature` |
| `verdicts[]` | Task outcomes: control flows guarded by the outcome | «Veeva Verdict» `signature`, `reasons`, `comment` |
| step `decision` | Decision node | — |
| step `notification` | Send-signal task | «Veeva Notification» `recipients` |
| step `system` | Task calling a field-update operation | «Veeva System Action» `fields` |
| step `stateChange` | Task calling the lifecycle operation that moves to `target` | — |
| step `parallel`, `join` | Fork node, join node | — |
| `owner`, `roles` | Role (activity partition) | — |
| `rules[]`, `rules` on gates and steps | Rule (`via` as authored); a gate's referenced rules join its entry guard | — |
| `signals[]` (`on`, `to`, `channel`) | Signal published by the entry behaviour of state `on`; one subscription per subscriber, consumer workflow, operation, handler or system | — |

**SAP profile ← sap type**
| SAP construct | Canonical | Stereotype / tagged values |
|---------------|-----------|----------------------------|
| `object`, `profile` | Object | «SAP Object» `objectType`, `statusProfile` |
| `systemStatuses[]` | States of region *System status*, first one initial | «SAP System Status» `code` |
| numbered `userStatuses[]` | States of region *User status* | «SAP User Status» `number`, `low`, `high` |
| `initial` | Initial pseudostate → that state | — |
| `low`..`high` | Transitions to each numbered status in range, triggered by calls to the set-status operation | — |
| flags (no number) | One two-state region each (set / not set) | «SAP User Status» flag |
| `system` | Tagged value constraining placement | `usedIn` |
| `auth` | Permission (any state) × set-status(code) × Role (authorization key holders) | «SAP Authorization Key» |
| `transactions[]` | Operation | «SAP Business Transaction» `tcodes` |
| `transactions[].sets` | Transitions in region *System status* triggered by the operation | — |
| `control` | Permission State × Operation → allowed / warning / forbidden | «SAP Transaction Control»; combination: at least one allows, none forbids |
| `setBy`, `deletedBy` | Transitions in the user-status or flag region triggered by the operation | — |
| `workflows[]` | Workflow | «SAP Flexible Workflow» |
| `trigger.status`, `event` | Subscription to the signal *status set* (channel: local event linkage) | — |
| `conditions` (start, step) | Rules | Rule `via: workflow condition` |
| steps | Tasks in the recipients' partition | «SAP Workflow Step» `deadline`, `optional`, `tcodes` (agent determination as tagged value) |
| `rework` | Rework task and control flow back per `repeat` / `continue` / `restart` | «SAP Rework» |
| `released`, `rejected` | Final task calling the set-status operation | — |
| `releaseStrategies[]` | Workflow | «SAP Release Strategy» |
| release `conditions` | Rule | Rule `via: classification` |
| release `codes[]`, `prerequisites` | Tasks; control flows and join nodes from prerequisites | «SAP Release Code» `code`, `indicator`, `reject` |
| `reject` on a code | Flow guarded Reject to a Requester rework task, back to a merge after the start | «SAP Rework» |
| `documents[]` | Objects | «SAP Document» `kind` |
| `documents[].from` | Dependency «derive» from each preceding document | — |
| `documents[].status` | Entry behaviour of that state calling the document's create operation | — |
| leading document without `status` | Its own state machine: a user's save operation moves it to *saved*, whose entry publishes *created* | — |
| MDG change request (process type, `profile: sap`; URS-TYP-028) | Object, its statuses one region, its actions operations, the rule-based workflow an activity, BRF+ decision tables rules | «SAP MDG Change Request» `crType`, `entity`; «SAP MDG Status» `code`; «SAP MDG Action» `code`; «SAP MDG Workflow» `template`; «SAP MDG Step» `step`, `agent` |
| `rules[]`, `rules` on workflows, steps and release strategies | Rule (`via` as authored); joins the conditions that reference it | — |
| `signals[]` (`on`, `to`, `channel`) | Signal published by the entry behaviour of status `on` (a flag's *set* state); one subscription per subscriber | — |

**ServiceNow profile** (no type yet; for the generic `process` type and a future type)
| ServiceNow | Canonical | Stereotype |
|------------|-----------|------------|
| Table record (incident, change) | Object | «ServiceNow Record» |
| `state` field values | States of one region | «ServiceNow State» |
| UI action | Operation; its condition is a rule guard; role restrictions are permissions | «ServiceNow UI Action» |
| Business rule | Rule; a change trigger when it reacts to field changes | Rule `via: business rule` |
| Flow (Flow Designer) | Workflow | «ServiceNow Flow» |
| Event (`gs.eventQueue`), notification | Signal; subscription with channel *local* | — |

### 13.8 BPMN mapping (drawing and one-way export; D-003, URS-PM-018)
| Canonical | BPMN 2.0 |
|-----------|----------|
| Activity (workflow) | Process |
| ActivityPartition (role) | Lane |
| Task calling an operation / needing a person | Service task / user task |
| SendSignalAction | Intermediate throw signal event |
| Subscription starting a workflow | Signal start event |
| DecisionNode / MergeNode | Exclusive gateway |
| ForkNode / JoinNode | Parallel gateway |
| InitialNode / ActivityFinalNode | Start event / end event |
| Time trigger on a step (deadline) | Boundary timer event |

Export is one way: states, permissions and object relations have no BPMN equivalent and are left out; BPMN edited elsewhere is not read back.

**As built.** `process/bpmn.ts` writes one pool per workflow, a lane per role (plus one for nodes without a role), and diagram interchange so modellers can draw it: column by longest path from the start, row by lane, flows that go back routed under the nodes. A type offers it through `exports.bpmn` (URS-EXT-011); `exportDiagram` runs it only on sources without errors, and the API (`POST /v1/export/bpmn`) and the web toolbar call the same function.

### 13.9 Validation semantics (URS-PM-017)
Workflows are checked as token flows (BPMN 2.0 execution semantics), never shown to authors:
- **Dead join**: a join some of whose incoming flows can never carry a token in the same run (e.g. behind an exclusive decision).
- **Unreachable** task, state or final node: no token or trigger can reach it.
- **No completion**: a workflow with no path from its initial node to a final node.
- **Silent trigger**: a transition whose trigger is never raised (no caller of the operation, no publisher of the signal).
- **Never permitted**: an operation forbidden, or not allowed, in every reachable combination of states.
- **Orphan subscription**: a subscription to a signal nobody publishes.

Diagnostics are reported in the platform's terms through the profile (e.g. "release code Q1 waits for F1, which can never release").

### 13.10 Plan
1. ✔ Library `core/src/diagrams/process/`: model types (the allowlist), profile registry, permission evaluation, token checks, shared drawing helpers (URS-PM-019).
2. ✔ Map the lifecycle and sap types onto it and run its checks; README images and the quality baseline unchanged.
3. ✔ Signals, subscriptions, channels and rules drawn in both types (URS-TYP-029), from one helper, `process/events.ts`.
4. SAP follow-ons: ✔ rejection (URS-TYP-025), ✔ transaction codes (URS-TYP-026), ✔ charts without a status profile (URS-TYP-027); MDG (URS-TYP-028) with step 5.
5. ✔ Generic `process` type (PM-020), in `diagrams/process/type/`; ✔ BPMN export (PM-018); ✔ MDG (TYP-028) as a `process` example in the `sap` profile; pipeline stage (PM-021) when a second consumer appears.

## 14. Workspace and documents (URS-WS-001..043, D-006..D-008)

### 14.1 Shape
The web app gains a workspace of files and folders, kept in the browser (D-006). A file has a **kind**: diagram, Markdown, CSV or text (URS-WS-010). The kind decides what Source edits and what Preview shows; nothing branches on diagram type. Every save is a **version**, kept forever. Any two texts can be **compared**; Markdown, CSV and diagrams also compare in their own form.

```
packages/
  documents/src/        pure TypeScript, no DOM, no Node built-ins, no dependencies (D-007)
    markdown/           block.ts, inline.ts, entities.ts, ast.ts, gfm/ (table, tasklist, strike, autolink, footnote),
                        extras/ (alerts, frontmatter, toc, math → tex.ts), highlight/ (tokenizers), html.ts (test serialiser only)
    csv/                parse.ts (RFC 4180, separator detection), types.ts
    diff/               lines.ts (Myers O(ND)), words.ts, blocks.ts (Markdown), table.ts (CSV)
    zip/                write.ts (deflate-raw through CompressionStream, CRC-32)
  core/src/diff/        ir.ts: Graph IR comparison by element id (URS-WS-035); pure, type-agnostic
  web/src/workspace/    store.ts (IndexedDB), tree.ts (pure operations), kinds.ts, FilesPane.tsx, ContextMenu.tsx,
                        History.tsx; viewers/ (Markdown.tsx, CsvTable.tsx); compare/ (ComparePane.tsx, TextDiff.tsx,
                        MarkdownDiff.tsx, CsvDiff.tsx, DiagramDiff.tsx)
```

### 14.2 Storage (D-006)
One IndexedDB database, `jtd-workspace`, behind a `Store` interface (so a server or disk backend can replace it):

| Store | Key | Holds |
|-------|-----|-------|
| `nodes` | `id` | `{ id, parent, name, kind: 'folder' \| 'file', created, modified, trashed? }` |
| `versions` | `[file, n]` | `{ file, n, at, hash, size }`, one per save, never deleted except with the trash |
| `blobs` | `hash` (SHA-256) | the text; identical contents stored once |
| `drafts` | `file` | unsaved edits, so they survive switching files and reloads (URS-WS-004) |

A file's current content is its latest version. Restore writes the old content as version n+1. Rename and move change only `nodes`, so history follows (URS-WS-022). Tree operations (`tree.ts`) are pure functions over the node list: create, rename, move, duplicate, delete-to-trash, path and uniqueness checks, unit-tested without a browser. `navigator.storage.persist()` is asked once; a `QuotaExceededError` is reported and the draft kept (URS-WS-007). The first run imports the stored editor session as `Untitled.json` (URS-WS-006).

**As built (step 2).** `workspace/kv.ts` holds the five tables behind a small key-value interface (`indexedKv` in the app, `memoryKv` in tests); `workspace/store.ts` adds versions, drafts and the trash on top. Texts are keyed by a 64-bit FNV-1a hash, since `crypto.subtle` is missing on plain-HTTP internal hosts (D-001); a collision is caught by comparing the stored text. Node ids are time-plus-random strings for the same reason. `.zip` export lives in `packages/documents` with its own UTF-8 encoder and takes the deflate function from the caller, so the package stays free of platform APIs; the browser passes one built on `CompressionStream`. The release bundle and Docker image carry `packages/documents` so the lockfile's workspace stays whole.

### 14.3 Panes and kinds
`PANES` becomes Files, AI, Source, Preview, Compare. Compare is hidden until a comparison runs. A text file adds an *automatic* hide of Preview, kept apart from the user's own `hidden` list so closing the text file restores exactly what the user chose (URS-WS-011). Kinds: `.json`, `.yaml`, `.yml`, `.xml` are diagrams when their content names a registered `type` (else text); `.md`, `.markdown` Markdown; `.csv`, `.tsv` CSV; anything else text. Diagrams edit as JSON with the existing schema tooling; other kinds edit as plain text in the same editor. The context menu is one component (`role="menu"`) opened by right-click, Shift+F10 or the menu key, positioned inside the viewport, closed by Escape or a click outside; the tree follows the ARIA tree pattern (arrow keys, Enter, F2 rename, Delete).

Docking (URS-WEB-024): the layout is a list of columns, each a list of panes with their heights, plus the hidden list. `dock(pane, target, side)` takes the pane out (closing its column if it was alone) and puts it beside the target as a new column (left, right) or above or below it in the target's column (top, bottom), halving the target's space; `nudge` is the keyboard form. `Panes` places every visible pane absolutely, in percent of one container, so React only reorders siblings when a pane moves and nothing it holds remounts. A layout saved as one width per pane is upgraded to one column per pane.

### 14.4 Markdown (URS-WS-040..042)
The parser follows the CommonMark algorithm: a block phase (container blocks by line, leaf blocks, link reference definitions) then an inline phase (delimiter stack for emphasis, brackets for links and images, backslash escapes, entities, code spans, autolinks, raw HTML). GFM extensions plug in at the points the GFM spec defines. The output is an AST. `html.ts` serialises it exactly as the specs expect; it runs only in tests, against the CommonMark 0.31.2 and GFM example files (vendored as JSON, URS-WS-040). The app renders the AST to React elements, so raw HTML never reaches `innerHTML`: inline HTML is re-parsed into the allowed elements (URS-WS-042) and anything else is shown as text. Extras: GitHub alerts (a blockquote whose first line is `[!KIND]`), heading slugs as GitHub makes them, a table of contents from the headings, YAML front matter shown as a table, code highlighting by small hand-written tokenizers (JavaScript/TypeScript, JSON, YAML, XML/HTML, CSS, shell, Python, SQL), math from a TeX subset (`\frac`, `\sqrt`, sub/superscripts, Greek, operators, `\left…\right`, matrices) to MathML Core, which browsers draw natively. A ```` ```jtd ```` fence renders through `render()` and the sanitised inline SVG path the Preview already uses.

**As built.** `block.ts` and `inline.ts` follow commonmark.js closely (linked sibling nodes, a delimiter stack, a bracket stack, line-number based list tightness), which is why both spec suites pass whole. GFM tables start from a paragraph's last line when the next line is a delimiter row with as many cells; footnote definitions are containers like list items and are numbered by first reference; extended autolinks are found in text after inline parsing. Extras (`extras: true`) add `$`/`$$` math, front matter, `[[toc]]` and alerts, and are off for the spec suites so they cannot change them. The web viewer builds React elements from the tree; inline HTML tags are paired across nodes, with an open `<script>` silencing what follows until it closes.

### 14.5 CSV (URS-WS-012)
A single-pass state machine over characters (field, quoted field, quote-in-quoted) gives rows of strings and a list of problems with line numbers. The separator is the one of comma, semicolon or tab that gives the most consistent field count over the first lines. The table draws only the rows in view (fixed row height, a spacer for the rest).

### 14.6 Comparison (URS-WS-030..035)
`diff/lines.ts` is Myers' O(ND) algorithm with the linear-space refinement, after trimming the common head and tail. Changed lines pair up and are diffed again by word. Markdown compares its block lists (paragraphs, headings, items, table rows, code blocks) with the same algorithm over block fingerprints, then marks the rendered blocks. CSV matches rows by the chosen key column (or position) and compares cells. A diagram (D-008) compiles both versions; `core/src/diff/ir.ts` matches nodes, edges, containers and bands by id and reports added, removed and changed (label, sub, style, lane, phase, from/to), with each change's source pointer. The Compare pane draws both versions with the existing renderer, adding a `data-diff` mark per element that the stylesheet colours, and keeps pan and zoom in step.

As built (WS-030..034): the engine is `diff/myers.ts`; before running it, items with no match on the other side are set aside (they can never be kept), which makes wholesale rewrites cheap, and a work budget bounds pathological inputs (past it, a range is reported as removed then added). `lines.ts` turns the script into display rows, `fold` keeps three rows of context, `words.ts` marks changed words, merging a lone space between two changes. `blocks.ts` treats a list item as one block unless it holds more than paragraphs. In the web app a comparison is two sides, each a file id and optionally a version number (the current text otherwise), so it survives renames and follows typing; `compare/ComparePane.tsx` reads the texts and offers Text always, plus Rendered (Markdown) or Table (CSV) when both sides are of that kind. The Compare pane is a fifth pane, hidden for now (`auto`) while there is no comparison.

As built (WS-035): `core/src/diff/ir.ts` matches nodes, containers, lanes, phases and their groups by id, and links by their ends (the n-th link from A to B) since generated link ids count positions. It compares every field but `id`, `src`, `quote` and `order`, plus the diagram-wide ones (title, direction, legend, title block, timeline). It returns the changes in words and a mark per SVG element id (`n-…`, `e-…`, URS-RN-005) for each side. `DiagramDiff` renders both versions with the existing renderer; `Preview` sets `data-diff` from the marks, takes a held pan and zoom so the two move together, and reports its fit so both show at the smaller scale.

### 14.6a Excel and PDF (URS-WS-045, WS-046)
`documents/src/xlsx/write.ts` writes SpreadsheetML parts into the existing `.zip` writer: inline strings, numbers as numbers, five cell styles (header, thousands, percent). `documents/src/pdf/` holds a PDF writer (`write.ts`: pages, the standard 14 fonts in WinAnsiEncoding, colours, `ExtGState` opacity, URI links; y-down coordinates by one flip per page, text un-flipped by its text matrix), SVG path conversion (`path.ts`: all commands, quadratics raised, arcs split into cubics, end directions for arrowheads) and a typesetter (`flow.ts`: wrapped styled runs, code, rules, tables with repeated headers, scaled graphics, page numbers) whose text widths come from the caller. In the web app `export/svgPdf.ts` walks the renderer's SVG (groups, transforms, inherited presentation attributes, markers) onto a page, and `export/filePdf.ts` turns each kind of file into pages; Helvetica is metric-compatible with the Liberation Sans the layout measured with, so text sits where it did on screen.

### 14.7 Plan
1. URS §3.13 and this section (this change).
2. Workspace: store, tree, Files pane, context menu, import, `.zip` export, Ctrl+S, first run (WS-001..007).
3. Kinds, text and CSV (WS-010..013).
4. Markdown engine and viewer (WS-040..042).
5. Versions and history (WS-020..022).
6. Diff engine and Compare pane: text, Markdown, CSV (WS-030..034).
7. Diagram comparison (WS-035).

## 14a. Diagram data in Excel (URS-WS-047..054, API-020, D-010)

A diagram's data goes out to a workbook and comes back through its type's authoring schema; nothing names a type.

```
documents/src/zip/read.ts       zip reader: central directory, stored and deflated entries (inflate injected, bounded)
documents/src/xml/parse.ts      small XML reader: no DTDs, five entities, character references
documents/src/xlsx/read.ts      workbook reader: shared/inline strings, numbers, booleans, dates by number format, cached formula values
documents/src/xlsx/workbook.ts  multi-sheet writer: styled frozen filtered header, text and date columns, list validations, header prompts, read-only shading, hidden/protected sheets
core/src/workbook/layout.ts     schema → sheets: Diagram (vertical), a sheet per list of objects, child sheets (parents' keys first), trees (Parent column), dotted nested objects (two levels), lists, maps, JSON
core/src/workbook/cells.ts      a codec per column kind, both ways
core/src/workbook/rows.ts       every item by sheet: source pointer, enclosing items' keys or positions, tree parent
core/src/workbook/export.ts     default selection, sheets with drop-downs, calculated columns, Lists and About sheets
core/src/workbook/import.ts     rows → items: match by key, else the hidden source pointer, else new; keep/remove policies; problems by cell
core/src/workbook/patch.ts      minimal JSON Pointer patches, so the web app writes into the source text keeping its formatting
web/src/workbook/               export and import dialogs, browser (de)compression, patches applied with jsonc-parser
api/src/routes/workbook.ts      POST /v1/workbook, /v1/workbook/import (zlib)
```

**Layout.** A list of objects is a sheet. Its key is `id`, else a required `code` or `name`. A list whose items hold a list of the same `$ref` (Gantt tasks, composite states) is one sheet with a `Parent` column, in outline order. Lists inside items are sheets of their own named after the owner's items ("Steps – verdicts"), their first columns the enclosing items' keys (or positions when they have none). Nested objects become dotted columns two levels down; deeper, maps of objects and unions are JSON. Categories and references come from the schema's `$comment` hints, so the dialog groups fields as the details pane does and references get drop-downs: a range over the target sheet's key column when one sheet holds that list, else a static list on the hidden Lists sheet.

**Calculated columns** are the drawing's own table cells (`IRNode.cells`, by `src`), so any type whose IR has a table gets them, as Gantt does. **About** (very hidden, protected) records the format, type, file, time, a fingerprint of the source (FNV-1a) and which sheet holds which list pattern, so a renamed sheet is still found.

**Import** clones the current document and works sheet by sheet, enclosing lists first. Each row finds its owner by the ancestor columns, then its item by key, else by the hidden `_source` pointer (which also lets a row move to another owner), else a new item. The policies: a missing column (or sheet) keeps or removes its fields; a missing row keeps its item in its old place or removes it. A blank cell removes the field, refused for required ones. Values that do not decode are problems by cell and are not written; the diagram's own diagnostics after the import are mapped to cells through `cellOf`. The web app shows the diagram diff (§14), counts per sheet and the problems before **Apply**, saves a version first, then writes `patches(old, new)` into the text by pointer.

## 15. Direct editing, an isolated experiment (URS-WEB-025..031, EXT-012, D-009)

Editing from the diagram writes to the source text, which stays the single truth; nothing else holds diagram state. All of it is in `packages/web/src/edit/`:

```
edit/index.ts        public surface (useEdit) and the removal recipe
edit/useEdit.tsx     selection, connect mode, placing, drafts, delete; returns the toolbar, the drawing's props and the details pane
edit/EditBar.tsx     Connect, Delete, Details, and the palette of the type's additions (drag or click-and-place)
edit/DetailsPane.tsx a field per property the schema allows at the element's source pointer, in categories; tried as typing pauses
edit/schema.ts       schema at a JSON Pointer (properties, items, local $ref, allOf, anyOf/oneOf), field kinds, categories
edit/drafts.ts       drafts: fresh ids, placing in the source (and in the band dropped in), connecting with drafts among the ends
edit/Drafts.tsx      drafts drawn over the diagram, with Apply and discard
edit/ghost.ts        a draft's shape, cut from a drawing of the diagram with it
edit/source.ts       set, remove and append by pointer with jsonc-parser (formatting kept), fresh ids
edit/edit.css
```

The details pane is type-agnostic: a clicked element's IR `src` pointer leads to its value in the parsed source and, through the type's authoring schema, to its properties. Text, number, choice (enums), yes/no, colour (hex patterns), comma-separated lists, nested groups (two levels; deeper as JSON) and JSON for anything else; arrays of objects (connections, nested items) are summarised, since they are elements of their own. Ids are read-only, since references to them live elsewhere.

The toolbar needs to know what a type can add and how two of its elements connect. That is type-specific, so it lives in each type's folder as optional `edit` assets (`diagrams/<type>/edit.ts`: flowchart, state, orgchart, gantt). Each addition is a `SourceEdit` (a pointer and a value, appended or set) made from a fresh id and the model, with an optional `available(model)` (e.g. one initial state per region); `connect(model, from, to)` returns the edit or undefined. `connect` gets each end's IR id and source pointer, so types whose drawn ids differ from model ids (lifecycle pills, SAP and process nodes) still find the model elements. Every built-in type has assets; only things that draw on their own are offered.

Writes from the details pane are guarded: the value must fit the property's schema (`problem` in `schema.ts`: type, choices, pattern, bounds, lengths, items), and the changed source must compile without an error that was not there before; otherwise the field keeps the value and shows why, and the source is untouched. References are marked in the schemas with `$comment: "ref:<collection>[,<collection>][#<key>]"` (standard JSON Schema; validators ignore it), set by `ref(description, to)` in `schema/fragments.ts`; `targets()` collects the candidates from the document at any depth.

**Categories** (URS-WEB-028) are schema hints too: the `$comment` tag `group:<id>`, set by `inGroup(group, schema)`; the categories and their order are `PROPERTY_GROUPS` in `schema/fragments.ts`, and untagged properties are General. Shared fragments carry theirs (`style` Appearance, `quote` and `annotation` Notes and sources), so a type only tags what is its own: lanes, phases, order and line sides as Placement, outgoing connections as Connections, dates as Schedule. `$comment` holds space-separated `key:value` tags, e.g. `ref:lanes group:placement`; a test checks every tag in every schema is known. Text fields try their value once typing pauses for 0.8 s (URS-WEB-029); while the changed source is drawn, the last diagram stands in so the field keeps its focus.

**Dragging and drafts** (URS-WEB-030, WEB-031). Preview offers generic hooks, with no knowledge of editing: elements of given kinds can be dragged (the element follows the pointer by its `translate`, is put back on release, and `onDrop` gets what it was dropped on, how far it moved and everything under the pointer); an `overlay` layer in drawing coordinates; `onClickAt` with the point and everything under it; and HTML drops of one data type. The edit module uses them: a node dropped on a node is `connect`; a palette shape dropped or click-placed becomes a draft, drawn in the overlay as its own node cut from a drawing of the diagram with it (`ghost.ts`), with the id `draft-<key>` so the drawing treats it as an element. A draft is not in the source. Applying it writes the type's addition, then `settle`s it in the lanes, phases or columns it sits in: for each such band (an IR partition with a source pointer such as `/lanes/1` or `/states/2`), every placement reference of the new element (category `placement`) that may point into that collection takes the band's key. Connecting with a draft among the ends writes it first, then the connection, as one change.

Wiring: `App.tsx` calls `useEdit` once and places `edit.bar` above the drawing, spreads `edit.preview` onto the drawing and puts `edit.pane` in the `details` pane (stacked under Preview, hidden until asked for); the click handler gives `edit.pick` first refusal (connect mode, drafts). Each place is marked "Direct editing". Preview only gained generic props (`mode`, `drag`, `overlay`, `onClickAt`, `dropType`/`onDropData`), which do nothing when not given.

**To remove the experiment:** delete `packages/web/src/edit/` and `packages/web/test/edit.test.ts`, `e2e/edit.spec.ts`; remove the lines marked "Direct editing" in `App.tsx`; remove `details` from `PANES`, `DEFAULT_LAYOUT`, `withDetails` (layout.ts) and `PANE_LABELS` (Toolbar.tsx). Optionally remove `diagrams/*/edit.ts`, the `edit` entries in the types, `EditAssets`/`SourceEdit` in `registry/diagram-type.ts` and `core/test/edit-assets.test.ts`; nothing else uses them.
