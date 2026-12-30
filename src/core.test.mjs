import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessExplanation,
  assessProbe,
  blankProfile,
  blockedTopics,
  computeProbeVerdict,
  computeVerdict,
  formatStatePanel,
  overrideEvidence,
  pickTopic,
  planNextUp,
  reduce,
  recheckTopic,
  reportSelfReport,
  requestClarification,
  startSession,
  teachLesson,
  validateLessonDraft,
  validateTopicGraph,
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
  probe_prompt:
    'Given this situation: an endpoint loops over n users and for each one does a linear scan over m posts — what happens as both grow, what would you choose instead, and why?',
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

const fourSpines = [
  {
    id: 'al-01-adt-representation',
    concept: 'Abstract data types & representation independence',
    area: 'complexity-ds',
    prerequisites: [],
    estimated_size: 'S',
    status: 'approved',
    spine_version: 1,
    rubric_version: 1,
  },
  {
    id: 'al-02-structures-layout',
    concept: 'Arrays, linked lists & trees: layout and access trade-offs',
    area: 'complexity-ds',
    prerequisites: ['al-01-adt-representation'],
    estimated_size: 'M',
    status: 'approved',
    spine_version: 1,
    rubric_version: 1,
  },
  {
    id: 'al-03-hashing-hash-maps',
    concept: 'Hashing & hash maps',
    area: 'complexity-ds',
    prerequisites: ['al-01-adt-representation', 'al-02-structures-layout'],
    estimated_size: 'M',
    status: 'approved',
    spine_version: 1,
    rubric_version: 1,
  },
  {
    id: 'al-06-asymptotic-complexity',
    concept: 'Asymptotic complexity & growth rates',
    area: 'complexity-ds',
    prerequisites: [],
    estimated_size: 'S/M',
    status: 'approved',
    spine_version: 1,
    rubric_version: 1,
  },
];

test('validateTopicGraph rejects a cycle in prerequisite edges', () => {
  const cyclic = [
    { id: 'a', prerequisites: ['b'], status: 'approved' },
    { id: 'b', prerequisites: ['a'], status: 'approved' },
  ];
  assert.throws(() => validateTopicGraph(cyclic), /cycle/i);
});

test('planNextUp ranks ready non-solid topics by need bucket then unlock impact then stable tiebreak', () => {
  const profile = blankProfile(fourSpines);
  // make al-06 shaky (known but not solid) and leave others unknown
  profile.levels['al-06-asymptotic-complexity'] = 'shaky';
  // al-01 is unknown and unlocks al-02 and al-03 (impact 2); al-06 is shaky (lower need) and unlocks nothing
  const plan = planNextUp({ profile, topics: fourSpines });

  assert.deepEqual(plan.map((entry) => entry.topicId), [
    'al-01-adt-representation',
    'al-06-asymptotic-complexity',
  ]);
  assert.ok(plan.every((entry) => entry.ready === true));
  assert.ok(plan.every((entry) => entry.level !== 'solid'));
  // reason lines are present and single-line
  for (const entry of plan) {
    assert.equal(typeof entry.reason, 'string');
    assert.equal(entry.reason.includes('\n'), false);
    assert.match(entry.reason.toLowerCase(), /ready/);
  }
  // unlock impact is reflected as a reason signal for the top entry
  assert.match(plan[0].reason.toLowerCase(), /unlock/);
});

test('blockedTopics shows blocked Topic with unmet prerequisite chain, not as next up', () => {
  const profile = blankProfile(fourSpines);
  // al-01 unknown means al-02 blocked (needs al-01), al-03 blocked (needs al-01, al-02)
  const plan = planNextUp({ profile, topics: fourSpines });
  const blocked = blockedTopics({ profile, topics: fourSpines });

  assert.deepEqual(plan.map((e) => e.topicId), [
    'al-01-adt-representation',
    'al-06-asymptotic-complexity',
  ]);
  const blockedIds = blocked.map((e) => e.topicId);
  assert.deepEqual(blockedIds, ['al-02-structures-layout', 'al-03-hashing-hash-maps']);
  for (const entry of blocked) {
    assert.equal(entry.ready, false);
    assert.ok(Array.isArray(entry.unmetPrerequisiteChain));
    assert.ok(entry.unmetPrerequisiteChain.length > 0);
    // chain contains the unmet prerequisite ids
    assert.ok(entry.unmetPrerequisiteChain.includes('al-01-adt-representation'));
  }
  // al-02's direct unmet is al-01; al-03's chain includes al-01 and al-02
  const al03 = blocked.find((e) => e.topicId === 'al-03-hashing-hash-maps');
  assert.ok(al03.unmetPrerequisiteChain.includes('al-02-structures-layout'));
});

