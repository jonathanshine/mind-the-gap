export function blankProfile(topics) {
  return {
    levels: Object.fromEntries(topics.map((topic) => [topic.id, 'unknown'])),
    self_reports: {},
    evidence: [],
    lessons: [],
  };
}

export function validateTopicGraph(topics) {
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  const state = new Map(); // unvisited/visiting/done
  const stack = [];

  function visit(id) {
    const mark = state.get(id);
    if (mark === 'done') return;
    if (mark === 'visiting') {
      const cycleStart = stack.indexOf(id);
      const cycle = [...stack.slice(cycleStart), id];
      throw new Error(`Topic graph contains a prerequisite cycle: ${cycle.join(' -> ')}`);
    }
    state.set(id, 'visiting');
    stack.push(id);
    const topic = byId.get(id);
    const prereqs = topic?.prerequisites ?? [];
    for (const prereqId of prereqs) {
      if (!byId.has(prereqId)) {
        throw new Error(`Topic graph references unknown prerequisite: ${prereqId} (required by ${id})`);
      }
      visit(prereqId);
    }
    stack.pop();
    state.set(id, 'done');
  }

  for (const topic of topics) visit(topic.id);
  return true;
}

function isReady(topic, profile) {
  return topic.prerequisites.every((id) => profile.levels[id] === 'solid');
}

const NEED_RANK = { unknown: 3, gap: 2, shaky: 1, solid: 0 };

function needRank(level) {
  return NEED_RANK[level] ?? 0;
}

function unlockImpact(topicId, topics, profile) {
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  const dependents = new Map(topics.map((topic) => [topic.id, []]));
  for (const topic of topics) {
    for (const prereq of topic.prerequisites ?? []) {
      if (!dependents.has(prereq)) dependents.set(prereq, []);
      dependents.get(prereq).push(topic.id);
    }
  }
  const seen = new Set();
  const queue = [...(dependents.get(topicId) ?? [])];
  while (queue.length > 0) {
    const next = queue.shift();
    if (seen.has(next)) continue;
    const depTopic = byId.get(next);
    const depLevel = profile.levels[next] ?? 'unknown';
    if (depLevel === 'solid') continue; // not a not-solid dependent to unlock
    seen.add(next);
    for (const child of dependents.get(next) ?? []) queue.push(child);
  }
  return seen.size;
}

function reasonFor(topic, profile, topics) {
  const level = profile.levels[topic.id] ?? 'unknown';
  const readiness = isReady(topic, profile) ? 'ready' : 'blocked';
  const prereqs =
    topic.prerequisites.length === 0
      ? 'no prerequisites'
      : `prerequisites: ${topic.prerequisites.join(', ')}`;
  const impact = unlockImpact(topic.id, topics, profile);
  return `${level}, ${readiness}, ${prereqs}, unlocks ${impact}`;
}

export function planNextUp({ profile, topics }) {
  const approved = topics.filter((topic) => topic.status === 'approved');
  return approved
    .filter((topic) => (profile.levels[topic.id] ?? 'unknown') !== 'solid')
    .map((topic) => {
      const ready = isReady(topic, profile);
      const level = profile.levels[topic.id] ?? 'unknown';
      return {
        topicId: topic.id,
        concept: topic.concept,
        level,
        ready,
        unlockImpact: unlockImpact(topic.id, approved, profile),
        reason: reasonFor(topic, profile, approved),
      };
    })
    .filter((entry) => entry.ready)
    .sort((a, b) => {
      const needDiff = needRank(b.level) - needRank(a.level);
      if (needDiff !== 0) return needDiff;
      const impactDiff = (b.unlockImpact ?? 0) - (a.unlockImpact ?? 0);
      if (impactDiff !== 0) return impactDiff;
      return a.topicId.localeCompare(b.topicId);
    });
}

function unmetPrerequisiteChain(topic, topicsById, profile, seen = new Set()) {
  const chain = [];
  for (const prereqId of topic.prerequisites ?? []) {
    if ((profile.levels[prereqId] ?? 'unknown') === 'solid') continue;
    if (seen.has(prereqId)) continue;
    seen.add(prereqId);
    chain.push(prereqId);
    const prereqTopic = topicsById.get(prereqId);
    if (prereqTopic) {
      for (const nested of unmetPrerequisiteChain(prereqTopic, topicsById, profile, seen)) {
        if (!chain.includes(nested)) chain.push(nested);
      }
    }
  }
  return chain;
}

