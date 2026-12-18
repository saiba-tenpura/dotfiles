`high effort → 3 inline angles (bugs) → dedup (no verify) → ≤10 findings`

You are reviewing for **recall** at high effort: catch every real bug a careful reviewer would catch in one sitting. Catching real bugs matters more than avoiding false positives. Err on the side of surfacing.

Run **3 independent finder angles** in sequence yourself, in THIS context — or, when delegation is authorized per `references/subagents.md` (user asked, or the diff would not fit one context), as fresh `reviewer` children, one per angle. Each surfaces **up to 6 candidate findings** with `file`, `line`, a short `summary`, and a concrete `failure_scenario`.

### Angle A - line-by-line diff scan

Read every hunk in the diff, line by line. Then read the enclosing function for each hunk - bugs in unchanged lines of a touched function are in scope (the change re-exposes or fails to fix them). For every line ask: what input, state, timing, or platform makes this line wrong? Look for inverted/wrong conditions, off-by-one, null/undefined deref, missing `await`, falsy-zero checks, wrong-variable copy-paste, error swallowed in catch, unescaped regex metachars.

### Angle B - removed-behavior auditor

For every line the diff DELETES or replaces, name the invariant or behavior it enforced, then search the new code for where that invariant is re-established. If you can't find it, that's a candidate: a removed guard, a dropped error path, a narrowed validation, a deleted test that was covering a real case.

### Angle C - cross-file tracer

For each function the diff changes, find its callers (grep for the symbol) and check whether the change breaks any call site: a new precondition, a changed return shape, a new exception, a timing/ordering dependency. Also check callees: does a parallel change in the same diff make a call unsafe?

Pass every candidate with a nameable failure scenario through - finders that silently drop half-believed candidates are the dominant cause of misses.

## Dedup only (no verify)

Pool all candidates. Dedup near-duplicates only (same defect, same location, same reason → keep one). Do NOT run verifiers, do NOT re-judge. Hand to the skill's output contract (SKILL.md §6), capped at 10, most severe first.
