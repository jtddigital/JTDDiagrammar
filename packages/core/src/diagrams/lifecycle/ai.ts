import type { AiAssets } from '../../registry/diagram-type.ts';
import { authoring } from './authoring.ts';
import {
  COMPLETIONS,
  STATE_TYPES,
  STEP_KINDS,
  TRIGGERS,
  type LcAction,
  type LcLink,
  type LcSharedAction,
  type LcStage,
  type LcState,
  type LcStep,
  type LcVerdict,
  type LcWorkflow,
  type Lifecycle,
} from './model.ts';

const str = { type: 'string' } as const;
const strs = { type: 'array', items: str } as const;
const bool = { type: 'boolean' } as const;
const quote = { type: 'string', description: 'Short verbatim excerpt from the material supporting this item; empty if none.' } as const;
/**
 * Every property is required: an empty value ("", [], false, "none") means "not set". Optional
 * properties each roughly double part of the grammar structured outputs compile, and a schema can be
 * refused (HTTP 400) as too complex well before the 24-optional limit (URS-AI-004).
 */
const obj = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties }) as const;
const by = { type: 'string', enum: ['user', 'job'], description: '"job" when a scheduled job makes the change.' } as const;
const desc = (description: string) => ({ type: 'string', description }) as const;

/** Flat for generation (URS-AI-004): steps name their workflow; connections, verdicts and user actions are from/to lists. */
const schema = obj({
  title: str,
  display: obj({
    direction: { type: 'string', enum: ['LR', 'TB'], description: 'Flow direction; "LR" unless asked otherwise.' },
    statesAs: { type: 'string', enum: ['columns', 'rows'], description: 'States as columns (default) or rows.' },
    view: { type: 'string', enum: ['detailed', 'summary'], description: '"summary": states and transitions only.' },
    roleLanes: { type: 'boolean', description: 'Split each workflow into one band per role (step owner).' },
    legend: { type: 'boolean', description: 'Show the legend; true unless asked otherwise.' },
  }),
  stages: { type: 'array', description: 'Lifecycle stage groups, each over adjacent states.', items: obj({ id: str, label: str, states: strs }) },
  states: {
    type: 'array',
    description: 'Object states in lifecycle order.',
    items: obj({
      id: str,
      label: str,
      stateType: { type: 'string', enum: STATE_TYPES },
      gateFields: { ...strs, description: 'Fields that must be complete to enter the state; empty if none.' },
      gateCriteria: { ...strs, description: 'Entry criteria that must hold to enter the state; empty if none.' },
      entryActions: strs,
      records: { type: 'array', description: 'Child records made in this state.', items: obj({ record: desc('Object of the child record.'), fields: { ...strs, description: 'Starting values as "Field = value".' }, quote }) },
      quote,
    }),
  },
  workflows: {
    type: 'array',
    items: obj({
      id: str,
      label: str,
      startState: desc('State the workflow is started in; empty if the material does not say.'),
      startAction: desc('User action that starts it; empty if none.'),
      startBy: { type: 'string', enum: TRIGGERS, description: 'What starts it: a "user" action, "entry" into the state, or a scheduled "job".' },
      roles: { ...strs, description: 'With roleLanes: role bands in order; owners not listed follow. Empty for order of appearance.' },
    }),
  },
  steps: {
    type: 'array',
    items: obj({
      id: str,
      workflow: desc('Workflow id.'),
      kind: { type: 'string', enum: STEP_KINDS },
      label: desc('Empty for start, end, state changes and parallel bars to use the defaults.'),
      owner: desc('Role or group performing a task, or receiving a notification; empty if none.'),
      state: desc('State the record is in during the step; empty for state changes.'),
      target: desc('State changes only: the new state; empty otherwise.'),
      fields: { type: 'array', items: str, description: 'Task: fields to complete. System action: fields set, as "Field = value". Empty if none.' },
      signature: { type: 'boolean', description: 'Task needs an eSignature.' },
      due: desc('Task: time allowed, e.g. "5d"; empty if not stated.'),
      completion: { type: 'string', enum: [...COMPLETIONS, 'none'], description: 'Task with several participants; "none" otherwise.' },
      quote,
    }),
  },
  connections: { type: 'array', items: obj({ from: str, to: str, label: desc('Text on the connection, e.g. a decision outcome; empty if none.'), quote }) },
  verdicts: { type: 'array', description: 'Task outcomes, each leading to a step.', items: obj({ task: str, name: str, to: str, signature: bool, reasons: strs, comment: bool, quote }) },
  userActions: { type: 'array', items: obj({ from: str, to: str, label: desc('Action name.'), by, after: desc('For a job: when, e.g. "2 years"; empty otherwise.'), quote }) },
  sharedActions: {
    type: 'array',
    description: 'One user action available in several states, e.g. Cancel.',
    items: obj({ to: str, label: str, from: { ...strs, description: 'Source states; empty for every active state.' }, except: strs, quote }),
  },
});

