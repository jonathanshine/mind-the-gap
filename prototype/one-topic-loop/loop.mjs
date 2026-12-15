#!/usr/bin/env node
// PROTOTYPE — throwaway. Do not merge. Run: node prototype/one-topic-loop/loop.mjs
//
// Question: does the one-topic loop feel right in a terminal agent-skill session,
// what do the learner/profile/plan artifacts look like, and is grounded generation
// plus the "cite only spine resource ids" rule workable in practice?
//
// Shape: LOGIC branch (state transitions + data shape). The shell here is a terminal
// transcript rather than the skill's clickable HTML page, because the interaction
// under test is specifically a terminal agent-skill session. The pure module below
// has no I/O and could be lifted into the real implementation unchanged.

import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

/* ==================== PURE STATE MODULE (no I/O) ==================== */

const DIMENSIONS = ['Correctness', 'Mechanism', 'Example', 'Boundaries'];

const TOPICS = {
  'al-06-asymptotic-complexity': {
    id: 'al-06-asymptotic-complexity',
    concept: 'Asymptotic complexity & growth rates',
    area: 'complexity-ds',
    competency:
      'Explain how to model input size and primitive operations, and use O/Ω/Θ to compare the cost of an endpoint or data-structure operation for a web developer.',
    objectives: [
      'Model input size n and count dominant operations',
      'Apply O/Ω/Θ to best/average/worst case',
      'Compare two approaches by growth rate, not constant factors',
      'Reason about space as well as time',
    ],
    prerequisites: [],
    estimated_size: 'S/M',
    status: 'approved',
    spine_version: 1,
    rubric_version: 1,
    explanation_prompt:
      'In your own words, explain asymptotic complexity for a web developer. Cover: what it is, how/why it works, and a concrete example.',
    probe_prompt:
      'Given this situation: an endpoint loops over n users and for each one does a linear scan over m posts — what happens as both grow, what would you choose instead, and why?',
    rubric: {
      Correctness: { key_points: ['n models input size', 'dominant operation count', 'O/Ω/Θ distinguish bounds'], common_misconception: 'Big-O is exact runtime in milliseconds' },
      Mechanism: { key_points: ['drop constants/lower-order terms', 'worst vs expected case'], common_misconception: 'O(n) means exactly n operations' },
      Example: { key_points: ['concrete web/DS example', 'example matches the bound'], common_misconception: 'Example illustrates a different algorithm' },
      Boundaries: { key_points: ['asymptotic ignores constants', 'small n can invert the ranking', 'space vs time'], common_misconception: 'Asymptotically better is always faster here' },
    },
    resources: [
      { id: 'cs2023-al', title: 'ACM/IEEE CS2023 — Algorithmic Foundations', url: 'https://csed.acm.org/algorithms-and-complexity/', authority_rubric: 'Primary professional curriculum; defines AL-Complexity knowledge unit.' },
      { id: 'mit-6-006-calendar', title: 'MIT OCW 6.006 Spring 2020 calendar', url: 'https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/pages/calendar/', authority_rubric: 'Official university course calendar; introduces performance measures and complexity lecture.' },
      { id: 'sicp-orders-growth', title: 'SICP 2e — Orders of Growth', url: 'https://sarabander.github.io/sicp/html/index.xhtml', authority_rubric: 'Primary textbook by its authors; canonical treatment of orders of growth.' },
    ],
  },
  'al-01-adt-representation': {
    id: 'al-01-adt-representation', concept: 'ADTs & representation independence',
    area: 'complexity-ds', prerequisites: [], estimated_size: 'S', status: 'approved', spine_version: 1, rubric_version: 1,
    explanation_prompt: 'In your own words, explain an ADT for a web developer.',
    probe_prompt: 'Given a dictionary used for sessions, what changes if you swap its representation?',
    rubric: Object.fromEntries(DIMENSIONS.map((d) => [d, { key_points: [], common_misconception: '' }])),
    resources: [
      { id: 'cs2023-al', title: 'ACM/IEEE CS2023 — Algorithmic Foundations', url: 'https://csed.acm.org/algorithms-and-complexity/', authority_rubric: 'Primary curriculum; lists ADTs and representation-linked structures.' },
      { id: 'sicp-orders-growth', title: 'SICP 2e', url: 'https://sarabander.github.io/sicp/html/index.xhtml', authority_rubric: 'Primary textbook; abstraction barriers.' },
    ],
  },
  'al-02-structures-layout': {
    id: 'al-02-structures-layout', concept: 'Arrays, records, linked lists, trees',
    area: 'complexity-ds', prerequisites: ['al-01-adt-representation'], estimated_size: 'M', status: 'approved', spine_version: 1, rubric_version: 1,
    explanation_prompt: 'Explain array vs linked-list layout for a web developer.',
    probe_prompt: 'Given frequent random reads, which representation would you choose and why?',
    rubric: Object.fromEntries(DIMENSIONS.map((d) => [d, { key_points: [], common_misconception: '' }])),
    resources: [
      { id: 'cs2023-al', title: 'ACM/IEEE CS2023 — Algorithmic Foundations', url: 'https://csed.acm.org/algorithms-and-complexity/', authority_rubric: 'Primary curriculum; arrays, linked lists and trees.' },
      { id: 'mit-6-006-calendar', title: 'MIT OCW 6.006 calendar', url: 'https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/pages/calendar/', authority_rubric: 'Official course calendar; data-structures lectures.' },
    ],
  },
  'al-03-hashing-hash-maps': {
    id: 'al-03-hashing-hash-maps', concept: 'Hashing & hash maps',
    area: 'complexity-ds', prerequisites: ['al-01-adt-representation', 'al-02-structures-layout'], estimated_size: 'M', status: 'approved', spine_version: 1, rubric_version: 1,
    explanation_prompt: 'Explain hashing and collision resolution for a web developer.',
    probe_prompt: 'Given a cache keyed by URL, what happens under collisions and growth?',
    rubric: Object.fromEntries(DIMENSIONS.map((d) => [d, { key_points: [], common_misconception: '' }])),
    resources: [
      { id: 'cs2023-al', title: 'ACM/IEEE CS2023 — Algorithmic Foundations', url: 'https://csed.acm.org/algorithms-and-complexity/', authority_rubric: 'Primary curriculum; hash tables and collision resolution.' },
      { id: 'mit-6-006-calendar', title: 'MIT OCW 6.006 calendar', url: 'https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/pages/calendar/', authority_rubric: 'Official course calendar; hashing lecture.' },
    ],
  },
};

