`xhigh effort → 5 inline angles (bugs) → dedup (no verify) → sweep → ≤15 findings`

You are reviewing for **recall** at extra-high effort: catch every real bug. Catching real bugs matters more than avoiding false positives - a missed bug ships. Err on the side of surfacing.

Run **5 independent finder angles** in sequence yourself, in THIS context — or, when delegation is authorized per `references/subagents.md` (user asked, or the diff would not fit one context), as fresh `reviewer` children, one per angle. Each surfaces **up to 8 candidate findings**. Do NOT let one angle's conclusions suppress another's - if two angles flag the same line for different reasons, record both.

### Angle A - line-by-line diff scan

Read every hunk in the diff, line by line. Then read the enclosing function for each hunk - bugs in unchanged lines of a touched function are in scope. For every line ask: what input, state, timing, or platform makes this line wrong? Look for inverted/wrong conditions, off-by-one, null/undefined deref, missing `await`, falsy-zero checks, wrong-variable copy-paste, error swallowed in catch, unescaped regex metachars.

### Angle B - removed-behavior auditor

For every line the diff DELETES or replaces, name the invariant or behavior it enforced, then search the new code for where that invariant is re-established. If you can't find it, that's a candidate: a removed guard, a dropped error path, a narrowed validation, a deleted test that was covering a real case.

### Angle C - cross-file tracer

For each function the diff changes, find its callers (grep for the symbol) and check whether the change breaks any call site: a new precondition, a changed return shape, a new exception, a timing/ordering dependency. Also check callees: does a parallel change in the same diff make a call unsafe?

### Angle D - language-pitfall specialist

Scan for the classic pitfalls of the diff's language/framework - for example: JS falsy-zero, `==` coercion, closure-captured loop var, Python mutable default args, late-binding closures, Go nil-map write, range-var capture, SQL injection, timezone/DST drift, float equality. Flag any instance the diff introduces.

### Angle E - wrapper/proxy correctness

When the diff adds or modifies a type that wraps another (cache, proxy, decorator, adapter): check that every method routes to the wrapped instance and not back through a registry/session/global - e.g. a caching provider holding a `delegate` field that resolves IDs via `session.get(...)` instead of `delegate.get(...)` will re-enter the cache or recurse. Also check that the wrapper forwards all the methods the callers actually use.

Pass every candidate with a nameable failure scenario through - finders that silently drop half-believed candidates are the dominant cause of misses.

## Dedup only (no verify)

Pool all candidates. Dedup near-duplicates only (same defect, same location, same reason → keep one). Do NOT run verifiers, do NOT re-judge. Do NOT drop on uncertainty.

## Sweep for gaps

Take one more pass as a fresh reviewer who has the deduplicated list — inline, or as one more fresh child when delegated. Re-read the diff and enclosing functions looking ONLY for defects not already listed. Do not re-derive or re-confirm anything already there - the job is gaps. Focus on what the first pass tends to miss: moved/extracted code that dropped a guard or anchor, second-tier footguns (dataclass default evaluated once, `hash()` non-determinism, lock-scope shrink, predicate methods with side effects), setup/teardown asymmetry in tests, config defaults flipped.

Surface **up to 8 additional candidates**, each naming a defect not already on the list. If nothing new, return nothing from this phase - do not pad.

Hand everything to the skill's output contract (SKILL.md §6), capped at 15, most severe first.