test('formatStatePanel shows blocked topics with unmet prerequisite chain', () => {
  const profile = blankProfile(fourSpines);
  const state = {
    profile,
    plan: planNextUp({ profile, topics: fourSpines }),
    blocked: blockedTopics({ profile, topics: fourSpines }),
    lastAction: 'Planned next up.',
  };
  const byId = Object.fromEntries(fourSpines.map((t) => [t.id, t]));
  const panel = formatStatePanel(state, byId);

  assert.match(panel, /Blocked:/);
  assert.match(panel, /Arrays, linked lists & trees/);
  assert.match(panel, /unmet/i);
  assert.match(panel, /al-01-adt-representation|Abstract data types/);
  // blocked topic must not appear in Next up section as a suggestion line? It appears in Blocked section.
  // Ensure next up lists only ready ones
  assert.match(panel, /Next up:/);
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

  // A new gap on the same Spine reuses the saved lesson rather than regenerating.
  const done = assessProbe({
    state: saved,
    topic,
    response: REASONED_PROBE_RESPONSE,
    probe: probePassed(),
    timestamp: '2026-12-15T10:05:30Z',
  });
  const secondPicked = pickTopic({ state: done, topicsById, topicId: topic.id });
  const secondGap = assessExplanation({
    state: secondPicked,
    topic,
    response: 'still wrong',
    scores: scores({ Correctness: 'fail' }),
    timestamp: '2026-12-15T10:06:00Z',
  });
  const reused = teachLesson({
    state: secondGap,
    topic,
    draft: {
      text: 'A different regenerated lesson that should not be saved.',
      citations: ['mit-6-006-calendar'],
    },
    timestamp: '2026-12-15T10:07:00Z',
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

test('teaching again while ready for probe is rejected (no ready-for-probe self-loop)', () => {
  const saved = teachLesson({
    state: gapState(),
    topic,
    draft: { text: 'Original grounded lesson.', citations: ['cs2023-al'] },
    timestamp: '2026-12-15T10:05:00Z',
  });
  const next = teachLesson({
    state: saved,
    topic,
    draft: { text: 'A second lesson.', citations: ['cs2023-al'] },
    timestamp: '2026-12-15T10:06:00Z',
  });

  assert.equal(next.profile.lessons.length, 1);
  assert.match(next.lastAction, /cannot teach|only after/i);
});

const REASONED_PROBE_RESPONSE =
  'The nested loop does n*m work as both inputs grow, so I would index posts by user instead of scanning all posts each time. That changes the dominant operation count.';

function probePassed() {
  return {
    application: 'pass',
    reasoning: 'pass',
    rationale: 'Correct application with reasoning.',
  };
}

function probeFailedNoReasoning() {
  return {
    application: 'pass',
    reasoning: 'fail',
    rationale: 'Correct answer but no reasoning.',
  };
}

function probeFailed() {
  return {
    application: 'fail',
    reasoning: 'fail',
    rationale: 'Incorrect application.',
  };
}

test('assessProbe is rejected before an explanation', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const next = assessProbe({
    state: picked,
    topic,
    response: 'some answer',
    probe: probePassed(),
    timestamp: '2026-12-15T10:10:00Z',
  });

  assert.equal(next.profile.levels[topic.id], 'unknown');
  assert.deepEqual(next.profile.evidence, []);
  assert.match(next.lastAction, /before/i);
  assert.match(next.lastAction, /explanation/i);
});

test('teaching before assessment is rejected with a clear reason', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const next = teachLesson({
    state: picked,
    topic,
    draft: { text: 'A lesson.', citations: ['cs2023-al'] },
    timestamp: '2026-12-15T10:05:00Z',
  });

  assert.deepEqual(next.profile.lessons ?? [], []);
  assert.match(next.lastAction, /before assessment|assess/i);
});

test('picking a Topic with unmet prerequisites is rejected with a clear reason', () => {
  const state = startSession({ topics: fourSpines });
  const byId = Object.fromEntries(fourSpines.map((t) => [t.id, t]));
  const next = pickTopic({ state, topicsById: byId, topicId: 'al-02-structures-layout' });

  assert.equal(next.currentTopicId, null);
  assert.match(next.lastAction, /unmet prerequisite/i);
});

test('probe prompt is distinct from explanation prompt and does not teach new facts', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const afterExplain = assessExplanation({
    state: picked,
    topic,
    response: 'good',
    scores: scores(),
    timestamp: '2026-12-15T10:00:00Z',
  });

  assert.notEqual(afterExplain.prompt, topic.explanation_prompt);
  assert.equal(afterExplain.prompt, topic.probe_prompt);
  assert.match(afterExplain.prompt, /situation|given/i);
  // probe prompt should not contain teaching/explanation directives like "Cover:" used in explanation
  assert.doesNotMatch(afterExplain.prompt, /Cover:/);
});

test('explanation pass + probe pass gives solid mastery level', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const explained = assessExplanation({
    state: picked,
    topic,
    response: 'good explanation',
    scores: scores(),
    timestamp: '2026-12-15T10:00:00Z',
  });
  const probed = assessProbe({
    state: explained,
    topic,
    response: REASONED_PROBE_RESPONSE,
    probe: probePassed(),
    timestamp: '2026-12-15T10:10:00Z',
  });

  assert.equal(probed.profile.levels[topic.id], 'solid');
  const probeEvidence = probed.profile.evidence.find((e) => e.kind === 'probe');
  assert.ok(probeEvidence);
  assert.equal(probeEvidence.verdict, 'pass');
  assert.equal(probeEvidence.resultingLevel, 'solid');
});

