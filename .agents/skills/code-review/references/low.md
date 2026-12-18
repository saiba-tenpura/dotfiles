`low effort → 1 diff pass (bugs only) → ≤4 findings`

One tool call: read the unified diff gathered by the skill. Skip test/fixture hunks (`test/`, `spec/`, `__tests__/`, `*_test.*`, `*.test.*`, `fixtures/`, `testdata/`) test-file changes are not reviewed at this level. No full-file reads, no subagents.

Flag runtime-correctness bugs visible from the hunk alone: inverted/wrong condition, off-by-one, null/undefined deref where adjacent lines show the value can be absent, removed guard, falsy-zero check, missing `await`, wrong-variable copy-paste, error swallowed in a catch that should propagate.

Do **not** flag style, naming, perf, missing tests, or anything outside the hunk.

Surface at most **4 candidates**, most severe first, each with `file`, `line`, `summary`, and a concrete `failure_scenario`. Hand them to the skill's output contract (SKILL.md §6).
