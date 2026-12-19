# Delegating to subagents

Fresh-context `reviewer` children keep each angle's exploration out of the
parent window and give every angle a clean 128k budget of its own. Use this
mode when the `subagent` tool is available.

## Availability

- `subagent` tool visible → delegate. It comes from the custom extension in
  `~/.pi/agent/extensions/subagent/`; if it is missing, the extension is not
  loaded (`/reload` or restart Pi).
- Tool not visible → run inline; the level files describe the inline path.

This skill authorizes fanout at `max` by default, and at `high`/`xhigh` when
the user asks or the diff plus surrounding files would not fit one context
window. At `low`/`medium`, stay inline. At any level, also delegate when the
user asks.

## Shape

One fresh `reviewer` child per angle or axis, launched together:

```text
subagent({ tasks: [
  { agent: "reviewer", task: "<brief>" },
  { agent: "reviewer", task: "<brief>" },
  { agent: "reviewer", task: "<brief>" },
] })
```

- Use the `reviewer` agent (read-only: read/grep/find/ls, defined in
  `~/.pi/agent/agents/reviewer.md`). Omitting `agent` runs a default child
  with all tools — prefer `reviewer` for review angles.
- The call returns when all children finish; keep fanouts to at most 8 tasks
  (children run 4 at a time). Children do not spawn subagents of their own.
- Children inherit this session's model and thinking level unless their agent
  definition pins a model.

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

The tool returns each child's final answer. Collect them, then run the
parent's dedup, severity, and output contract (SKILL.md §6). Keep the axes
separate; do not rerank findings across them.