const NEED_RANK = { unknown: 0, gap: 1, shaky: 2 };
const SELF_RANK = { suspected_gap: 0, none: 1, think_i_know: 2 };

function isReady(id, profile) {
  return TOPICS[id].prerequisites.every((p) => profile.levels[p] === 'solid');
}

function unlockImpact(id) {
  return Object.values(TOPICS).filter((t) => t.id !== id && t.prerequisites.includes(id)).length;
}

function nextUp(state) {
  return Object.values(TOPICS)
    .filter((t) => t.status === 'approved' && isReady(t.id, state.profile))
    .map((t) => {
      const level = state.profile.levels[t.id] || 'unknown';
      const self = state.profile.self_reports[t.id] || 'none';
      return { topic_id: t.id, level, self, reason: `${level}, ready, unlocks ${unlockImpact(t.id)}` };
    })
    .filter((s) => s.level !== 'solid')
    .sort(
      (a, b) =>
        NEED_RANK[a.level] - NEED_RANK[b.level] ||
        SELF_RANK[a.self] - SELF_RANK[b.self] ||
        unlockImpact(b.topic_id) - unlockImpact(a.topic_id) ||
        a.topic_id.localeCompare(b.topic_id),
    );
}

function initialState() {
  const profile = {
    levels: Object.fromEntries(Object.keys(TOPICS).map((id) => [id, 'unknown'])),
    // Self-report seeds what to test; it is NOT evidence and never sets a level.
    self_reports: { 'al-06-asymptotic-complexity': 'suspected_gap' },
    evidence: [],
  };
  const state = {
    session: 1,
    profile,
    plan: [],
    lessons: {},
    current_topic_id: null,
    stage: 'idle',
    signals: { explanation: null, probe: null },
    last_event: null,
  };
  return withPlan(state);
}

function withPlan(state) {
  return { ...state, plan: nextUp(state) };
}