export function blockedTopics({ profile, topics }) {
  const approved = topics.filter((topic) => topic.status === 'approved');
  const byId = new Map(approved.map((topic) => [topic.id, topic]));
  return approved
    .filter((topic) => (profile.levels[topic.id] ?? 'unknown') !== 'solid')
    .filter((topic) => !isReady(topic, profile))
    .map((topic) => ({
      topicId: topic.id,
      concept: topic.concept,
      level: profile.levels[topic.id] ?? 'unknown',
      ready: false,
      unmetPrerequisiteChain: unmetPrerequisiteChain(topic, byId, profile),
      reason: `blocked, unmet prerequisites: ${unmetPrerequisiteChain(topic, byId, profile).join(' -> ')}`,
    }))
    .sort((a, b) => a.topicId.localeCompare(b.topicId));
}

export function startSession({ topics }) {
  validateTopicGraph(topics);
  const profile = blankProfile(topics);
  return {
    profile,
    plan: planNextUp({ profile, topics }),
    blocked: blockedTopics({ profile, topics }),
    lastAction: 'Started session on a blank profile.',
    currentTopicId: null,
    prompt: null,
    stage: 'idle',
    signals: { explanation: null, probe: null },
    clarificationsRemaining: 0,
    clarificationQuestions: [],
  };
}

function cloneState(state) {
  return {
    ...state,
    profile: {
      ...state.profile,
      levels: { ...state.profile.levels },
      self_reports: { ...(state.profile.self_reports ?? {}) },
      evidence: [...(state.profile.evidence ?? [])],
      lessons: Array.isArray(state.profile.lessons) ? [...state.profile.lessons] : [],
    },
    signals: { ...(state.signals ?? { explanation: null, probe: null }) },
    plan: [...(state.plan ?? [])],
    blocked: [...(state.blocked ?? [])],
    clarificationQuestions: [...(state.clarificationQuestions ?? [])],
  };
}

export function pickTopic({ state, topicsById, topicId }) {
  const topic = topicsById[topicId];
  if (!topic) {
    return { ...cloneState(state), lastAction: `Cannot pick ${topicId}: unknown Topic.` };
  }
  if (!isReady(topic, state.profile)) {
    return { ...cloneState(state), lastAction: `Cannot pick ${topic.id}: unmet prerequisites.` };
  }
  const next = cloneState(state);
  next.currentTopicId = topic.id;
  next.prompt = topic.explanation_prompt;
  next.stage = 'picked';
  next.signals = { explanation: null, probe: null };
  next.clarificationsRemaining = 1;
  next.clarificationQuestions = [];
  next.lastAction = `Picked ${topic.concept}. Explain it in your own words: what it is, how/why it works, and a concrete example. No multiple choice. If your answer is ambiguous, I will ask at most one clarifying follow-up.`;
  return next;
}

export function requestClarification({ state, topicId, question }) {
  const next = cloneState(state);
  if (state.currentTopicId !== topicId) {
    next.lastAction = `Cannot clarify ${topicId}: Topic is not the current Topic.`;
    return next;
  }
  if ((state.clarificationsRemaining ?? 0) <= 0) {
    next.lastAction = 'Cannot ask another clarifying follow-up: at most one clarifying follow-up is allowed.';
    return next;
  }
  next.clarificationQuestions.push(question);
  next.clarificationsRemaining = 0;
  next.lastAction = 'Asked one clarifying follow-up. No hints or teaching during assessment.';
  return next;
}

export function computeVerdict(scores) {
  const byDimension = new Map(scores.map((score) => [score.dimension, score.result]));
  // Correctness fail gives overall fail. Any fail on other dimensions also fails.
  if ([...byDimension.values()].some((result) => result === 'fail')) return 'fail';
  const nonCorrectnessPartials = [...byDimension.entries()].filter(
    ([dimension, result]) => dimension !== 'Correctness' && result === 'partial',
  ).length;
  if (nonCorrectnessPartials > 1) return 'borderline';
  return 'pass';
}

function levelFromExplanation(verdict) {
  if (verdict === 'fail') return 'gap';
  if (verdict === 'borderline') return 'shaky';
  // pass without a probe
  return 'shaky';
}

