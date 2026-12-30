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

const STAGES = Object.freeze({
  IDLE: 'idle',
  PICKED: 'picked',
  NEEDS_TEACH: 'needs-teach',
  READY_FOR_PROBE: 'ready-for-probe',
  NEEDS_PROBE: 'needs-probe',
  DONE: 'done',
});

const MASTERY_LEVELS = Object.freeze(['unknown', 'gap', 'shaky', 'solid']);

const VERDICT_LEVELS = Object.freeze({ pass: 'solid', borderline: 'shaky', fail: 'gap' });

const PROMPT_BY_STAGE = Object.freeze({
  [STAGES.PICKED]: 'explanation_prompt',
  [STAGES.NEEDS_PROBE]: 'probe_prompt',
  [STAGES.READY_FOR_PROBE]: 'probe_prompt',
});

const IN_PROGRESS_REJECTION =
  'is in progress. Finish the current loop, or explicitly re-check a solid Topic.';

// One transition table: legal stages and the reason for rejecting any other stage.
const ACTION_RULES = Object.freeze({
  PICK_TOPIC: {
    stages: [STAGES.IDLE, STAGES.DONE],
    reject: (action, state) =>
      `Cannot pick ${action.topicId}: ${state.currentTopicId} ${IN_PROGRESS_REJECTION}`,
  },
  RECHECK_TOPIC: {
    stages: [STAGES.IDLE, STAGES.DONE],
    reject: (action, state) =>
      `Cannot re-check ${action.topicId}: ${state.currentTopicId} ${IN_PROGRESS_REJECTION}`,
  },
  ASSESS_EXPLANATION: {
    stages: [STAGES.PICKED],
    reject: (action, state) =>
      state.stage === STAGES.NEEDS_TEACH
        ? 'Cannot assess explanation at stage needs-teach: teach the grounded lesson before re-assessing.'
        : `Cannot assess explanation at stage ${state.stage}: pick or re-check a Topic first.`,
  },
  TEACH: {
    stages: [STAGES.NEEDS_TEACH],
    reject: (_action, state) =>
      state.stage === STAGES.PICKED
        ? 'Cannot teach before assessment: assess the explanation first to find a Knowledge gap.'
        : `Cannot teach at stage ${state.stage}: teaching happens only after a Knowledge gap is found. Pick or re-check a Topic first.`,
  },
  ASSESS_PROBE: {
    stages: [STAGES.NEEDS_PROBE, STAGES.READY_FOR_PROBE],
    reject: (_action, state) =>
      state.stage === STAGES.PICKED
        ? 'Cannot assess probe before an explanation at stage picked: assess the explanation first.'
        : state.stage === STAGES.NEEDS_TEACH
          ? 'Cannot assess probe before teaching at stage needs-teach: teach the grounded lesson first.'
          : `Cannot assess probe at stage ${state.stage}: pick or re-check a Topic first.`,
  },
  REQUEST_CLARIFICATION: {
    stages: [STAGES.PICKED],
    reject: (_action, state) => `Cannot clarify at stage ${state.stage}.`,
  },
});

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
    stage: STAGES.IDLE,
    recheck: false,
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
    plan: [...(state.plan ?? [])],
    blocked: [...(state.blocked ?? [])],
    clarificationQuestions: [...(state.clarificationQuestions ?? [])],
  };
}

function refreshPlans(next, topics) {
  const allTopics = topics ?? [];
  if (allTopics.length > 0) {
    next.plan = planNextUp({ profile: next.profile, topics: allTopics });
    next.blocked = blockedTopics({ profile: next.profile, topics: allTopics });
  }
  return next;
}

function setStage(next, stage, topic, lastAction) {
  const promptField = PROMPT_BY_STAGE[stage];
  next.stage = stage;
  next.currentTopicId = (promptField || stage === STAGES.NEEDS_TEACH) ? topic.id : null;
  next.prompt = promptField ? topic[promptField] : null;
  next.clarificationsRemaining = stage === STAGES.PICKED ? 1 : 0;
  next.clarificationQuestions = [];
  next.lastAction = lastAction;
  return next;
}

function reject(state, reason) {
  const next = cloneState(state);
  next.lastAction = reason;
  return next;
}

function lastExplanationFor(state, topicId) {
  return [...(state.profile.evidence ?? [])]
    .reverse()
    .find((e) => e.topicId === topicId && e.kind === 'explanation');
}

