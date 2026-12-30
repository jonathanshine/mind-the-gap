#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { formatStatePanel, reduce, startSession } from './core.mjs';

function loadTopicGraph(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const graph = JSON.parse(raw);
  if (!Array.isArray(graph.topics)) {
    throw new Error('Topic graph is missing a topics array.');
  }
  return graph;
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function explanationScores(verdict) {
  const result = verdict === 'fail' ? 'fail' : 'pass';
  return [
    { dimension: 'Correctness', result, rationale: `Correctness: ${result}` },
    { dimension: 'Mechanism', result: verdict === 'borderline' ? 'partial' : result, rationale: 'Growth reasoning' },
    { dimension: 'Example', result: verdict === 'borderline' ? 'partial' : result, rationale: 'Concrete web example' },
    { dimension: 'Boundaries', result, rationale: 'Limits and trade-offs' },
  ];
}

function runDemo(graph, topicsById) {
  const at = () => new Date().toISOString();
  const blank = () => startSession({ topics: graph.topics });
  // Prefer the standalone root Topic intended for the first demo (no dependents to unlock).
  const plan = blank().plan;
  const firstTopicId = (plan.find((entry) => entry.unlockImpact === 0) ?? plan[0]).topicId;
  const topic = topicsById[firstTopicId];
  const pick = (state) => reduce(state, { type: 'PICK_TOPIC', topicsById, topicId: firstTopicId });

  const passingExplanation =
    'Cost grows with input size n. Count dominant operations and drop constants and lower-order terms before comparing growth rates; for example scanning n users and m posts is O(n*m), while indexing posts by user reduces the work. For small n constants can still dominate, and space trades off with time.';
  const passingProbe =
    'As n and m grow the nested loop does n*m work, so I would index posts by user to avoid scanning all posts each time. That changes the dominant operation count from quadratic toward linear, though small n may still favour the simple scan.';
  const draft = {
    text: 'Compare algorithms by how their dominant operation count grows with input size, dropping constants and lower-order terms.',
    citations: (topic.resources ?? []).slice(0, 2).map((r) => r.id),
  };

  // 1. Happy path: explanation pass + probe pass -> solid.
  let solid = pick(blank());
  solid = reduce(solid, {
    type: 'ASSESS_EXPLANATION', topic, topics: graph.topics,
    response: passingExplanation, scores: explanationScores('pass'), timestamp: at(),
  });
  const awaitingProbe = solid;
  solid = reduce(solid, {
    type: 'ASSESS_PROBE', topic, topics: graph.topics, response: passingProbe,
    probe: { application: 'pass', reasoning: 'pass', rationale: 'Applies growth reasoning to the scenario.' },
    timestamp: at(),
  });

  // 2. Explicit re-check of the solid Topic that fails -> shaky.
  let recheck = pick(solid);
  recheck = reduce(recheck, {
    type: 'ASSESS_EXPLANATION', topic, topics: graph.topics,
    response: 'It is how fast the code runs.',
    scores: explanationScores('fail'), timestamp: at(),
  });

  // 3. Learner override with a recorded note wins.
  let overridden = reduce(recheck, {
    type: 'OVERRIDE_EVIDENCE', topicId: firstTopicId, level: 'solid',
    note: 'Demonstrated the concept verbally.', timestamp: at(), topics: graph.topics,
  });

  // 4. Gap path: fail -> teach -> probe pass -> still gap.
  let gapSession = pick(blank());
  gapSession = reduce(gapSession, {
    type: 'ASSESS_EXPLANATION', topic, topics: graph.topics,
    response: 'It is how fast the code runs.',
    scores: explanationScores('fail'), timestamp: at(),
  });
  gapSession = reduce(gapSession, { type: 'TEACH', topic, draft, timestamp: at(), topics: graph.topics });
  gapSession = reduce(gapSession, {
    type: 'ASSESS_PROBE', topic, topics: graph.topics, response: passingProbe,
    probe: { application: 'pass', reasoning: 'pass', rationale: 'Applies growth reasoning to the scenario.' },
    timestamp: at(),
  });

  return { solid, awaitingProbe, recheck, overridden, gapSession };
}

function main() {
  const cwd = process.cwd();
  const graph = loadTopicGraph(path.join(cwd, 'data', 'topic-graph.json'));
  const topicsById = Object.fromEntries(graph.topics.map((topic) => [topic.id, topic]));

  if (process.argv.includes('--demo')) {
    const { solid, awaitingProbe, recheck, overridden, gapSession } = runDemo(graph, topicsById);
    for (const [title, state] of [
      ['Passing explanation, awaiting transfer probe', awaitingProbe],
      ['Passing explanation + passing probe', solid],
      ['Failed re-check of solid Topic', recheck],
      ['Learner override with note', overridden],
      ['Failed explanation -> teach -> passing probe', gapSession],
    ]) {
      process.stdout.write(`\n=== ${title} ===\n${formatStatePanel(state, topicsById)}\n`);
    }
    writeJson(path.join(cwd, 'state', 'session.json'), {
      graph_version: graph.graph_version,
      ...solid,
    });
    return;
  }

  const state = startSession({ topics: graph.topics });
  writeJson(path.join(cwd, 'state', 'session.json'), {
    graph_version: graph.graph_version,
    ...state,
  });
  process.stdout.write(`${formatStatePanel(state, topicsById)}\n`);
}

main();