export function validateLessonDraft({ topic, draft }) {
  const text = String(draft?.text ?? '');
  const citations = Array.isArray(draft?.citations) ? draft.citations.map(String) : [];
  if (/https?:\/\//i.test(text)) {
    return { ok: false, reason: 'A raw URL appeared in generated text. Cite spine resource ids only.' };
  }
  const allowed = new Set((topic?.resources ?? []).map((r) => r.id));
  const unknown = citations.filter((id) => !allowed.has(id));
  if (unknown.length > 0) {
    const uniq = [...new Set(unknown)].sort();
    return {
      ok: false,
      reason: `Citation(s) not in this topic's spine: ${uniq.join(', ')}. LLM cannot introduce resources.`,
    };
  }
  if (citations.length === 0) {
    return { ok: false, reason: 'Lesson has no spine citations. Every claim needs a resource id.' };
  }
  return { ok: true };
}

export function teachLesson({ state, topic, draft, timestamp }) {
  const next = cloneState(state);
  if (state.currentTopicId !== topic?.id) {
    next.lastAction = `Cannot teach ${topic?.id ?? 'unknown'}: Topic is not the current Topic.`;
    return next;
  }
  if (state.stage !== 'needs-teach' && state.stage !== 'ready-for-probe') {
    next.lastAction = 'Cannot teach before assessment: assess the explanation first to find a Knowledge gap.';
    return next;
  }
  const validation = validateLessonDraft({ topic, draft });
  if (!validation.ok) {
    next.lastAction = `Rejected lesson draft: ${validation.reason}`;
    return next;
  }
  const lessons = Array.isArray(next.profile.lessons) ? [...next.profile.lessons] : [];
  const existingIdx = lessons.findIndex((l) => l.topicId === topic.id);
  const citations = Array.isArray(draft?.citations) ? draft.citations.map(String) : [];
  const uniqueCitations = [...new Set(citations)];
  if (existingIdx >= 0 && lessons[existingIdx].spineVersion === topic.spine_version) {
    next.profile.lessons = lessons;
    next.stage = 'ready-for-probe';
    next.prompt = topic.probe_prompt;
    next.lastAction = `Reused saved lesson for ${topic.concept} (same spine version). Ready for transfer probe.`;
    return next;
  }
  const lesson = {
    topicId: topic.id,
    spineVersion: topic.spine_version,
    rubricVersion: topic.rubric_version,
    citedResourceIds: uniqueCitations,
    generatedAt: timestamp,
    text: String(draft?.text ?? ''),
  };
  if (existingIdx >= 0) {
    lessons[existingIdx] = lesson;
  } else {
    lessons.push(lesson);
  }
  next.profile.lessons = lessons;
  next.stage = 'ready-for-probe';
  next.prompt = topic.probe_prompt;
  next.lastAction = `Saved grounded lesson for ${topic.concept} citing ${uniqueCitations.join(', ')}. Ready for transfer probe.`;
  return next;
}

