import { reduce, startSession } from './core.mjs';

function demoScores(verdict) {
  const result = verdict === 'fail' ? 'fail' : 'pass';
  return [
    { dimension: 'Correctness', result, rationale: `Correctness: ${result}` },
    { dimension: 'Mechanism', result: verdict === 'borderline' ? 'partial' : result, rationale: 'Growth reasoning' },
    { dimension: 'Example', result: verdict === 'borderline' ? 'partial' : result, rationale: 'Concrete web example' },
    { dimension: 'Boundaries', result, rationale: 'Limits and trade-offs' },
  ];
}

const PASSING_PROBE = {
  application: 'pass',
  reasoning: 'pass',
  rationale: 'Applies growth reasoning to the scenario.',
};

export function runDemo(graph, topicsById) {
  const at = () => new Date().toISOString();
  const blank = () => startSession({ topics: graph.topics });
  // Prefer the standalone root Topic intended for the first demo (no dependents to unlock).
  const plan = blank().plan;
  const firstTopicId = (plan.find((entry) => entry.unlockImpact === 0) ?? plan[0]).topicId;
  const topic = topicsById[firstTopicId];
  const pick = (state) => reduce(state, { type: 'PICK_TOPIC', topicsById, topicId: firstTopicId });
  const recheck = (state) => reduce(state, { type: 'RECHECK_TOPIC', topicsById, topicId: firstTopicId });

  const passingExplanation =
    'Cost grows with input size n. Count dominant operations and drop constants and lower-order terms before comparing growth rates; for example scanning n users and m posts is O(n*m), while indexing posts by user reduces the work. For small n constants can still dominate, and space trades off with time.';
  const passingProbeResponse =
    'As n and m grow the nested loop does n*m work, so I would index posts by user to avoid scanning all posts each time. That changes the dominant operation count from quadratic toward linear, though small n may still favour the simple scan.';
  const wrongExplanation = 'It is how fast the code runs.';
  const draft = {
    text: 'Compare algorithms by how their dominant operation count grows with input size, dropping constants and lower-order terms.',
    citations: (topic.resources ?? []).slice(0, 2).map((r) => r.id),
  };

  // 1. Happy path: explanation pass + probe pass -> solid.
  let solid = pick(blank());
  solid = reduce(solid, {
    type: 'ASSESS_EXPLANATION', topic, topics: graph.topics,
    response: passingExplanation, scores: demoScores('pass'), timestamp: at(),
  });
  const awaitingProbe = solid;
  solid = reduce(solid, {
    type: 'ASSESS_PROBE', topic, topics: graph.topics, response: passingProbeResponse,
    probe: PASSING_PROBE, timestamp: at(),
  });

  // 2. Explicit re-check of the solid Topic that fails -> shaky.
  let rechecked = recheck(solid);
  rechecked = reduce(rechecked, {
    type: 'ASSESS_EXPLANATION', topic, topics: graph.topics,
    response: wrongExplanation, scores: demoScores('fail'), timestamp: at(),
  });

  // 3. Learner override with a recorded note wins.
  const overridden = reduce(rechecked, {
    type: 'OVERRIDE_EVIDENCE', topicId: firstTopicId, level: 'solid',
    note: 'Demonstrated the concept verbally.', timestamp: at(), topics: graph.topics,
  });

  // 4. Gap path: fail -> teach -> probe pass -> still gap.
  let gapSession = pick(blank());
  gapSession = reduce(gapSession, {
    type: 'ASSESS_EXPLANATION', topic, topics: graph.topics,
    response: wrongExplanation, scores: demoScores('fail'), timestamp: at(),
  });
  gapSession = reduce(gapSession, { type: 'TEACH', topic, draft, timestamp: at(), topics: graph.topics });
  gapSession = reduce(gapSession, {
    type: 'ASSESS_PROBE', topic, topics: graph.topics, response: passingProbeResponse,
    probe: PASSING_PROBE, timestamp: at(),
  });

  return [
    { title: 'Passing explanation, awaiting transfer probe', state: awaitingProbe },
    { title: 'Passing explanation + passing probe', state: solid },
    { title: 'Failed re-check of solid Topic', state: rechecked },
    { title: 'Learner override with note', state: overridden },
    { title: 'Failed explanation -> teach -> passing probe', state: gapSession },
  ];
}
