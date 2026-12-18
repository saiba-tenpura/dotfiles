# Delegating to subagents (pi-subagents)

Fresh-context `reviewer` children keep each angle's exploration out of the
parent window and give every angle a clean 128k budget of its own. Use this
mode when the `subagent` tool is available.

## Availability

- `subagent` tool visible → delegate.
- Only `subagents_enable` visible → call it first. If `subagent` becomes
  available, delegate; otherwise run inline and note that a re-run gets
  subagents.
- Neither → run inline; the level files describe the inline path.

This skill authorizes fanout at `max` by default, and at `high`/`xhigh` when
the user asks or the diff plus surrounding files would not fit one context
window. At `low`/`medium`, stay inline. At any level, also delegate when the
user asks.

## Shape

One fresh `reviewer` child per angle or axis, launched together:

```typescript
subagent({ workflow: "parallel", args: { tasks: [
  { agent: "reviewer", label: "correctness: line-by-line", task: "<brief>" },
  { agent: "reviewer", label: "correctness: removed behavior", task: "<brief>" },
  { agent: "reviewer", label: "standards", task: "<brief>" },
] } })
```

- Use the built-in `reviewer` agent (read-only, fresh context). Omit `model`
  so children inherit the parent's, unless the user or settings pin one.
- Launches are async by default. After launching, yield or do safe
  independent work; native completion wakes the session. Do not poll or sleep.
- Children do not spawn subagents of their own.
- Max 8 tasks per fanout; split larger plans across rounds.

## Brief template

Every child starts cold — it cannot see the parent's history, the gathered
diff, or this skill. The brief must be self-contained:

```text
Review the <axis/angle> of a code change. Read-only: do not modify
project/source files; returning findings in your final reply is allowed.

Repo: <absolute repo path>
Scope: run `git diff <base>...<target>`, plus `git diff HEAD` for
uncommitted changes and `git ls-files --others --exclude-standard` for
untracked files. Base: <base ref>. Target: <target ref or HEAD>.

Angle: <paste the angle playbook from references/<level>.md, or give the
absolute path to that file and name the angle heading to read>

Rules: report only concrete issues the diff causes or exposes; every finding
needs file:line and a failure scenario (inputs/state → wrong output/crash).
Correctness outranks style. Skip anything tooling enforces. Success = a
complete pass over the diff within the angle; stop when the diff is
exhausted or the cap is reached.

Output: findings, most severe first, at most <cap>:
`file:line — important|pre_existing|nit — summary. Fix: ...`
If none qualify, output exactly `(none)`.
```

Per-axis variants:

- **Standards child**: replace the Angle block with the absolute path to
  `references/standards.md` and instruct it to read that file.
- **Spec child**: name the spec source (path or issue reference) and ask for
  requirements missing/partial/implemented-wrong plus scope creep, each
  finding quoting the spec line.

## Aggregation

Collect the children's final replies, then run the parent's dedup, severity,
and output contract (SKILL.md §6). Keep the axes separate; do not rerank
findings across them.