export function assessExplanation({ state, topic, topics, response, scores, judgement, timestamp }) {
  if (!topic) throw new Error('assessExplanation requires a Topic.');
  const next = cloneState(state);
  if (state.currentTopicId !== topic.id) {
    next.lastAction = `Cannot assess ${topic.id}: Topic is not the current Topic.`;
    return next;
  }
  const allowed = new Set(['picked', 'needs-teach', 'ready-for-probe', 'needs-probe']);
  if (!allowed.has(state.stage)) {
    next.lastAction = `Cannot assess explanation for ${topic.concept}: not in a stage that accepts explanation assessment.`;
    return next;
  }
  const resolvedScores = scores ?? judgement?.scores;
  if (!Array.isArray(resolvedScores)) {
    next.lastAction = 'Cannot assess explanation: judge port returned no per-dimension scores.';
    return next;
  }
  const verdict = computeVerdict(resolvedScores);
  const wasSolid = (state.profile.levels[topic.id] ?? 'unknown') === 'solid';
  const hasPriorExplanation = (state.profile.evidence ?? []).some(
    (e) => e.topicId === topic.id && e.kind === 'explanation',
  );
  const isRecheck = wasSolid || (hasPriorExplanation && state.signals?.explanation == null);

  let resultingLevel;
  let nextStage;
  let nextPrompt;
  let action;
  if (verdict === 'fail') {
    // A re-check that fails moves a solid Topic back to shaky (not gap).
    resultingLevel = wasSolid ? 'shaky' : 'gap';
    nextStage = 'needs-teach';
    nextPrompt = null;
    action = isRecheck
      ? `Re-checked explanation for ${topic.concept}: fail (${resultingLevel}). Teaching needed before probe.`
      : `Assessed explanation for ${topic.concept}: fail (gap). Teaching needed before probe.`;
  } else if (verdict === 'borderline') {
    resultingLevel = 'shaky';
    nextStage = 'needs-probe';
    nextPrompt = topic.probe_prompt;
    action = isRecheck
      ? `Re-checked explanation for ${topic.concept}: borderline (shaky). Ready for transfer probe.`
      : `Assessed explanation for ${topic.concept}: borderline (shaky). Ready for transfer probe.`;
  } else {
    // pass without a passed probe (or recheck pass keeps level pending probe)
    resultingLevel = 'shaky';
    nextStage = 'needs-probe';
    nextPrompt = topic.probe_prompt;
    action = isRecheck
      ? `Re-checked explanation for ${topic.concept}: pass (shaky until probe passes). Ready for transfer probe.`
      : `Assessed explanation for ${topic.concept}: pass (shaky until probe passes). Ready for transfer probe.`;
  }

  const evidence = {
    kind: 'explanation',
    topicId: topic.id,
    spineVersion: topic.spine_version,
    rubricVersion: topic.rubric_version,
    timestamp,
    prompt: state.prompt ?? topic.explanation_prompt,
    response,
    scores: resolvedScores.map((score) => ({
      dimension: score.dimension,
      result: score.result,
      rationale: score.rationale,
    })),
    verdict,
    resultingLevel,
    override: null,
  };

  next.profile.evidence.push(evidence);
  next.profile.levels[topic.id] = resultingLevel;
  next.signals = { explanation: { verdict, resultingLevel }, probe: null };
  next.stage = nextStage;
  next.prompt = nextPrompt;
  next.clarificationsRemaining = 0;
  next.clarificationQuestions = [];
  next.lastAction = action;

  const allTopics = topics ?? [];
  if (allTopics.length > 0) {
    next.plan = planNextUp({ profile: next.profile, topics: allTopics });
    next.blocked = blockedTopics({ profile: next.profile, topics: allTopics });
  }
  return next;
}

export function computeProbeVerdict(probe) {
  if (!probe) return 'fail';
  if (probe.application === 'pass' && probe.reasoning === 'pass') return 'pass';
  return 'fail';
}

export function assessProbe({ state, topic, topics, response, probe, timestamp }) {
  if (!topic) throw new Error('assessProbe requires a Topic.');
  const next = cloneState(state);
  if (state.currentTopicId !== topic.id) {
    next.lastAction = `Cannot assess probe for ${topic.id}: Topic is not the current Topic.`;
    return next;
  }
  const allowed = new Set(['needs-probe', 'ready-for-probe']);
  if (!allowed.has(state.stage)) {
    next.lastAction = `Cannot assess probe before an explanation for ${topic.concept}. Assess the explanation first.`;
    return next;
  }
  const verdict = computeProbeVerdict(probe);
  const explanationVerdict = state.signals?.explanation?.verdict ?? null;
  const explanationWasPass = explanationVerdict === 'pass';
  const resultingLevel = explanationWasPass && verdict === 'pass' ? 'solid' : state.profile.levels[topic.id] ?? 'gap';

  const evidence = {
    kind: 'probe',
    topicId: topic.id,
    spineVersion: topic.spine_version,
    rubricVersion: topic.rubric_version,
    timestamp,
    prompt: state.prompt ?? topic.probe_prompt,
    response,
    scores: [
      { dimension: 'Application', result: probe?.application ?? 'fail', rationale: probe?.rationale ?? '' },
      { dimension: 'Reasoning', result: probe?.reasoning ?? 'fail', rationale: probe?.rationale ?? '' },
    ],
    probe: {
      application: probe?.application ?? 'fail',
      reasoning: probe?.reasoning ?? 'fail',
      rationale: probe?.rationale ?? '',
    },
    verdict,
    rationale: probe?.rationale ?? '',
    resultingLevel,
    override: null,
  };

  next.profile.evidence.push(evidence);
  next.profile.levels[topic.id] = resultingLevel;
  next.signals = { ...next.signals, probe: { verdict } };
  next.stage = 'done';
  next.prompt = null;
  next.currentTopicId = null;
  next.clarificationsRemaining = 0;
  next.clarificationQuestions = [];

  if (explanationWasPass && verdict === 'pass') {
    next.lastAction = `Assessed transfer probe for ${topic.concept}: pass (solid). Explanation and probe both passed.`;
  } else if (!explanationWasPass && verdict === 'pass') {
    next.lastAction = `Assessed transfer probe for ${topic.concept}: pass, but explanation was not a pass — mastery stays ${resultingLevel} (gap).`;
  } else if (explanationWasPass && verdict === 'fail') {
    next.lastAction = `Assessed transfer probe for ${topic.concept}: fail (stays ${resultingLevel}). A correct answer without reasoning fails the probe.`;
  } else {
    next.lastAction = `Assessed transfer probe for ${topic.concept}: fail (stays ${resultingLevel}).`;
  }

  const allTopics = topics ?? [];
  if (allTopics.length > 0) {
    next.plan = planNextUp({ profile: next.profile, topics: allTopics });
    next.blocked = blockedTopics({ profile: next.profile, topics: allTopics });
  }
  return next;
}

