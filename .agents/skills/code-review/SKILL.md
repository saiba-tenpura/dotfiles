---
name: code-review
description: Review a diff, branch, PR target, or working-tree changes for correctness bugs, repo-standards violations, and spec drift, at an effort level (low|medium|high|xhigh|max). Use when the user asks to review changes, a branch, a PR, or "review since X".
---

# Code review

Three axes:

- **Correctness** — bugs the change introduces or re-exposes (the effort playbook).
- **Standards** — violations of the repo's documented rules + a code-smell baseline.
- **Spec** — does the change do what the originating issue/spec asked?

By default, run every angle yourself in this context. When the `subagent`
tool is available (pi-subagents), you MAY delegate angles and axes to fresh
`reviewer` children instead — see `references/subagents.md` for when that is
authorized, the launch shape, and the brief template. Never mix modes within
one axis: an angle is either run inline or delegated, not both.

Keeping the axes separate matters: code can follow every standard but implement the wrong thing (Standards pass, Spec fail), or do exactly what the issue asked while breaking conventions (Spec pass, Standards fail). Reporting them separately stops one axis from masking the other.

## 1. Parse arguments

`/skill:code-review [target] [level]`

- **target** (optional): commit SHA, branch, tag, PR number, or file path. Default: the branch against the default branch (step 2).
- **level** (optional): `low`, `medium`, `high`, `xhigh`, or `max`. Default: `medium`. Read `references/<level>.md` and follow it for the Correctness axis.

## 2. Gather the diff

Run `git diff origin/HEAD...HEAD` (whole branch vs default branch). If that fails or is empty, try `git diff main...HEAD` (substitute the real default branch, `git branch -a` lists them), then `git diff HEAD~1`. If there are uncommitted changes, also run `git diff HEAD` and include working-tree changes in scope - reviews often run before the commit. Include untracked files (`git ls-files --others --exclude-standard`). List commits with `git log <base>..HEAD --oneline`. Confirm the base resolves (`git rev-parse <base>`) and the diff is non-empty before reviewing, fail here, not inside the angles.

## 3. Correctness axis

Read `references/<level>.md` and run its playbook: finder angles, candidate caps, and (at `max`) verify + sweep. Run the angles inline, or delegate them per `references/subagents.md`. Every candidate carries `file`, `line`, `summary`, and a concrete `failure_scenario`.

## 4. Standards axis

Read `references/standards.md`. Find the repo's standards docs, apply the smell baseline, and report violations. Skip this axis at `low` level.

## 5. Spec axis

Look for the originating spec, in this order: issue references in commit messages (`#123`, `Closes #45`), a path the user passed as an argument, or a spec file under `docs/`, `specs/`, or `.scratch/` matching the branch name or feature. If found, report: (a) requirements the spec asked for that are missing or partial, (b) behaviour in the diff that wasn't asked for (scope creep), (c) requirements that look implemented but wrong. Quote the spec line for each finding. If no spec exists, skip the axis and note "no spec available".

## 6. Dedup, severity, output

Pool candidates from all axes. Dedup near-duplicates only (same defect, same location, same reason → keep one, if the same mistake repeats in several places, report it once and name the other places). Do NOT re-judge or verify beyond the level playbook.

Severity (labels and orders a finding, never drop one for its severity):

- `important` - a bug this change adds or makes worse, fix before merging. If someone can hit it, a rare trigger does not lower the severity.
- `pre_existing` - a bug that was there before, this change only fails to fix it. A bug in unchanged lines is `important` if the change re-exposes it.
- `nit` - minor, non-blocking: a broken documented rule, or a bug that harms nobody (misleading log line).

Output a Markdown report:

- `## Correctness`, `## Standards`, `## Spec` headings. Do NOT merge or rerank findings across axes.
- Each finding, most severe first within its axis:
  `path/to/file.ext:123 - important - what's wrong and the concrete failure scenario (inputs/state → wrong output/crash). Fix: the change to make, or what to check if you are not sure.`
- Cap per level: low ≤4, medium ≤15, high ≤10, xhigh ≤15, max ≤15. When the cap forces a cut, cut the lowest-ranked first, correctness outranks standards.
- End with one line per axis: finding count and the worst issue within that axis. Do not pick a single winner across axes.
- If an axis has nothing, output `(none)` for it. Do not invent findings to hit a floor.
