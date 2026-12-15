export function blankProfile(topics) {
  return {
    levels: Object.fromEntries(topics.map((topic) => [topic.id, 'unknown'])),
    self_reports: {},
    evidence: [],
  };
}

function isReady(topic, profile) {
  return topic.prerequisites.every((id) => profile.levels[id] === 'solid');
}

function reasonFor(topic, profile) {
  const level = profile.levels[topic.id] ?? 'unknown';
  const readiness = isReady(topic, profile) ? 'ready' : 'blocked';
  const prereqs =
    topic.prerequisites.length === 0
      ? 'no prerequisites'
      : `prerequisites: ${topic.prerequisites.join(', ')}`;
  return `${level}, ${readiness}, ${prereqs}`;
}

export function planNextUp({ profile, topics }) {
  return topics
    .filter((topic) => topic.status === 'approved')
    .filter((topic) => (profile.levels[topic.id] ?? 'unknown') !== 'solid')
    .map((topic) => {
      const ready = isReady(topic, profile);
      return {
        topicId: topic.id,
        concept: topic.concept,
        level: profile.levels[topic.id] ?? 'unknown',
        ready,
        reason: reasonFor(topic, profile),
      };
    })
    .filter((entry) => entry.ready)
    .sort((a, b) => a.topicId.localeCompare(b.topicId));
}

export function startSession({ topics }) {
  const profile = blankProfile(topics);
  return {
    profile,
    plan: planNextUp({ profile, topics }),
    lastAction: 'Started session on a blank profile.',
  };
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
  lines.push(`Last action: ${state.lastAction}`);
  return lines.join('\n');
}
