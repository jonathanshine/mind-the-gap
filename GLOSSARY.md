# mind-the-gap

A terminal tool (agent-skill workspace) that helps a bootcamp-trained web developer identify CS knowledge gaps and fill them with authoritative resources.

## Language

**Knowledge gap**:
A concept the learner cannot explain to the competency level required by the target, as demonstrated by an assessed explanation.
_Avoid_: skill gap, experience gap, weak area

**Target**:
The capability the learner is working toward, used to judge whether a **Topic** is understood well enough.
_Avoid_: goal, role

**Topic**:
A concept-sized unit in the curriculum that can be assessed and taught in one sitting, with a competency descriptor, prerequisites, assessment rubric, and authoritative resources.
_Avoid_: lesson, module, chapter

**Topic graph**:
The prerequisite-ordered directed acyclic graph of **Topics** that defines curriculum order and plan selection.
_Avoid_: curriculum list, syllabus

**Spine**:
The hand-approved, versioned content for a **Topic**: competency descriptor, objectives, assessment prompt and rubric, and authoritative resource references.
_Avoid_: lesson plan, content

**Evidence**:
A stored record of the learner's assessed explanation and the resulting verdict for a **Topic**.
_Avoid_: score, grade

**Mastery level**:
The learner's current status for a **Topic**: `unknown`, `gap`, `shaky`, or `solid`, based on recorded **Evidence**.
_Avoid_: pass/fail, percentage