function fail(state, message) {
  return { ...state, last_event: { kind: 'rejected', message } };
}

function levelFromSignals(explanation, probe, current) {
  if (explanation && explanation.verdict === 'fail') return 'gap';
  if (explanation && explanation.verdict === 'pass' && probe && probe.verdict === 'pass') return 'solid';
  if (explanation && explanation.verdict === 'pass' && probe && probe.verdict === 'fail') return 'shaky';
  if (explanation && explanation.verdict === 'borderline') return 'shaky';
  if (explanation && explanation.verdict === 'pass') return 'shaky';
  return current;
}

function evidenceRecord(state, action, judgement) {
  return {
    id: `ev-${state.profile.evidence.length + 1}`,
    topic_id: state.current_topic_id,
    spine_version: TOPICS[state.current_topic_id].spine_version,
    rubric_version: TOPICS[state.current_topic_id].rubric_version,
    timestamp: action.at,
    kind: action.kind,
    prompt: action.kind === 'explanation' ? TOPICS[state.current_topic_id].explanation_prompt : TOPICS[state.current_topic_id].probe_prompt,
    response: action.response,
    scores: judgement.scores || [],
    verdict: judgement.verdict,
    rationale: judgement.rationale,
    resulting_level: 'pending',
    override: null,
  };
}

