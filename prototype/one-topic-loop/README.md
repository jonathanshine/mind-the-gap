# PROTOTYPE — one-topic assess → teach → re-check loop

Throwaway. Branch `prototype/one-topic-loop`; no merge into main.

**Question this answers:** does the one-topic loop feel right in a terminal agent-skill
session, what do the learner/profile/plan artifacts look like, and is grounded
generation plus the "cite only spine resource ids" rule workable in practice?

## Run

```sh
node prototype/one-topic-loop/loop.mjs          # interactive menu + free play
node prototype/one-topic-loop/loop.mjs --scenario all
node prototype/one-topic-loop/loop.mjs --artifacts   # gap path + JSON artifacts
```

One file, no dependencies, state in memory. The state module at the top of
`loop.mjs` is pure `(state, action) => state`; the terminal shell below it is
throwaway. The judge and lesson text are stubs labelled as such — the real LLM
judge and grounded generator replace them.

## Scenarios

1. Happy path — explanation passes, probe passes → `solid`.
2. Gap path — explanation fails, lesson generated, probe passes → still `gap`
   (both signals must pass).
3. Grounding guard — raw URL blocked, invented resource id blocked, spine ids
   accepted and saved with `spine_version`/`rubric_version`/`resource_ids_used`.
4. Illegal actions — teach before assess, probe before explanation, and a topic
   with unmet prerequisites are all rejected.

Free play lets you type an explanation and a probe answer; the stub judge scores
the four rubric dimensions by keyword and you can override the level, so the
state transitions and artifact shape are the things under test, not the model.
