import test from 'node:test';
import assert from 'node:assert/strict';
import { blankProfile, formatStatePanel, planNextUp, startSession } from './core.mjs';

const asymptoticComplexity = {
  id: 'al-06-asymptotic-complexity',
  concept: 'Asymptotic complexity & growth rates',
  area: 'complexity-ds',
  prerequisites: [],
  status: 'approved',
  spine_version: 1,
  rubric_version: 1,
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
