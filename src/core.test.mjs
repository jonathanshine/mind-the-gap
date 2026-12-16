import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessExplanation,
  blankProfile,
  computeVerdict,
  formatStatePanel,
  pickTopic,
  planNextUp,
  reportSelfReport,
  requestClarification,
  startSession,
  teachLesson,
  validateLessonDraft,
} from './core.mjs';

const asymptoticComplexity = {
  id: 'al-06-asymptotic-complexity',
  concept: 'Asymptotic complexity & growth rates',
  area: 'complexity-ds',
  prerequisites: [],
  status: 'approved',
  spine_version: 1,
  rubric_version: 1,
  explanation_prompt:
    'In your own words, explain asymptotic complexity for a web developer. Cover: what it is, how/why it works, and a concrete example. No multiple choice.',
  resources: [
    { id: 'cs2023-al', title: 'ACM/IEEE CS2023 — Algorithmic Foundations', url: 'https://csed.acm.org/algorithms-and-complexity/', authority_justification: 'Primary professional curriculum; defines the AL-Complexity knowledge unit.' },
    { id: 'mit-6-006-calendar', title: 'MIT OCW 6.006 Spring 2020 calendar', url: 'https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/pages/calendar/', authority_justification: 'Official university course calendar; introduces performance measures and complexity.' },
    { id: 'sicp-orders-growth', title: 'SICP 2e — Orders of Growth', url: 'https://sarabander.github.io/sicp/html/index.xhtml', authority_justification: 'Primary textbook by its authors; canonical treatment of orders of growth.' }
  ],
};

const topics = [asymptoticComplexity];

test('blank profile plans asymptotic complexity as the only ready next up', () => {
  const profile = blankProfile(topics);
  const plan = planNextUp({ profile, topics });

  assert.deepEqual(
    plan.map((entry) => ({ topicId: entry.topicId, ready: entry.ready })),
    [{ topicId: 'al-06-asymptotic-complexity', ready: true }],
  );
});

test('next-up entry includes a one-line reason', () => {
  const profile = blankProfile(topics);
  const [entry] = planNextUp({ profile, topics });

  assert.equal(entry.topicId, 'al-06-asymptotic-complexity');
  assert.equal(typeof entry.reason, 'string');
  assert.equal(entry.reason.includes('\n'), false);
  assert.match(entry.reason.toLowerCase(), /unknown/);
  assert.match(entry.reason.toLowerCase(), /ready/);
});

test('startSession on a blank profile records the next-up action and plan', () => {
  const state = startSession({ topics });

  assert.equal(state.lastAction, 'Started session on a blank profile.');
  assert.deepEqual(state.plan.map((entry) => entry.topicId), [
    'al-06-asymptotic-complexity',
  ]);
  assert.equal(state.profile.levels['al-06-asymptotic-complexity'], 'unknown');
});