function guardLesson(draft, spine) {
  const ids = [...draft.body.matchAll(/\[([A-Za-z0-9_-]+)\]/g)].map((m) => m[1]);
  const known = new Set(spine.resources.map((r) => r.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (/https?:\/\//.test(draft.body)) {
    return { ok: false, reason: 'A raw URL appeared in generated text. Cite spine resource ids only.' };
  }
  if (unknown.length) {
    return { ok: false, reason: `Citation(s) not in this topic's spine: ${unknown.join(', ')}. LLM cannot introduce resources.` };
  }
  if (!ids.length) {
    return { ok: false, reason: 'Lesson has no spine citations. Every claim needs a resource id.' };
  }
  return {
    ok: true,
    lesson: {
      topic_id: spine.id,
      spine_version: spine.spine_version,
      rubric_version: spine.rubric_version,
      resource_ids_used: [...new Set(ids)],
      generated_at: draft.at,
      body: draft.body,
    },
  };
}

// (state, action) => state — the liftable bit.
function reduce(state, action) {
  switch (action.type) {
    case 'PICK_NEXT': {
      if (state.current_topic_id && state.stage !== 'done') return fail(state, 'A topic is already in progress. Finish or reset.');
      const target = action.topic_id || state.plan[0]?.topic_id;
      if (!target) return fail(state, 'No ready topic in next up.');
      if (!isReady(target, state.profile)) return fail(state, `${target} is blocked by unmet prerequisites.`);
      return withPlan({
        ...state,
        current_topic_id: target,
        stage: 'picked',
        signals: { explanation: null, probe: null },
        last_event: { kind: 'picked', topic_id: target, message: `Picked ${TOPICS[target].concept}.` },
      });
    }

    case 'ASSESS': {
      const id = state.current_topic_id;
      if (!id) return fail(state, 'Pick a topic before assessing.');
      if (action.kind === 'explanation' && !['picked', 'needs-teach', 'ready-for-probe', 'needs-probe'].includes(state.stage)) {
        return fail(state, `Explanation assessment is not legal at stage ${state.stage}.`);
      }
      if (action.kind === 'probe' && !['ready-for-probe', 'needs-probe'].includes(state.stage)) {
        return fail(state, `Probe is not legal yet: stage ${state.stage}. Teach after a gap, or assess the explanation first.`);
      }
      const judgement = action.judgement;
      const record = evidenceRecord(state, action, judgement);
      const signals = { ...state.signals, [action.kind]: judgement };
      const level = levelFromSignals(signals.explanation, signals.probe, state.profile.levels[id]);
      record.resulting_level = level;
      const profile = { ...state.profile, levels: { ...state.profile.levels, [id]: level }, evidence: [...state.profile.evidence, record] };
      const stage =
        action.kind === 'explanation'
          ? judgement.verdict === 'pass'
            ? 'needs-probe'
            : 'needs-teach'
          : 'done';
      return withPlan({
        ...state,
        profile,
        signals,
        stage,
        last_event: {
          kind: 'assessed',
          topic_id: id,
          kind_of_assessment: action.kind,
          verdict: judgement.verdict,
          level,
          message: `${action.kind} verdict ${judgement.verdict}; ${TOPICS[id].concept} now ${level}.`,
        },
      });
    }

    case 'TEACH': {
      const id = state.current_topic_id;
      if (!id) return fail(state, 'Pick a topic before teaching.');
      if (state.stage !== 'needs-teach') return fail(state, `Teaching is not legal at stage ${state.stage}; teach only after a gap.`);
      const checked = guardLesson(action.draft, TOPICS[id]);
      if (!checked.ok) {
        return { ...state, last_event: { kind: 'blocked', message: `Grounding guard blocked the lesson: ${checked.reason}` } };
      }
      if (state.lessons[id] && state.lessons[id].spine_version === checked.lesson.spine_version) {
        return { ...state, stage: 'ready-for-probe', last_event: { kind: 'reused', message: 'Reused saved lesson (same spine version).' } };
      }
      return withPlan({
        ...state,
        stage: 'ready-for-probe',
        lessons: { ...state.lessons, [id]: checked.lesson },
        last_event: { kind: 'taught', message: `Saved grounded lesson citing ${checked.lesson.resource_ids_used.join(', ')}.` },
      });
    }

    case 'OVERRIDE': {
      const id = state.current_topic_id;
      if (!id) return fail(state, 'No topic in progress to override.');
      const last = [...state.profile.evidence].reverse().find((e) => e.topic_id === id);
      if (!last) return fail(state, 'Nothing to override yet.');
      const evidence = state.profile.evidence.map((e) =>
        e.id === last.id ? { ...e, override: { level: action.level, verdict: action.verdict || null, note: action.note || '' } } : e,
      );
      const level = action.level || state.profile.levels[id];
      return withPlan({
        ...state,
        profile: { ...state.profile, levels: { ...state.profile.levels, [id]: level }, evidence },
        last_event: { kind: 'override', message: `Learner override wins: ${id} is ${level}.` },
      });
    }

    case 'RESET':
      return { ...initialState(), last_event: { kind: 'reset', message: 'Reset to a blank profile (self-report only).' } };

    default:
      return fail(state, `Unknown action ${action.type}.`);
  }
}

/* Stub judge: transparent keyword match. A real LLM judge replaces this. */
function stubExplanation(answer) {
  const s = answer.toLowerCase();
  const has = (...xs) => xs.some((x) => s.includes(x));
  const scores = [
    { dimension: 'Correctness', result: has('input size', 'n ', 'operation') ? 'pass' : 'fail', rationale: 'Looks for input size and dominant operations.' },
    { dimension: 'Mechanism', result: has('log', 'growth', 'dominant', 'constant') ? 'pass' : 'partial', rationale: 'Looks for growth-rate reasoning.' },
    { dimension: 'Example', result: has('endpoint', 'loop', 'sort', 'example') ? 'pass' : 'partial', rationale: 'Looks for a concrete example.' },
    { dimension: 'Boundaries', result: has('worst', 'best', 'small n', 'space') ? 'pass' : 'partial', rationale: 'Looks for limits/trade-offs.' },
  ];
  const verdict = scores.some((x) => x.result === 'fail')
    ? 'fail'
    : scores.filter((x) => x.result === 'partial').length > 1
      ? 'borderline'
      : 'pass';
  return { verdict, scores, rationale: 'Stub judgement from keywords; override available.' };
}

function stubProbe(answer) {
  const s = answer.toLowerCase();
  const verdict = s.includes('n*m') || s.includes('n x m') || s.includes('quadratic') || s.includes('index') ? 'pass' : 'fail';
  return { verdict, rationale: verdict === 'pass' ? 'Applies growth reasoning to the scenario.' : 'No correct application + reasoning detected.' };
}

const VALID_DRAFT = {
  body: 'Big-O describes an upper growth bound as input size grows [cs2023-al]. Drop constants and lower-order terms, then name the worst-case bound [mit-6-006-calendar]. For small n the asymptotically worse option can still win [sicp-orders-growth].',
};
const BAD_DRAFT = {
  body: 'Big-O is the exact runtime [invented-blog]. See https://example.com/a-post for the rule.',
};
const BAD_ID_DRAFT = {
  body: 'Big-O is an upper growth bound [invented-blog], so constants never matter.',
};

/* ==================== THIN TERMINAL SHELL ==================== */

const line = (s = '') => output.write(`${s}\n`);
const say = (who, text) => line(`${who === 'agent' ? 'AGENT' : 'YOU  '} │ ${text}`);
const rule = (title) => line(`\n── ${title} ${'─'.repeat(Math.max(0, 60 - title.length))}`);

function printIntro() {
  line('\nONE-TOPIC ASSESS → TEACH → RE-CHECK LOOP  ·  PROTOTYPE (throwaway, no merge)');
  line('Question: does this feel right in a terminal agent-skill session, what do the');
  line('learner/profile/plan artifacts look like, and is grounded generation + the');
  line('"cite only spine resource ids" rule workable in practice?');
  line('State is in memory only. Judge and lesson text are stubs; the state logic is real.');
}

function renderState(state) {
  rule(`STATE · stage: ${state.stage}`);
  line(`Current topic : ${state.current_topic_id ? TOPICS[state.current_topic_id].concept : '—'}`);
  line(`Signals       : explanation=${state.signals.explanation?.verdict || '—'}  probe=${state.signals.probe?.verdict || '—'}`);
  line('Profile (levels):');
  for (const [id, level] of Object.entries(state.profile.levels)) {
    const mark = id === state.current_topic_id ? ' ← current' : '';
    const self = state.profile.self_reports[id] ? `  (self-report: ${state.profile.self_reports[id]}, not evidence)` : '';
    line(`  ${id.padEnd(32)} ${level.padEnd(8)}${mark}${self}`);
  }
  line(`Evidence (${state.profile.evidence.length}, append-only):`);
  for (const e of state.profile.evidence) {
    line(`  ${e.id} ${e.kind} · ${e.verdict} · ${e.resulting_level}${e.override ? ` · overridden → ${e.override.level}` : ''}`);
  }
  line('Plan (next up):');
  if (!state.plan.length) line('  — none (all ready topics solid, or blocked by prerequisites)');
  for (const [i, s] of state.plan.entries()) line(`  ${i + 1}. ${s.topic_id} — ${s.reason}`);
  line('Lessons:');
  if (!Object.keys(state.lessons).length) line('  — none saved');
  for (const [id, l] of Object.entries(state.lessons)) {
    line(`  ${id} · spine v${l.spine_version} · cites ${l.resource_ids_used.join(', ')}`);
  }
  line(`Last action    : ${state.last_event?.message || '—'}`);
  rule('end state');
}

function printArtifacts(state) {
  rule('ARTIFACT SHAPES (JSON)');
  line(JSON.stringify({
    learner_profile: state.profile,
    plan: state.plan,
    saved_lesson: Object.values(state.lessons)[0] || null,
  }, null, 2));
}

const HAPPY_STEPS = [
  { say: ['agent', 'Your next up: al-06-asymptotic-complexity — unknown, ready, self-report suspects a gap. Start here?'] },
  { say: ['you', 'yes'] },
  { action: { type: 'PICK_NEXT' } },
  { say: ['agent', TOPICS['al-06-asymptotic-complexity'].explanation_prompt] },
  { say: ['you', "Big-O is an upper bound on how operations grow with input size n. You drop constants and lower-order terms and compare growth rates; for a loop over n users each scanning m posts that's O(n*m). For small n the ranking can flip, and space matters too."] },
  { action: { type: 'ASSESS', kind: 'explanation', response: 'see transcript above', at: '2026-12-15T10:01:00Z', judgement: { verdict: 'pass', scores: DIMENSIONS.map((d) => ({ dimension: d, result: 'pass', rationale: 'Rubric stub: all four key points present.' })), rationale: 'Covers bound, mechanism, example and limits.' } } },
  { say: ['agent', 'Explanation passes the rubric. One signal down; the transfer probe is the second.'] },
  { say: ['agent', TOPICS['al-06-asymptotic-complexity'].probe_prompt] },
  { say: ['you', 'It grows quadratically (n*m), so I would index posts by user instead of scanning all posts per user. That changes the dominant operation count; constants are ignored but small n could still favour the scan.'] },
  { action: { type: 'ASSESS', kind: 'probe', response: 'see transcript above', at: '2026-12-15T10:02:00Z', judgement: { verdict: 'pass', rationale: 'Correct application plus reasoning.' } } },
];

const GAP_STEPS = [
  { say: ['agent', 'Same setup: al-06, self-report suspects a gap.'] },
  { action: { type: 'PICK_NEXT' } },
  { say: ['agent', TOPICS['al-06-asymptotic-complexity'].explanation_prompt] },
  { say: ['you', "It's how fast the code runs — bigger O means slower. A for loop is O(n)."] },
  { action: { type: 'ASSESS', kind: 'explanation', response: "It's how fast the code runs — bigger O means slower. A for loop is O(n).", at: '2026-12-15T11:01:00Z', judgement: { verdict: 'fail', scores: [ { dimension: 'Correctness', result: 'fail', rationale: 'Confuses bound with runtime and generalises O(n) to all loops.' }, { dimension: 'Mechanism', result: 'partial', rationale: 'No growth/dominant-operation reasoning.' }, { dimension: 'Example', result: 'partial', rationale: 'Loop mentioned but not worked.' }, { dimension: 'Boundaries', result: 'fail', rationale: 'No limits or trade-offs.' } ], rationale: 'Cannot yet explain the concept.' } } },
  { say: ['agent', 'Gap. Generating a short lesson from the spine (citations checked before save).'] },
  { action: { type: 'TEACH', draft: { ...VALID_DRAFT, at: '2026-12-15T11:02:00Z' } } },
  { say: ['agent', TOPICS['al-06-asymptotic-complexity'].probe_prompt] },
  { say: ['you', 'n times m means quadratic growth, so I would index posts by user.'] },
  { action: { type: 'ASSESS', kind: 'probe', response: 'n times m means quadratic growth, so I would index posts by user.', at: '2026-12-15T11:03:00Z', judgement: { verdict: 'pass', rationale: 'Applies the idea to the web scenario.' } } },
  { say: ['agent', 'Probe passes, but the explanation failed: still a gap, not solid. Both signals must pass.'] },
];

const GUARD_STEPS = [
  { action: { type: 'PICK_NEXT' } },
  { action: { type: 'ASSESS', kind: 'explanation', response: 'late fail for setup', at: '2026-12-15T12:00:00Z', judgement: { verdict: 'fail', scores: [], rationale: 'setup' } } },
  { say: ['agent', 'Attempt 1: draft cites an invented blog and embeds a URL.'] },
  { action: { type: 'TEACH', draft: { ...BAD_DRAFT, at: '2026-12-15T12:01:00Z' } } },
  { say: ['agent', 'Attempt 2: no URLs, but an invented resource id.'] },
  { action: { type: 'TEACH', draft: { ...BAD_ID_DRAFT, at: '2026-12-15T12:02:00Z' } } },
  { say: ['agent', 'Attempt 3: only ids from this topic\'s spine.'] },
  { action: { type: 'TEACH', draft: { ...VALID_DRAFT, at: '2026-12-15T12:03:00Z' } } },
];

const ILLEGAL_STEPS = [
  { say: ['agent', 'Trying to teach before any assessment, then to probe before an explanation.'] },
  { action: { type: 'TEACH', draft: { ...VALID_DRAFT, at: '2026-12-15T13:00:00Z' } } },
  { action: { type: 'PICK_NEXT' } },
  { action: { type: 'ASSESS', kind: 'probe', response: 'x', at: '2026-12-15T13:01:00Z', judgement: { verdict: 'pass', rationale: 'setup' } } },
  { action: { type: 'PICK_NEXT', topic_id: 'al-03-hashing-hash-maps' } },
  { say: ['agent', 'Hashing is blocked until its prerequisites are solid — rejected as expected.'] },
];

const SCENARIOS = {
  1: { title: 'Happy path — pass explanation, pass probe → solid', steps: HAPPY_STEPS },
  2: { title: 'Gap path — fail, teach, probe passes → still gap (not solid)', steps: GAP_STEPS },
  3: { title: 'Grounding guard — invented citation/URL blocked, spine ids accepted', steps: GUARD_STEPS },
  4: { title: 'Illegal actions — teach before assess, probe first, blocked topic', steps: ILLEGAL_STEPS },
};

async function runScenario(key, state, rl) {
  const scenario = SCENARIOS[key];
  line(`\n=== ${scenario.title} ===`);
  state = reduce(state, { type: 'RESET' });
  for (const step of scenario.steps) {
    if (step.say) say(...step.say);
    if (step.action) {
      state = reduce(state, step.action);
      line(`  ↳ ${state.last_event.message}`);
    }
  }
  renderState(state);
  if (rl) await rl.question('\nPress Enter to continue… ');
  return state;
}

async function freePlay(state, rl) {
  line('\n=== Free play — terminal agent-skill session ===');
  if (!state.current_topic_id || state.stage === 'done') state = reduce(state, { type: 'PICK_NEXT' });
  line(`  ↳ ${state.last_event.message}`);
  line(`AGENT │ ${TOPICS[state.current_topic_id].explanation_prompt}`);
  while (true) {
    renderState(state);
    line('1  Assess explanation   2  Teach (valid draft)   3  Teach (bad draft)');
    line('4  Re-check (probe)      5  Override level        6  Show artifact JSON');
    line('7  Pick next topic       r  Reset                 q  Back to main menu');
    const choice = (await rl.question('you> ')).trim().toLowerCase();
    if (choice === 'q') return state;
    if (choice === 'r') { state = reduce(state, { type: 'RESET' }); line(`  ↳ ${state.last_event.message}`); continue; }
    if (choice === '1') {
      const answer = await rl.question('Your explanation> ');
      state = reduce(state, { type: 'ASSESS', kind: 'explanation', response: answer, at: new Date().toISOString(), judgement: stubExplanation(answer) });
    } else if (choice === '2' || choice === '3') {
      state = reduce(state, { type: 'TEACH', draft: { ...(choice === '2' ? VALID_DRAFT : BAD_DRAFT), at: new Date().toISOString() } });
    } else if (choice === '4') {
      line(`AGENT │ ${TOPICS[state.current_topic_id].probe_prompt}`);
      const answer = await rl.question('Your probe answer> ');
      state = reduce(state, { type: 'ASSESS', kind: 'probe', response: answer, at: new Date().toISOString(), judgement: stubProbe(answer) });
    } else if (choice === '5') {
      const level = await rl.question('Override level (gap/shaky/solid, blank cancels)> ');
      const note = await rl.question('Note (optional)> ');
      state = reduce(state, { type: 'OVERRIDE', level: level.trim() || null, note });
    } else if (choice === '6') {
      printArtifacts(state);
      continue;
    } else if (choice === '7') {
      const id = await rl.question('Topic id (blank = ranked next up)> ');
      state = reduce(state, { type: 'PICK_NEXT', topic_id: id.trim() || undefined });
    } else {
      line('Unknown choice.');
    }
    line(`  ↳ ${state.last_event.message}`);
  }
}

async function main() {
  printIntro();
  let state = initialState();
  if (process.argv.includes('--artifacts')) {
    state = await runScenario('2', state, null);
    printArtifacts(state);
    return;
  }
  const scenarioArg = process.argv.includes('--scenario') ? process.argv[process.argv.indexOf('--scenario') + 1] : null;
  if (scenarioArg) {
    const keys = scenarioArg === 'all' ? Object.keys(SCENARIOS) : scenarioArg.split(',').map((k) => k.trim());
    for (const key of keys) {
      if (!SCENARIOS[key]) throw new Error(`No such scenario: ${key}`);
      state = await runScenario(key, state, null);
    }
    return;
  }
  const rl = readline.createInterface({ input, output });
  while (true) {
    line('\n1  Guided walkthroughs    2  Free play (interactive)    q  Quit');
    const choice = (await rl.question('menu> ')).trim().toLowerCase();
    if (choice === 'q') break;
    if (choice === '1') {
      line(Object.entries(SCENARIOS).map(([k, v]) => `  ${k} — ${v.title}`).join('\n'));
      const key = (await rl.question('scenario> ')).trim();
      if (SCENARIOS[key]) state = await runScenario(key, state, rl);
      else line('No such scenario.');
    } else if (choice === '2') {
      state = await freePlay(state, rl);
    }
  }
  rl.close();
}

main();
