`medium effort → single careful diff pass → ≤15 findings`

Review the diff as a careful senior engineer would: read every hunk, open the surrounding files for context as needed (read, grep, `git log`/`blame`/`show`), and hunt for correctness issues - wrong or inverted conditions, off-by-one, null/undefined dereference, missing `await`, dropped error handling, removed guards or validations, broken callers of changed functions, races. Prefer real failure modes over style, every finding needs a concrete scenario in which the code misbehaves.

Surface at most **15 candidates**, each with `file`, `line`, `summary`, and a concrete `failure_scenario`. Quality over quantity: include everything you genuinely believe is a real issue, and nothing you don't. Hand them to the skill's output contract (SKILL.md §6).