test('state panel shows mastery levels, next up and last action in domain language', () => {
  const state = startSession({ topics });
  const panel = formatStatePanel(state);

  assert.match(panel, /Mastery levels:/);
  assert.match(panel, /Next up:/);
  assert.match(panel, /Last action:/);
  assert.match(panel, /Asymptotic complexity & growth rates/);
  assert.match(panel, /unknown/);
  assert.doesNotMatch(panel, /\{/); // not raw JSON
});


const topic = asymptoticComplexity;
const topicsById = { [topic.id]: topic };

function baseState() {
  return startSession({ topics });
}

function scores(overrides = {}) {
  const base = {
    Correctness: 'pass',
    Mechanism: 'pass',
    Example: 'pass',
    Boundaries: 'pass',
  };
  const merged = { ...base, ...overrides };
  return Object.entries(merged).map(([dimension, result]) => ({
    dimension,
    result,
    rationale: `${dimension}: ${result}`,
  }));
}

test('computeVerdict: Correctness fail gives overall fail', () => {
  const verdict = computeVerdict(
    scores({ Correctness: 'fail', Mechanism: 'partial', Example: 'partial', Boundaries: 'partial' }),
  );
  assert.equal(verdict, 'fail');
});

test('computeVerdict: at most one non-Correctness partial gives pass', () => {
  assert.equal(computeVerdict(scores({ Mechanism: 'partial' })), 'pass');
  assert.equal(computeVerdict(scores()), 'pass');
});

test('computeVerdict: more than one non-Correctness partial gives borderline', () => {
  assert.equal(
    computeVerdict(scores({ Mechanism: 'partial', Boundaries: 'partial' })),
    'borderline',
  );
});

test('assessExplanation appends an Evidence record with the required shape', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const next = assessExplanation({
    state: picked,
    topic,
    response: 'My explanation',
    scores: scores({ Mechanism: 'partial' }),
    timestamp: '2026-12-15T10:00:00Z',
  });

  assert.equal(next.profile.evidence.length, 1);
  const evidence = next.profile.evidence[0];
  assert.deepEqual(
    {
      topicId: evidence.topicId,
      spineVersion: evidence.spineVersion,
      rubricVersion: evidence.rubricVersion,
      timestamp: evidence.timestamp,
      prompt: evidence.prompt,
      response: evidence.response,
      verdict: evidence.verdict,
      resultingLevel: evidence.resultingLevel,
      override: evidence.override,
    },
    {
      topicId: 'al-06-asymptotic-complexity',
      spineVersion: 1,
      rubricVersion: 1,
      timestamp: '2026-12-15T10:00:00Z',
      prompt: topic.explanation_prompt,
      response: 'My explanation',
      verdict: 'pass',
      resultingLevel: 'shaky',
      override: null,
    },
  );
  assert.deepEqual(
    evidence.scores.map((s) => ({ dimension: s.dimension, result: s.result, rationale: s.rationale })),
    scores({ Mechanism: 'partial' }),
  );
});

test('explanation fail gives gap mastery level', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const next = assessExplanation({
    state: picked,
    topic,
    response: 'wrong',
    scores: scores({ Correctness: 'fail' }),
    timestamp: '2026-12-15T10:00:00Z',
  });

  assert.equal(next.profile.levels[topic.id], 'gap');
  assert.equal(next.profile.evidence[0].resultingLevel, 'gap');
  assert.equal(next.profile.evidence[0].verdict, 'fail');
});

test('explanation borderline gives shaky mastery level', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const next = assessExplanation({
    state: picked,
    topic,
    response: 'partly right',
    scores: scores({ Mechanism: 'partial', Boundaries: 'partial' }),
    timestamp: '2026-12-15T10:00:00Z',
  });

  assert.equal(next.profile.levels[topic.id], 'shaky');
  assert.equal(next.profile.evidence[0].resultingLevel, 'shaky');
  assert.equal(next.profile.evidence[0].verdict, 'borderline');
});

test('explanation pass without a probe gives shaky mastery level', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const next = assessExplanation({
    state: picked,
    topic,
    response: 'good',
    scores: scores(),
    timestamp: '2026-12-15T10:00:00Z',
  });

  assert.equal(next.profile.levels[topic.id], 'shaky');
  assert.equal(next.profile.evidence[0].resultingLevel, 'shaky');
  assert.equal(next.profile.evidence[0].verdict, 'pass');
});

test('self-report never counts as Evidence or sets a Mastery level', () => {
  const state = baseState();
  const next = reportSelfReport({
    state,
    topicId: topic.id,
    value: 'suspected_gap',
    timestamp: '2026-12-15T10:00:00Z',
  });

  assert.equal(next.profile.levels[topic.id], 'unknown');
  assert.deepEqual(next.profile.evidence, []);
  assert.equal(next.profile.self_reports[topic.id].value, 'suspected_gap');
});

test('pickTopic asks for explanation in own words with example and no multiple choice, one clarifying follow-up max', () => {
  const next = pickTopic({ state: baseState(), topicsById, topicId: topic.id });

  assert.match(next.prompt, /what it is/i);
  assert.match(next.prompt, /how\/why it works/i);
  assert.match(next.prompt, /concrete example/i);
  assert.match(next.prompt, /no multiple choice/i);
  assert.equal(next.clarificationsRemaining, 1);
});

test('only one clarifying follow-up is allowed when an answer is ambiguous', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const clarified = requestClarification({
    state: picked,
    topicId: topic.id,
    question: 'Can you give a concrete example?',
  });
  assert.equal(clarified.clarificationsRemaining, 0);
  assert.match(clarified.lastAction, /clarifying follow-up/i);

  const second = requestClarification({
    state: clarified,
    topicId: topic.id,
    question: 'Another question?',
  });
  assert.equal(second.clarificationsRemaining, 0);
  assert.match(second.lastAction, /at most one clarifying follow-up/i);
  assert.equal(second.clarificationQuestions.length, 1);
});