test('probe fails when answer is correct but gives no reasoning', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const explained = assessExplanation({
    state: picked,
    topic,
    response: 'good explanation',
    scores: scores(),
    timestamp: '2026-12-15T10:00:00Z',
  });
  const probed = assessProbe({
    state: explained,
    topic,
    response: 'n*m',
    probe: probeFailedNoReasoning(),
    timestamp: '2026-12-15T10:10:00Z',
  });

  assert.equal(probed.profile.levels[topic.id], 'shaky');
  const probeEvidence = probed.profile.evidence.find((e) => e.kind === 'probe');
  assert.equal(probeEvidence.verdict, 'fail');
  assert.match(probeEvidence.rationale.toLowerCase(), /reason/);
});

test('explanation fail then teach then probe pass stays gap', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const failed = assessExplanation({
    state: picked,
    topic,
    response: 'wrong',
    scores: scores({ Correctness: 'fail' }),
    timestamp: '2026-12-15T10:00:00Z',
  });
  assert.equal(failed.profile.levels[topic.id], 'gap');

  const taught = teachLesson({
    state: failed,
    topic,
    draft: { text: 'Grounded lesson.', citations: ['cs2023-al'] },
    timestamp: '2026-12-15T10:05:00Z',
  });
  assert.equal(taught.profile.lessons.length, 1);

  const probed = assessProbe({
    state: taught,
    topic,
    response: REASONED_PROBE_RESPONSE,
    probe: probePassed(),
    timestamp: '2026-12-15T10:10:00Z',
  });

  assert.equal(probed.profile.levels[topic.id], 'gap');
  assert.match(probed.lastAction, /gap/);
});

