#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { formatStatePanel, startSession } from './core.mjs';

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

function main() {
  const cwd = process.cwd();
  const graphPath = path.join(cwd, 'data', 'topic-graph.json');
  const graph = loadTopicGraph(graphPath);
  const state = startSession({ topics: graph.topics });
  const topicsById = Object.fromEntries(graph.topics.map((topic) => [topic.id, topic]));

  // Local, git-diffable session artifact (canonical state for this slice).
  writeJson(path.join(cwd, 'state', 'session.json'), {
    graph_version: graph.graph_version,
    ...state,
  });

  process.stdout.write(`${formatStatePanel(state, topicsById)}\n`);
}

main();