function appendEvidence(next, fields) {
  next.profile.evidence.push({
    id: `ev-${next.profile.evidence.length + 1}`,
    ...fields,
    override: null,
  });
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

const REASONING_MARKERS = /\b(because|since|therefore|thus|hence|instead|rather|trade-?offs?|would|so)\b/gi;

function hasProbeReasoning(response) {
  const text = String(response ?? '').trim();
  if (text.split(/\s+/).filter(Boolean).length < 8) return false;
  // A bare correct guess or filler sentence is not reasoning about the scenario.
  const markers = text.match(REASONING_MARKERS) ?? [];
  return markers.length >= 2 || (markers.length >= 1 && /[,;]/.test(text));
}

export function computeProbeVerdict(probe, response) {
  if (probe?.application !== 'pass' || probe?.reasoning !== 'pass') return 'fail';
  if (!String(probe?.rationale ?? '').trim()) return 'fail';
  if (!hasProbeReasoning(response)) return 'fail';
  return 'pass';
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

function beginTopic(state, topic, next, isRecheck) {
  next.recheck = isRecheck;
  const verb = isRecheck ? 'Re-checking' : 'Picked';
  return setStage(
    next,
    STAGES.PICKED,
    topic,
    `${verb} ${topic.concept}. Explain it in your own words: what it is, how/why it works, and a concrete example. No multiple choice. If your answer is ambiguous, I will ask at most one clarifying follow-up.`,
  );
}

export function reduce(state, action) {
  const rule = ACTION_RULES[action?.type];
  if (rule && !rule.stages.includes(state.stage)) {
    return reject(state, rule.reject(action, state));
  }

  switch (action.type) {
    case 'PICK_TOPIC':
    case 'RECHECK_TOPIC': {
      const { topicsById, topicId } = action;
      const topic = topicsById?.[topicId];
      if (!topic) return reject(state, `Cannot pick ${topicId}: unknown Topic.`);
      if (!isReady(topic, state.profile)) {
        return reject(state, `Cannot pick ${topic.id}: unmet prerequisites.`);
      }
      const isSolid = (state.profile.levels[topic.id] ?? 'unknown') === 'solid';
      if (action.type === 'PICK_TOPIC' && isSolid) {
        return reject(state, `Cannot pick ${topic.id}: Topic is already solid. Request a re-check instead.`);
      }
      if (action.type === 'RECHECK_TOPIC' && !isSolid) {
        return reject(state, `Cannot re-check ${topic.id}: only a solid Topic can be re-checked.`);
      }
      const next = cloneState(state);
      return beginTopic(state, topic, next, action.type === 'RECHECK_TOPIC');
    }

    case 'REQUEST_CLARIFICATION': {
      if (state.currentTopicId !== action.topicId) {
        return reject(state, `Cannot clarify ${action.topicId}: Topic is not the current Topic.`);
      }
      if ((state.clarificationsRemaining ?? 0) <= 0) {
        return reject(state, 'Cannot ask another clarifying follow-up: at most one clarifying follow-up is allowed.');
      }
      const next = cloneState(state);
      next.clarificationQuestions.push(action.question);
      next.clarificationsRemaining = 0;
      next.lastAction = 'Asked one clarifying follow-up. No hints or teaching during assessment.';
      return next;
    }

    case 'ASSESS_EXPLANATION': {
      const { topic, topics } = action;
      if (!topic) throw new Error('assessExplanation requires a Topic.');
      if (state.currentTopicId !== topic.id) {
        return reject(state, `Cannot assess ${topic.id}: Topic is not the current Topic.`);
      }
      const resolvedScores = action.scores ?? action.judgement?.scores;
      if (!Array.isArray(resolvedScores)) {
        return reject(state, 'Cannot assess explanation: judge port returned no per-dimension scores.');
      }
      const verdict = computeVerdict(resolvedScores);
      const isRecheck = Boolean(state.recheck);
      const resultingLevel = verdict === 'fail' && !isRecheck ? 'gap' : 'shaky';
      const nextStage = verdict === 'fail' ? STAGES.NEEDS_TEACH : STAGES.NEEDS_PROBE;
      const verb = isRecheck ? 'Re-checked explanation' : 'Assessed explanation';
      let actionText;
      if (verdict === 'fail') {
        actionText = `${verb} for ${topic.concept}: fail (${resultingLevel}). Teaching needed before probe.`;
      } else if (verdict === 'borderline') {
        actionText = `${verb} for ${topic.concept}: borderline (shaky). Ready for transfer probe.`;
      } else {
        actionText = `${verb} for ${topic.concept}: pass (shaky until probe passes). Ready for transfer probe.`;
      }

      const next = cloneState(state);
      appendEvidence(next, {
        kind: 'explanation',
        topicId: topic.id,
        spineVersion: topic.spine_version,
        rubricVersion: topic.rubric_version,
        timestamp: action.timestamp,
        prompt: state.prompt ?? topic.explanation_prompt,
        response: action.response,
        scores: resolvedScores.map((score) => ({
          dimension: score.dimension,
          result: score.result,
          rationale: score.rationale,
        })),
        verdict,
        resultingLevel,
      });
      next.profile.levels[topic.id] = resultingLevel;
      setStage(next, nextStage, topic, actionText);
      return refreshPlans(next, topics);
    }

    case 'TEACH': {
      const { topic, draft, timestamp, topics } = action;
      if (state.currentTopicId !== topic?.id) {
        return reject(state, `Cannot teach ${topic?.id ?? 'unknown'}: Topic is not the current Topic.`);
      }
      const validation = validateLessonDraft({ topic, draft });
      if (!validation.ok) {
        return reject(state, `Rejected lesson draft: ${validation.reason}`);
      }
      const next = cloneState(state);
      const lessons = next.profile.lessons;
      const existingIdx = lessons.findIndex((l) => l.topicId === topic.id);
      const citations = [...new Set((draft?.citations ?? []).map(String))];
      let message;
      if (existingIdx >= 0 && lessons[existingIdx].spineVersion === topic.spine_version) {
        message = `Reused saved lesson for ${topic.concept} (same spine version). Ready for transfer probe.`;
      } else {
        const lesson = {
          topicId: topic.id,
          spineVersion: topic.spine_version,
          rubricVersion: topic.rubric_version,
          citedResourceIds: citations,
          generatedAt: timestamp,
          text: String(draft?.text ?? ''),
        };
        if (existingIdx >= 0) lessons[existingIdx] = lesson;
        else lessons.push(lesson);
        message = `Saved grounded lesson for ${topic.concept} citing ${citations.join(', ')}. Ready for transfer probe.`;
      }
      setStage(next, STAGES.READY_FOR_PROBE, topic, message);
      return refreshPlans(next, topics);
    }

    case 'ASSESS_PROBE': {
      const { topic, topics, response, timestamp } = action;
      if (!topic) throw new Error('assessProbe requires a Topic.');
      if (state.currentTopicId !== topic.id) {
        return reject(state, `Cannot assess probe for ${topic.id}: Topic is not the current Topic.`);
      }
      const application = action.probe?.application ?? 'fail';
      const reasoning = action.probe?.reasoning ?? 'fail';
      const rationale = String(action.probe?.rationale ?? '').trim();
      const verdict = computeProbeVerdict({ application, reasoning, rationale }, response);
      const explanation = lastExplanationFor(state, topic.id);
      const explanationVerdict = explanation?.override?.verdict ?? explanation?.verdict ?? null;
      const explanationWasPass = explanationVerdict === 'pass';
      const resultingLevel =
        explanationWasPass && verdict === 'pass'
          ? 'solid'
          : (state.profile.levels[topic.id] ?? 'gap');

      let message;
      if (explanationWasPass && verdict === 'pass') {
        message = `Assessed transfer probe for ${topic.concept}: pass (solid). Explanation and probe both passed.`;
      } else if (!explanationWasPass && verdict === 'pass') {
        message = `Assessed transfer probe for ${topic.concept}: pass, but explanation was not a pass — mastery stays ${resultingLevel}.`;
      } else if (application === 'pass' && verdict === 'fail') {
        message = `Assessed transfer probe for ${topic.concept}: fail (stays ${resultingLevel}). A correct answer without reasoning fails the probe.`;
      } else {
        message = `Assessed transfer probe for ${topic.concept}: fail (stays ${resultingLevel}).`;
      }

      const next = cloneState(state);
      appendEvidence(next, {
        kind: 'probe',
        topicId: topic.id,
        spineVersion: topic.spine_version,
        rubricVersion: topic.rubric_version,
        timestamp,
        prompt: state.prompt ?? topic.probe_prompt,
        response,
        scores: [
          { dimension: 'Application', result: application, rationale },
          { dimension: 'Reasoning', result: reasoning, rationale },
        ],
        verdict,
        rationale,
        resultingLevel,
      });
      next.profile.levels[topic.id] = resultingLevel;
      next.recheck = false;
      setStage(next, STAGES.DONE, topic, message);
      return refreshPlans(next, topics);
    }

    case 'OVERRIDE_EVIDENCE': {
      const { topicId, level, verdict, note, timestamp, topics, evidenceId, kind } = action;
      if (verdict != null && !(verdict in VERDICT_LEVELS)) {
        return reject(state, `Cannot override ${topicId}: unknown verdict ${verdict}.`);
      }
      const effectiveLevel = level ?? (verdict != null ? VERDICT_LEVELS[verdict] : null);
      if (!MASTERY_LEVELS.includes(effectiveLevel)) {
        return reject(state, `Cannot override ${topicId}: level must be one of ${MASTERY_LEVELS.join(', ')}.`);
      }
      const overrideNote = String(note ?? '').trim();
      if (!overrideNote) {
        return reject(state, `Cannot override ${topicId}: a recorded note is required.`);
      }
      if (kind != null && !['explanation', 'probe'].includes(kind)) {
        return reject(state, `Cannot override ${topicId}: unknown Evidence kind ${kind}.`);
      }
      const evidence = state.profile.evidence ?? [];
      let targetIndex = -1;
      for (let i = evidence.length - 1; i >= 0; i--) {
        const record = evidence[i];
        if (record.topicId !== topicId) continue;
        if (evidenceId != null && record.id !== evidenceId) continue;
        if (kind != null && record.kind !== kind) continue;
        targetIndex = i;
        break;
      }
      if (targetIndex === -1) {
        return reject(state, `Cannot override ${topicId}: no matching Evidence record found.`);
      }
      const record = { ...evidence[targetIndex] };
      const previousOverride = record.override ?? null;
      if (previousOverride) {
        record.overrideHistory = [...(record.overrideHistory ?? []), previousOverride];
      }
      record.resultingLevel = effectiveLevel;
      record.override = {
        level: effectiveLevel,
        ...(verdict != null ? { verdict } : {}),
        note: overrideNote,
        timestamp: timestamp ?? null,
      };
      const next = cloneState(state);
      next.profile.evidence[targetIndex] = record;
      next.profile.levels[topicId] = effectiveLevel;
      next.lastAction = `Learner override for ${topicId}: set to ${effectiveLevel}. Original verdict (${record.verdict}) preserved.`;
      return refreshPlans(next, topics);
    }

    case 'REPORT_SELF_REPORT': {
      const { topicId, value, timestamp, topics } = action;
      const next = cloneState(state);
      if (next.profile.levels[topicId] == null) {
        // Keep unknown topics explicit if a caller reports before initialization.
        next.profile.levels[topicId] = 'unknown';
      }
      next.profile.self_reports[topicId] = { value, timestamp };
      // Explicitly do not create Evidence and do not set a Mastery level.
      next.lastAction = `Recorded self-report for ${topicId}: ${value}. Self-report does not count as Evidence.`;
      return refreshPlans(next, topics);
    }

    default:
      return reject(state, `Unknown action ${action?.type ?? 'undefined'}.`);
  }
}

export function pickTopic({ state, topicsById, topicId }) {
  return reduce(state, { type: 'PICK_TOPIC', topicsById, topicId });
}

export function recheckTopic({ state, topicsById, topicId }) {
  return reduce(state, { type: 'RECHECK_TOPIC', topicsById, topicId });
}

export function requestClarification({ state, topicId, question }) {
  return reduce(state, { type: 'REQUEST_CLARIFICATION', topicId, question });
}

export function assessExplanation({ state, topic, topics, response, scores, judgement, timestamp }) {
  return reduce(state, { type: 'ASSESS_EXPLANATION', topic, topics, response, scores, judgement, timestamp });
}

export function teachLesson({ state, topic, draft, timestamp, topics }) {
  return reduce(state, { type: 'TEACH', topic, draft, timestamp, topics });
}

export function assessProbe({ state, topic, topics, response, probe, timestamp }) {
  return reduce(state, { type: 'ASSESS_PROBE', topic, topics, response, probe, timestamp });
}

export function overrideEvidence({ state, ...action }) {
  return reduce(state, { type: 'OVERRIDE_EVIDENCE', ...action });
}

export function reportSelfReport({ state, topicId, value, timestamp, topics }) {
  return reduce(state, { type: 'REPORT_SELF_REPORT', topicId, value, timestamp, topics });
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
      const notes = [...(record.overrideHistory ?? []), record.override]
        .filter(Boolean)
        .map((entry) => entry.note)
        .filter(Boolean)
        .join('; ');
      const override = record.override
        ? ` [override: ${record.override.level}${notes ? ` — ${notes}` : ''}]`
        : '';
      lines.push(`  - ${label}: ${record.kind ?? 'explanation'}, ${record.verdict} -> ${record.resultingLevel}${override}`);
    }
  }
  if (state.recheck) {
    lines.push('');
    lines.push('Loop: re-check of a solid Topic.');
  }
  if (state.prompt) {
    lines.push('');
    lines.push(`Prompt: ${state.prompt}`);
  }
  lines.push('');
  lines.push(`Last action: ${state.lastAction}`);
  return lines.join('\n');
}