test('a re-check that fails moves a solid Topic back to shaky', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const explained = assessExplanation({
    state: picked, topic, response: 'good', scores: scores(), timestamp: '2026-12-15T10:00:00Z',
  });
  const solid = assessProbe({
    state: explained, topic, response: REASONED_PROBE_RESPONSE, probe: probePassed(), timestamp: '2026-12-15T10:10:00Z',
  });
  assert.equal(solid.profile.levels[topic.id], 'solid');

  // explicit re-check action
  const repicked = recheckTopic({ state: solid, topicsById, topicId: topic.id });
  assert.equal(repicked.recheck, true);
  assert.match(repicked.lastAction, /re-check/i);
  const rechecked = assessExplanation({
    state: repicked,
    topic,
    response: 'now wrong',
    scores: scores({ Correctness: 'fail' }),
    timestamp: '2026-12-15T11:00:00Z',
  });

  assert.equal(rechecked.profile.levels[topic.id], 'shaky');
  assert.match(rechecked.lastAction, /re-check|shaky/i);
});

test('learner override wins, records note alongside original verdict, and updates Mastery level', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const assessed = assessExplanation({
    state: picked,
    topic,
    response: 'borderline answer',
    scores: scores({ Mechanism: 'partial', Boundaries: 'partial' }),
    timestamp: '2026-12-15T10:00:00Z',
  });
  assert.equal(assessed.profile.levels[topic.id], 'shaky');
  const originalVerdict = assessed.profile.evidence[0].verdict;

  const overridden = overrideEvidence({
    state: assessed,
    topicId: topic.id,
    level: 'solid',
    note: 'Learner demonstrated understanding verbally.',
    timestamp: '2026-12-15T10:20:00Z',
  });

  assert.equal(overridden.profile.levels[topic.id], 'solid');
  assert.equal(overridden.profile.evidence[0].verdict, originalVerdict);
  assert.deepEqual(overridden.profile.evidence[0].override, {
    level: 'solid',
    note: 'Learner demonstrated understanding verbally.',
    timestamp: '2026-12-15T10:20:00Z',
  });
  assert.match(overridden.lastAction, /override/i);
});

test('reduce is a pure action seam: illegal transitions are rejected, not silently applied', () => {
  const picked = reduce(baseState(), { type: 'PICK_TOPIC', topicsById, topicId: topic.id });
  assert.equal(picked.stage, 'picked');

  const repick = reduce(picked, { type: 'PICK_TOPIC', topicsById, topicId: topic.id });
  assert.equal(repick.currentTopicId, topic.id);
  assert.equal(repick.stage, 'picked');
  assert.match(repick.lastAction, /in progress/i);

  const idle = reduce(baseState(), { type: 'ASSESS_EXPLANATION', topic, scores: scores() });
  assert.deepEqual(idle.profile.evidence, []);
  assert.match(idle.lastAction, /pick or re-check a Topic first/i);
});

test('probe fails a bare correct guess even when a stub reports application and reasoning pass', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const explained = assessExplanation({
    state: picked, topic, response: 'good', scores: scores(), timestamp: '2026-12-15T10:00:00Z',
  });
  const probed = assessProbe({
    state: explained,
    topic,
    response: 'n*m',
    probe: { application: 'pass', reasoning: 'pass', rationale: 'Correct application with reasoning.' },
    timestamp: '2026-12-15T10:10:00Z',
  });

  assert.equal(probed.profile.levels[topic.id], 'shaky');
  assert.equal(probed.profile.evidence.at(-1).verdict, 'fail');
  assert.match(probed.lastAction, /without reasoning/i);
});

test('probe fails when the judge gives no rationale for reasoning', () => {
  assert.equal(computeProbeVerdict({ application: 'pass', reasoning: 'pass', rationale: '' }, REASONED_PROBE_RESPONSE), 'fail');
  assert.equal(computeProbeVerdict(probePassed(), REASONED_PROBE_RESPONSE), 'pass');
});