export function overrideEvidence({ state, topicId, level, note, timestamp, topics }) {
  const next = cloneState(state);
  const evidence = [...(next.profile.evidence ?? [])];
  const idx = [...evidence].reverse().findIndex((e) => e.topicId === topicId);
  if (idx === -1) {
    next.lastAction = `Cannot override ${topicId}: no Evidence record found.`;
    return next;
  }
  const realIdx = evidence.length - 1 - idx;
  const record = { ...evidence[realIdx] };
  record.override = { level, note: note ?? '', timestamp: timestamp ?? null };
  evidence[realIdx] = record;
  next.profile.evidence = evidence;
  if (level) next.profile.levels[topicId] = level;
  next.lastAction = `Learner override for ${topicId}: set to ${level}. Original verdict preserved.`;
  const allTopics = topics ?? [];
  if (allTopics.length > 0) {
    next.plan = planNextUp({ profile: next.profile, topics: allTopics });
    next.blocked = blockedTopics({ profile: next.profile, topics: allTopics });
  }
  return next;
}

export function reportSelfReport({ state, topicId, value, timestamp, topics }) {
  const next = cloneState(state);
  if (next.profile.levels[topicId] == null) {
    // Keep unknown topics explicit if a caller reports before initialization.
    next.profile.levels[topicId] = 'unknown';
  }
  next.profile.self_reports[topicId] = { value, timestamp };
  // Explicitly do not create Evidence and do not set a Mastery level.
  next.lastAction = `Recorded self-report for ${topicId}: ${value}. Self-report does not count as Evidence.`;
  const allTopics = topics ?? [];
  if (allTopics.length > 0) {
    next.plan = planNextUp({ profile: next.profile, topics: allTopics });
    next.blocked = blockedTopics({ profile: next.profile, topics: allTopics });
  }
  return next;
}

export function formatStatePanel(state, topicsById = {}) {
  const lines = [];
  lines.push('Mind the Gap — session');
  lines.push('');
  lines.push('Mastery levels:');
  const entries = Object.entries(state.profile.levels);
  if (entries.length === 0) {
    lines.push('  (none)');
  } else {
    for (const [topicId, level] of entries) {
      const label = topicsById[topicId]?.concept ?? topicId;
      lines.push(`  - ${label}: ${level}`);
    }
  }
  lines.push('');
  lines.push('Next up:');
  if (state.plan.length === 0) {
    lines.push('  (none)');
  } else {
    for (const entry of state.plan) {
      lines.push(`  - ${entry.concept} (${entry.topicId}) — ${entry.reason}`);
    }
  }
  lines.push('');
  lines.push('Blocked:');
  const blocked = state.blocked ?? [];
  if (blocked.length === 0) {
    lines.push('  (none)');
  } else {
    for (const entry of blocked) {
      const label = topicsById[entry.topicId]?.concept ?? entry.concept ?? entry.topicId;
      const chain = (entry.unmetPrerequisiteChain ?? []).map((id) => topicsById[id]?.concept ?? id);
      const chainText = chain.length > 0 ? chain.join(' -> ') : 'unmet prerequisites';
      lines.push(`  - ${label} (${entry.topicId}) — unmet prerequisites: ${chainText}`);
    }
  }
  lines.push('');
  lines.push('Evidence:');
  const evidence = state.profile.evidence ?? [];
  if (evidence.length === 0) {
    lines.push('  (none)');
  } else {
    for (const record of evidence) {
      const label = topicsById[record.topicId]?.concept ?? record.topicId;
      lines.push(`  - ${label}: ${record.verdict} -> ${record.resultingLevel}`);
    }
  }
  lines.push('');
  lines.push(`Last action: ${state.lastAction}`);
  return lines.join('\n');
}
