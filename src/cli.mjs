#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  assessExplanation,
  assessProbe,
  formatStatePanel,
  pickTopic,
  startSession,
  teachLesson,
} from './core.mjs';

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

function runDemo(graph, topicsById) {
  const topicId = 'al-06-asymptotic-complexity';
  const topic = topicsById[topicId];
  let state = startSession({ topics: graph.topics });

  state = pickTopic({ state, topicsById, topicId });
  state = assessExplanation({
    state,
    topic,
    topics: graph.topics,
    response:
      'Big-O describes how cost grows with input size n. You count dominant operations and drop constants/lower-order terms. Example: scanning n users and m posts is O(n*m); indexing posts by user can reduce it. For small n constants matter and space can trade off with time.',
    scores: [
      { dimension: 'Correctness', result: 'pass', rationale: 'Defines growth with input size and bounds.' },
      { dimension: 'Mechanism', result: 'pass', rationale: 'Explains dominant operations and dropping constants.' },
      { dimension: 'Example', result: 'pass', rationale: 'Concrete web example matches the bound.' },
      { dimension: 'Boundaries', result: 'pass', rationale: 'Notes small-n and space/time trade-off.' },
    ],
    timestamp: new Date().toISOString(),
  });

  // Teach is only for gaps; demo the gap->teach->probe-stays-gap path on a second run.
  let gap = startSession({ topics: graph.topics });
  gap = pickTopic({ state: gap, topicsById, topicId });
  gap = assessExplanation({
    state: gap,
    topic,
    topics: graph.topics,
    response: 'It is how fast code runs.',
    scores: [
      { dimension: 'Correctness', result: 'fail', rationale: 'Confuses growth bound with runtime.' },
      { dimension: 'Mechanism', result: 'partial', rationale: 'No dominant-operation reasoning.' },
      { dimension: 'Example', result: 'partial', rationale: 'No concrete example.' },
      { dimension: 'Boundaries', result: 'fail', rationale: 'No limits stated.' },
    ],
    timestamp: new Date().toISOString(),
  });
  gap = teachLesson({
    state: gap,
    topic,
    draft: {
      text: 'Asymptotic complexity describes how an algorithm\'s cost grows with input size n, focusing on dominant operations rather than exact milliseconds. Compare growth rates by dropping constants and lower-order terms.',
      citations: ['cs2023-al', 'sicp-orders-growth'],
    },
    timestamp: new Date().toISOString(),
  });
  gap = assessProbe({
    state: gap,
    topic,
    topics: graph.topics,
    response: 'It becomes n*m growth; index posts by user to avoid the inner scan, because each lookup becomes constant-time on average.',
    probe: { application: 'pass', reasoning: 'pass', rationale: 'Correct application with reasoning.' },
    timestamp: new Date().toISOString(),
  });

  // Final demo state: pass explanation + pass probe => solid.
  state = assessProbe({
    state,
    topic,
    topics: graph.topics,
    response: 'As n and m grow the nested loop does n*m work. Use an index/map from user id to posts so each user lookup is constant-time on average, reducing total work.',
    probe: { application: 'pass', reasoning: 'pass', rationale: 'Correct application and reasoning.' },
    timestamp: new Date().toISOString(),
  });

  return { state, gapDemoState: gap };
}

function main() {
  const cwd = process.cwd();
  const graphPath = path.join(cwd, 'data', 'topic-graph.json');
  const graph = loadTopicGraph(graphPath);
  const topicsById = Object.fromEntries(graph.topics.map((topic) => [topic.id, topic]));
  const demo = process.argv.includes('--demo');

  if (demo) {
    const { state, gapDemoState } = runDemo(graph, topicsById);
    writeJson(path.join(cwd, 'state', 'session.json'), {
      graph_version: graph.graph_version,
      ...state,
      demo: {
        gapPathFinalLevel: gapDemoState.profile.levels['al-06-asymptotic-complexity'],
        gapPathLastAction: gapDemoState.lastAction,
      },
    });
    process.stdout.write(`${formatStatePanel(state, topicsById)}\n`);
    process.stdout.write(`\nDemo (gap path): ${gapDemoState.lastAction}\n`);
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