function gapState() {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  return assessExplanation({
    state: picked,
    topic,
    response: 'wrong',
    scores: scores({ Correctness: 'fail' }),
    timestamp: '2026-12-15T10:00:00Z',
  });
}

test('validateLessonDraft rejects a generated lesson with a raw URL before saving', () => {
  const result = validateLessonDraft({
    topic,
    draft: {
      text: 'Read more at https://example.com/bigo for the real answer.',
      citations: ['cs2023-al'],
    },
  });

  assert.deepEqual(result, {
    ok: false,
    reason: 'A raw URL appeared in generated text. Cite spine resource ids only.',
  });
});

test('validateLessonDraft rejects a lesson citing any resource id not in the Topic Spine', () => {
  const result = validateLessonDraft({
    topic,
    draft: {
      text: 'Big-O is an upper growth bound.',
      citations: ['cs2023-al', 'invented-blog'],
    },
  });

  assert.deepEqual(result, {
    ok: false,
    reason: "Citation(s) not in this topic's spine: invented-blog. LLM cannot introduce resources.",
  });
});

test('validateLessonDraft rejects a lesson with no Spine citations', () => {
  const result = validateLessonDraft({
    topic,
    draft: {
      text: 'Big-O is an upper growth bound.',
      citations: [],
    },
  });

  assert.deepEqual(result, {
    ok: false,
    reason: 'Lesson has no spine citations. Every claim needs a resource id.',
  });
});

test('teachLesson rejects an invalid draft before saving and records the rejection reason', () => {
  const state = gapState();
  const next = teachLesson({
    state,
    topic,
    draft: {
      text: 'See https://example.com and trust me.',
      citations: ['invented-blog'],
    },
    timestamp: '2026-12-15T10:05:00Z',
  });

  assert.deepEqual(next.profile.lessons ?? [], []);
  assert.match(next.lastAction, /rejected/i);
  assert.match(next.lastAction, /raw URL/i);
});

test('teachLesson saves a valid lesson with versions and cited resource ids', () => {
  const state = gapState();
  const next = teachLesson({
    state,
    topic,
    draft: {
      text: 'Big-O describes an upper growth bound as input size grows. Drop constants and lower-order terms.',
      citations: ['cs2023-al', 'sicp-orders-growth'],
    },
    timestamp: '2026-12-15T10:05:00Z',
  });

  assert.deepEqual(next.profile.lessons, [
    {
      topicId: 'al-06-asymptotic-complexity',
      spineVersion: 1,
      rubricVersion: 1,
      citedResourceIds: ['cs2023-al', 'sicp-orders-growth'],
      generatedAt: '2026-12-15T10:05:00Z',
      text: 'Big-O describes an upper growth bound as input size grows. Drop constants and lower-order terms.',
    },
  ]);
  assert.match(next.lastAction, /saved grounded lesson/i);
});

test('teachLesson reuses a saved lesson when the Spine version is unchanged', () => {
  const state = gapState();
  const saved = teachLesson({
    state,
    topic,
    draft: {
      text: 'Original grounded lesson.',
      citations: ['cs2023-al'],
    },
    timestamp: '2026-12-15T10:05:00Z',
  });

  const reused = teachLesson({
    state: saved,
    topic,
    draft: {
      text: 'A different regenerated lesson that should not be saved.',
      citations: ['mit-6-006-calendar'],
    },
    timestamp: '2026-12-15T10:06:00Z',
  });

  assert.equal(reused.profile.lessons.length, 1);
  assert.deepEqual(reused.profile.lessons[0], {
    topicId: 'al-06-asymptotic-complexity',
    spineVersion: 1,
    rubricVersion: 1,
    citedResourceIds: ['cs2023-al'],
    generatedAt: '2026-12-15T10:05:00Z',
    text: 'Original grounded lesson.',
  });
  assert.match(reused.lastAction, /reused/i);
  assert.match(reused.lastAction, /same spine version/i);
});