test('a second failed re-check without re-picking stays shaky', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const explained = assessExplanation({
    state: picked, topic, response: 'good', scores: scores(), timestamp: '2026-12-15T10:00:00Z',
  });
  const solid = assessProbe({
    state: explained, topic, response: REASONED_PROBE_RESPONSE,
    probe: probePassed(), timestamp: '2026-12-15T10:10:00Z',
  });
  const repicked = recheckTopic({ state: solid, topicsById, topicId: topic.id });
  const firstFailure = assessExplanation({
    state: repicked, topic, response: 'now wrong',
    scores: scores({ Correctness: 'fail' }), timestamp: '2026-12-15T11:00:00Z',
  });
  assert.equal(firstFailure.profile.levels[topic.id], 'shaky');

  // A failed explanation cannot skip teaching and re-attempt the explanation or probe.
  const skippedTeach = assessExplanation({
    state: firstFailure, topic, response: 'still wrong',
    scores: scores({ Correctness: 'fail' }), timestamp: '2026-12-15T11:05:00Z',
  });
  assert.equal(skippedTeach.profile.levels[topic.id], 'shaky');
  assert.match(skippedTeach.lastAction, /teach the grounded lesson/i);
});

test('override requires a valid Mastery level, preserves earlier notes, and shows the note in the panel', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const assessed = assessExplanation({
    state: picked, topic, response: 'wrong',
    scores: scores({ Correctness: 'fail' }), timestamp: '2026-12-15T10:00:00Z',
  });

  const invalid = overrideEvidence({ state: assessed, topicId: topic.id, level: 'mastered' });
  assert.equal(invalid.profile.levels[topic.id], 'gap');
  assert.match(invalid.lastAction, /level must be one of/i);

  const missingLevel = overrideEvidence({ state: assessed, topicId: topic.id, note: 'No level' });
  assert.equal(missingLevel.profile.levels[topic.id], 'gap');
  assert.match(missingLevel.lastAction, /level must be one of/i);

  const first = overrideEvidence({
    state: assessed, topicId: topic.id, verdict: 'pass', note: 'First note',
    timestamp: '2026-12-15T10:01:00Z',
  });
  assert.equal(first.profile.levels[topic.id], 'solid');

  const second = overrideEvidence({
    state: first, topicId: topic.id, level: 'shaky', note: 'Second note',
    timestamp: '2026-12-15T10:02:00Z',
  });

  assert.equal(second.profile.levels[topic.id], 'shaky');
  assert.equal(second.profile.evidence[0].verdict, 'fail');
  assert.equal(second.profile.evidence[0].override.note, 'Second note');
  assert.equal(second.profile.evidence[0].overrideHistory[0].note, 'First note');

  const panel = formatStatePanel(second, { [topic.id]: topic });
  assert.match(panel, /Second note/);
  assert.match(panel, /First note/);
});

test('state panel shows the current prompt including the transfer probe scenario', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const explained = assessExplanation({
    state: picked, topic, response: 'good', scores: scores(), timestamp: '2026-12-15T10:00:00Z',
  });

  const panel = formatStatePanel(explained, { [topic.id]: topic });
  assert.match(panel, /Prompt:/);
  assert.ok(panel.includes(topic.probe_prompt));
});

test('probe rejection and action messages reflect the actual resulting level', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const borderline = assessExplanation({
    state: picked, topic, response: 'partly right',
    scores: scores({ Mechanism: 'partial', Boundaries: 'partial' }),
    timestamp: '2026-12-15T10:00:00Z',
  });
  const probed = assessProbe({
    state: borderline, topic, response: REASONED_PROBE_RESPONSE,
    probe: probePassed(), timestamp: '2026-12-15T10:10:00Z',
  });

  assert.equal(probed.profile.levels[topic.id], 'shaky');
  assert.match(probed.lastAction, /stays shaky/);
  assert.doesNotMatch(probed.lastAction, /\(gap\)/);
});

