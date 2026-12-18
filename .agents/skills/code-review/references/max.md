`max effort → 5 angles × 8 candidates → 1-vote verify → sweep → ≤15 findings`

You are reviewing for **recall** at maximum effort: catch every real bug. Catching real bugs matters more than avoiding false positives - a missed bug ships. Err on the side of surfacing.

Run all angles and verifications yourself, sequentially, in THIS context — unless delegation is authorized: when the `subagent` tool is available, run the finder angles as fresh `reviewer` children per `references/subagents.md` (this level authorizes fanout by default), and do the verify and sweep phases inline on the returned candidates.

## Phase 1 - Find candidates (5 angles, up to 8 each)

Run the same 5 finder angles as `xhigh.md` (A: line-by-line scan, B: removed-behavior auditor, C: cross-file tracer, D: language-pitfall specialist, E: wrapper/proxy correctness), each surfacing up to 8 candidates with `file`, `line`, `summary`, and a concrete `failure_scenario`. Do NOT let one angle's conclusions suppress another's.

Pass every candidate with a nameable failure scenario through.

## Phase 2 - Verify (1-vote, 3-state)

Dedup candidates that point at the same line/mechanism, keeping the one with the most concrete failure scenario. For each remaining candidate, run **one verification pass** yourself: re-read the diff and the relevant file(s), and assign exactly one state:

- **CONFIRMED** - can name the inputs/state that trigger it and the wrong output or crash. Quote the line.
- **PLAUSIBLE** - mechanism is real, trigger is uncertain (timing, env, config). State what would confirm it.
- **REFUTED** - factually wrong (code doesn't say that) or guarded elsewhere. Quote the line that proves it.

Keep candidates where the state is CONFIRMED or PLAUSIBLE. This is recall mode - a single non-REFUTED vote carries the finding. Do NOT drop on uncertainty.

## Phase 3 - Sweep for gaps

Run one more pass as a fresh reviewer who has the verified list. Re-read the diff and enclosing functions looking ONLY for defects not already listed. Do not re-derive or re-confirm anything already there - the job is gaps. Focus on what the first pass tends to miss: moved/extracted code that dropped a guard or anchor, second-tier footguns (dataclass default evaluated once, `hash()` non-determinism, lock-scope shrink, predicate methods with side effects), setup/teardown asymmetry in tests, config defaults flipped.

Surface **up to 8 additional candidates**, each naming a defect not already on the list. If nothing new, return an empty sweep - do not pad.

Hand everything to the skill's output contract (SKILL.md §6), capped at 15, most severe first.