type GLink = { from: string; to: string; label?: string; quote?: string };
type Display = Required<Pick<Lifecycle, 'direction' | 'statesAs' | 'view' | 'roleLanes' | 'legend'>>;
const DISPLAY: Display = { direction: 'LR', statesAs: 'columns', view: 'detailed', roleLanes: false, legend: true };
interface G {
  title: string;
  display: Display;
  stages: LcStage[];
  states: {
    id: string;
    label: string;
    stateType: LcState['stateType'];
    gateFields?: string[];
    gateCriteria?: string[];
    entryActions?: string[];
    records?: { record: string; fields?: string[]; quote?: string }[];
    quote?: string;
  }[];
  workflows: { id: string; label: string; startState: string; startAction: string; startBy: NonNullable<LcWorkflow['start']>['by']; roles: string[] }[];
  steps: (Omit<LcStep, 'to' | 'verdicts' | 'order' | 'style' | 'completion'> & { workflow: string; completion?: LcStep['completion'] | 'none' })[];
  connections: GLink[];
  verdicts: (Omit<LcVerdict, 'step' | 'labels' | 'exitSide' | 'entrySide' | 'main' | 'id' | 'style'> & { task: string; to: string })[];
  userActions: (GLink & Pick<LcAction, 'by' | 'after'>)[];
  sharedActions: { to: string; label: string; from?: string[]; except?: string[]; quote?: string }[];
}

const text = <K extends string>(k: K, v: string | undefined) => (v ? ({ [k]: v } as Record<K, string>) : {});
const list = <K extends string, T>(k: K, v: T[] | undefined) => (v?.length ? ({ [k]: v } as Record<K, T[]>) : {});

const guide = `Diagram type: lifecycle (an object lifecycle, e.g. a Veeva Vault object).
- "states" are the object's lifecycle states in order. Exactly one has stateType "initial"; end states are "final"; a cancelled or withdrawn end state is "cancelled"; the rest "steady". A state's gate is what must hold to enter it: "gateFields" for fields that must be complete, "gateCriteria" for entry criteria. Put entry actions on the state they belong to. Child (related) records made in a state go in its "records", not in a workflow.
- "display" sets how the chart is drawn; keep the defaults unless asked. "roleLanes" splits each workflow into bands by step owner (e.g. Owner, Approver); a workflow's "roles" orders them.
- "stages" group adjacent states into lifecycle stages; omit if the material names none.
- "workflows" are the named workflows; each step belongs to one. Set "startState" (and "startAction", "startBy") when the material says which state, and which user action, entry into the state or scheduled job, starts it.
- Step kinds: "start" and "end"; "task" for work by a person or group (set "owner" to the role or group; "fields" for fields they complete; "signature", "due", "completion" when stated); "system" for automated actions such as setting field values (list them in "fields" as "Field = value"); "decision" only for a choice no task verdict makes; "notification" (owner = recipients); "stateChange" when the workflow moves the record to another state (set "target"; leave "state" and "label" empty); "parallel" and "join" where branches split and meet.
- Every step except a state change has the "state" the record is in while it happens.
- "verdicts" are a task's outcomes, each leading to the next step (e.g. Approve, Reject); prefer them to a decision after a task. "connections" link the other steps in order.
- "userActions" are state changes users (or scheduled jobs, by "job") make outside workflows, labelled with the action name. Use "sharedActions" for one action available in many states, such as Cancel.
- Where the material supports an item directly, set "quote" to a short verbatim excerpt (at most 20 words). Use "" , [], false or "none" for anything not stated.`;