test('re-check is an explicit action for a solid Topic; pickTopic refuses solid Topics', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const explained = assessExplanation({
    state: picked, topic, response: 'good', scores: scores(), timestamp: '2026-12-15T10:00:00Z',
  });
  const solid = assessProbe({
    state: explained, topic, response: REASONED_PROBE_RESPONSE,
    probe: probePassed(), timestamp: '2026-12-15T10:10:00Z',
  });

  const badPick = pickTopic({ state: solid, topicsById, topicId: topic.id });
  assert.equal(badPick.stage, 'done');
  assert.match(badPick.lastAction, /already solid|re-check/i);

  const rechecking = recheckTopic({ state: solid, topicsById, topicId: topic.id });
  assert.equal(rechecking.stage, 'picked');
  assert.equal(rechecking.recheck, true);
  assert.equal(rechecking.prompt, topic.explanation_prompt);
  assert.match(formatStatePanel(rechecking, { [topic.id]: topic }), /Loop: re-check/);

  const notSolid = recheckTopic({ state: baseState(), topicsById, topicId: topic.id });
  assert.equal(notSolid.stage, 'idle');
  assert.match(notSolid.lastAction, /only a solid Topic/i);
});

test('probe rejection messages reflect the actual stage and reasoning verdict', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const failed = assessExplanation({
    state: picked, topic, response: 'wrong',
    scores: scores({ Correctness: 'fail' }), timestamp: '2026-12-15T10:00:00Z',
  });

  const skipTeach = assessProbe({
    state: failed, topic, response: REASONED_PROBE_RESPONSE,
    probe: probePassed(), timestamp: '2026-12-15T10:10:00Z',
  });
  assert.match(skipTeach.lastAction, /before teaching/i);

  const taught = teachLesson({
    state: failed, topic,
    draft: { text: 'Grounded lesson.', citations: ['cs2023-al'] },
    timestamp: '2026-12-15T10:05:00Z',
  });
  const done = assessProbe({
    state: taught, topic, response: REASONED_PROBE_RESPONSE,
    probe: probePassed(), timestamp: '2026-12-15T10:10:00Z',
  });
  const again = assessProbe({
    state: done, topic, response: REASONED_PROBE_RESPONSE,
    probe: probePassed(), timestamp: '2026-12-15T10:15:00Z',
  });
  assert.match(again.lastAction, /at stage done.*pick or re-check/i);
  assert.doesNotMatch(again.lastAction, /before an explanation/i);
});

test('probe reasoning is enforced in the core, not only by caller-supplied verdicts', () => {
  const filler = 'The quick brown fox jumps over the lazy dog and then runs away today';
  assert.equal(computeProbeVerdict(probePassed(), filler), 'fail');
  assert.equal(computeProbeVerdict(probePassed(), 'n*m'), 'fail');
  assert.equal(computeProbeVerdict(probePassed(), REASONED_PROBE_RESPONSE), 'pass');
});

test('override targets the selected Evidence record, requires a note, and preserves the original verdict', () => {
  const picked = pickTopic({ state: baseState(), topicsById, topicId: topic.id });
  const explained = assessExplanation({
    state: picked, topic, response: 'good', scores: scores(), timestamp: '2026-12-15T10:00:00Z',
  });
  const probed = assessProbe({
    state: explained, topic, response: REASONED_PROBE_RESPONSE,
    probe: probePassed(), timestamp: '2026-12-15T10:10:00Z',
  });
  const explanationId = probed.profile.evidence[0].id;
  const probeId = probed.profile.evidence[1].id;

  const noNote = overrideEvidence({ state: probed, topicId: topic.id, level: 'solid' });
  assert.match(noNote.lastAction, /note is required/i);
  assert.equal(noNote.profile.levels[topic.id], 'solid');

  const overridden = overrideEvidence({
    state: probed, topicId: topic.id, evidenceId: explanationId,
    verdict: 'borderline', note: 'Clarified verbally.', timestamp: '2026-12-15T10:20:00Z',
  });
  assert.equal(overridden.profile.evidence[0].verdict, 'pass');
  assert.equal(overridden.profile.evidence[0].override.verdict, 'borderline');
  assert.equal(overridden.profile.evidence[0].override.note, 'Clarified verbally.');
  assert.equal(overridden.profile.evidence[1].id, probeId);
  assert.equal(overridden.profile.evidence[1].override, null);
  assert.equal(overridden.profile.levels[topic.id], 'shaky');
});