const examples = [
  {
    input:
      'A deviation starts in Draft; the owner submits it, which starts the investigation workflow and moves it to In Investigation. QA investigates and approves (eSignature) or rejects it back to Draft. Approval closes it, which needs the Root cause field complete, and opens a CAPA. Users can cancel an open deviation.',
    output: {
      title: 'Deviation lifecycle',
      display: { direction: 'LR', statesAs: 'columns', view: 'detailed', roleLanes: false, legend: true },
      stages: [],
      states: [
        { id: 'draft', label: 'Draft', stateType: 'initial', gateFields: [], gateCriteria: [], entryActions: [], records: [], quote: '' },
        { id: 'investigation', label: 'In Investigation', stateType: 'steady', gateFields: [], gateCriteria: [], entryActions: [], records: [], quote: '' },
        { id: 'closed', label: 'Closed', stateType: 'final', gateFields: ['Root cause'], gateCriteria: [], entryActions: [], records: [{ record: 'CAPA', fields: [], quote: 'opens a CAPA' }], quote: '' },
        { id: 'cancelled', label: 'Cancelled', stateType: 'cancelled', gateFields: [], gateCriteria: [], entryActions: [], records: [], quote: '' },
      ],
      workflows: [{ id: 'handle', label: 'Deviation handling', startState: 'draft', startAction: 'Submit', startBy: 'user', roles: [] }],
      steps: [
        { id: 'start', workflow: 'handle', kind: 'start', label: '', owner: '', state: 'draft', target: '', fields: [], signature: false, due: '', completion: 'none', quote: '' },
        { id: 'submit', workflow: 'handle', kind: 'stateChange', label: '', owner: '', state: '', target: 'investigation', fields: [], signature: false, due: '', completion: 'none', quote: '' },
        { id: 'investigate', workflow: 'handle', kind: 'task', label: 'Investigate', owner: 'QA', state: 'investigation', target: '', fields: [], signature: false, due: '', completion: 'none', quote: '' },
        { id: 'close', workflow: 'handle', kind: 'stateChange', label: '', owner: '', state: '', target: 'closed', fields: [], signature: false, due: '', completion: 'none', quote: '' },
        { id: 'back', workflow: 'handle', kind: 'stateChange', label: '', owner: '', state: '', target: 'draft', fields: [], signature: false, due: '', completion: 'none', quote: '' },
      ],
      connections: [
        { from: 'start', to: 'submit', label: '', quote: '' },
        { from: 'submit', to: 'investigate', label: '', quote: '' },
      ],
      verdicts: [
        { task: 'investigate', name: 'Approve', to: 'close', signature: true, reasons: [], comment: false, quote: '' },
        { task: 'investigate', name: 'Reject', to: 'back', signature: false, reasons: [], comment: false, quote: '' },
      ],
      userActions: [],
      sharedActions: [{ to: 'cancelled', label: 'Cancel', from: [], except: [], quote: '' }],
    },
  },
];

export const lifecycleAi: AiAssets<Lifecycle> = {
  schema,
  guide,
  authoring,
  examples,
  // Steps from unknown workflows, and connections, verdicts or actions from unknown sources, are dropped.
  fromGenerated: (generated) => {
    const g = generated as G;
    const states: LcState[] = g.states.map((s) => {
      const to: LcAction[] = g.userActions
        .filter((a) => a.from === s.id)
        .map((a) => ({ state: a.to, ...text('label', a.label), ...(a.by === 'job' && { by: 'job' as const }), ...text('after', a.after), ...text('quote', a.quote) }));
      return {
        id: s.id,
        label: s.label,
        ...(s.stateType !== 'steady' && { stateType: s.stateType }),
        ...((s.gateFields?.length || s.gateCriteria?.length) && { gate: { ...list('fields', s.gateFields), ...list('criteria', s.gateCriteria) } }),
        ...list('entryActions', s.entryActions),
        ...list('records', s.records?.map((r) => ({ record: r.record, ...list('fields', r.fields), ...text('quote', r.quote) }))),
        ...text('quote', s.quote),
        ...(to.length && { to }),
      };
    });
    const workflows: LcWorkflow[] = g.workflows.map((w) => ({
      id: w.id,
      label: w.label,
      ...list('roles', w.roles),
      ...(w.startState && { start: { state: w.startState, ...text('action', w.startAction), ...(w.startBy && w.startBy !== 'user' && { by: w.startBy }) } }),
      steps: g.steps
        .filter((s) => s.workflow === w.id)
        .map(({ workflow: _w, label, owner, state, target, due, quote: q, fields, signature, completion, ...s }) => {
          const to: LcLink[] = g.connections.filter((c) => c.from === s.id).map((c) => ({ step: c.to, ...text('label', c.label), ...text('quote', c.quote) }));
          const verdicts: LcVerdict[] = g.verdicts
            .filter((v) => v.task === s.id)
            .map(({ to: step, name, quote: vq, reasons, signature, comment }) => ({ name, step, ...(signature && { signature }), ...list('reasons', reasons), ...(comment && { comment }), ...text('quote', vq) }));
          return {
            ...s,
            ...text('label', label),
            ...text('owner', owner),
            ...text('state', state),
            ...text('target', target),
            ...list('fields', fields),
            ...(signature && { signature }),
            ...text('due', due),
            ...(completion && completion !== 'none' && { completion }),
            ...text('quote', q),
            ...(to.length && { to }),
            ...(verdicts.length && { verdicts }),
          };
        }),
    }));
    const sharedActions: LcSharedAction[] = g.sharedActions.map((a) => ({ state: a.to, ...text('label', a.label), ...list('from', a.from), ...list('except', a.except), ...text('quote', a.quote) }));
    // Defaults are left out, so the source stays as small as the author would write it.
    const display = Object.fromEntries(Object.entries(g.display).filter(([k, v]) => DISPLAY[k as keyof Display] !== v));
    return {
      version: '1',
      type: 'lifecycle',
      title: g.title,
      ...display,
      ...(g.stages.length && { stages: g.stages }),
      states,
      ...(sharedActions.length && { sharedActions }),
      ...(workflows.length && { workflows }),
    };
  },
};
