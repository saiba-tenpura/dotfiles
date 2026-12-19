/**
 * Minimal subagent tool
 * =====================
 *
 * Delegates tasks to child `pi` processes, each with its own isolated
 * context window. The parent keeps intent and aggregates results; each
 * child starts cold and sees only its task brief.
 *
 * Modes:
 *   single:   { agent?: "name", task: "..." }
 *   parallel: { tasks: [{ agent?: "name", task: "...", cwd?: "..." }] }
 *
 * Agents are optional markdown files in ~/.pi/agent/agents/ (see
 * agents.ts). With no agent name, the child runs with all tools and no
 * extra system prompt. Children inherit this session's model and
 * thinking level unless their agent definition pins a model.
 */

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentToolResult, ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { discoverAgents, type AgentConfig } from "./agents.ts";

const MAX_PARALLEL_TASKS = 8;
const MAX_CONCURRENCY = 4;
const OUTPUT_CAP_BYTES = 50 * 1024;

function formatTokens(count: number): string {
  if (count < 1000) {
    return String(count);
  }

  if (count < 1_000_000) {
    return `${Math.round(count / 1000)}k`;
  }

  return `${(count / 1_000_000).toFixed(1)}M`;
}

/** Head-truncate text to a byte budget so a verbose child cannot flood the parent context. */
function truncateOutput(text: string): string {
  const total = Buffer.byteLength(text, "utf8");
  if (total <= OUTPUT_CAP_BYTES) {
    return text;
  }

  let cut = text.slice(0, OUTPUT_CAP_BYTES);
  while (Buffer.byteLength(cut, "utf8") > OUTPUT_CAP_BYTES) cut = cut.slice(0, -1);
  return `${cut}\n\n[Truncated: ${total - Buffer.byteLength(cut, "utf8")} bytes omitted]`;
}

/** The child's final answer: the text of its last assistant message. */
function finalAnswer(messages: Message[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role !== "assistant") {
      continue;
    }

    for (const part of message.content) {
      if (part.type === "text") {
        return part.text;
      }
    }
  }

  return "";
}

/** Best-effort explanation of why a child failed. */
function failureEvidence(
  error: string | undefined,
  signal: NodeJS.Signals | null,
  stderr: string,
  messages: Message[],
): string {
  const parts: string[] = [];
  if (error?.trim()) {
    parts.push(`Error: ${error.trim()}`);
  }

  if (signal) {
    parts.push(`Terminated by signal ${signal}`);
  }

  if (stderr.trim()) {
    parts.push(`stderr: ${stderr.trim().slice(-1000)}`);
  }

  const output = finalAnswer(messages);
  if (output) {
    parts.push(`Partial output: ${output}`);
  }

  return parts.join("\n\n") || "(no output)";
}

function piInvocation(args: string[]): { command: string; args: string[] } {
  const script = process.argv[1];
  const isBunVirtual =
    script !== undefined &&
    (script.startsWith("/$bunfs/root/") || /^[A-Za-z]:[\\/]~BUN[\\/]root[\\/]/.test(script));
  if (script && !isBunVirtual && fs.existsSync(script)) {
    return { command: process.execPath, args: [script, ...args] };
  }

  const execName = path.basename(process.execPath).toLowerCase();
  if (!/^(node|bun)(\.exe)?$/.test(execName)) {
    return { command: process.execPath, args };
  }

  return { command: "pi", args };
}

async function mapWithConcurrencyLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

interface ChildResult {
  agent: string;
  task: string;
  status: "completed" | "failed" | "aborted";
  output: string;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  model?: string;
}

interface ChildOptions {
  agent: AgentConfig | undefined;
  agentName: string;
  task: string;
  cwd: string;
  /** The dispatching session's model, as "provider/id". */
  model: string | undefined;
  thinkingLevel: ThinkingLevel | undefined;
  signal: AbortSignal | undefined;
  onProgress: (text: string) => void;
}

async function runChild(options: ChildOptions): Promise<ChildResult> {
  const { agent, agentName, task, cwd, model, thinkingLevel, signal, onProgress } = options;

  if (signal?.aborted) {
    return { agent: agentName, task, status: "aborted", output: "Aborted before starting", turns: 0, inputTokens: 0, outputTokens: 0 };
  }

  // --- build the child's command line ---
  const args = ["--mode", "json", "-p", "--no-session"];
  const childModel = agent?.model ?? model;
  if (childModel) {
    args.push("--model", childModel);
  }

  // Inherit the parent's thinking level only when the agent does not pin a model.
  if (!agent?.model && thinkingLevel) {
    args.push("--thinking", thinkingLevel);
  }

  if (agent?.tools?.length) {
    args.push("--tools", agent.tools.join(","));
  }

  // The agent's system prompt travels through a temp file (deleted in `finally`).
  let promptDir: string | null = null;
  if (agent?.systemPrompt.trim()) {
    promptDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagent-"));
    const promptFile = path.join(promptDir, "prompt.md");
    fs.writeFileSync(promptFile, agent.systemPrompt, { mode: 0o600 });
    args.push("--append-system-prompt", promptFile);
  }

  args.push(`Task: ${task}`);

  // --- spawn and stream ---
  const messages: Message[] = [];
  let stderr = "";
  let turns = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let childModelSeen: string | undefined;
  let stopReason: string | undefined;
  let errorMessage: string | undefined;
  let wasAborted = false;

  const outcome = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; spawnError?: Error }>(
    (resolve) => {
      let settled = false;
      let exited = false;
      let buffer = "";
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      let proc: ReturnType<typeof spawn> | undefined;

      const finish = (result: { code: number | null; signal: NodeJS.Signals | null; spawnError?: Error }) => {
        if (settled) {
          return;
        }

        settled = true;

        if (killTimer) {
          clearTimeout(killTimer);
        }

        if (signal) {
          signal.removeEventListener("abort", abortProcess);
        }

        resolve(result);
      };

      const abortProcess = () => {
        if (!proc || exited || proc.exitCode !== null || proc.signalCode !== null) {
          return;
        }

        if (!proc.kill("SIGTERM")) {
          return;
        }

        wasAborted = true;
        killTimer = setTimeout(() => proc?.kill("SIGKILL"), 5000);
      };

      const processLine = (line: string) => {
        if (!line.trim()) {
          return;
        }

        let event: { type?: string; message?: Message };
        try {
          event = JSON.parse(line);
        } catch {
          return; // not JSON: ignore
        }

        if (event.type !== "message_end" || !event.message) {
          return;
        }

        const message = event.message;
        if (message.role !== "user" && message.role !== "assistant" && message.role !== "toolResult") {
          return;
        }

        messages.push(message);
        if (message.role !== "assistant") {
          return;
        }

        turns++;
        inputTokens += message.usage?.input ?? 0;
        outputTokens += message.usage?.output ?? 0;
        childModelSeen = message.model ?? childModelSeen;
        stopReason = message.stopReason ?? stopReason;
        errorMessage = message.errorMessage ?? errorMessage;
        onProgress(`[${agentName}] turn ${turns}, ↓${formatTokens(outputTokens)} tokens`);
      };

      try {
        const invocation = piInvocation(args);
        proc = spawn(invocation.command, invocation.args, {
          cwd,
          shell: false,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (error) {
        finish({ code: null, signal: null, spawnError: error instanceof Error ? error : new Error(String(error)) });
        return;
      }

      proc.stdout?.on("data", (data: Buffer) => {
        // Split only the new text, so a long line arriving in chunks is not rescanned.
        const lines = data.toString().split("\n");
        lines[0] = buffer + lines[0];
        buffer = lines.pop() ?? "";
        for (const line of lines) processLine(line);
      });
      proc.stderr?.on("data", (data: Buffer) => {
        stderr += data.toString();
      });
      proc.on("exit", () => {
        exited = true;
      });
      proc.on("close", (code, terminationSignal) => {
        if (buffer.trim()) {
          processLine(buffer);
        }

        finish({ code, signal: terminationSignal });
      });
      proc.on("error", (error) => finish({ code: null, signal: null, spawnError: error }));

      if (signal) {
        if (signal.aborted) {
          abortProcess();
        } else {
          signal.addEventListener("abort", abortProcess, { once: true });
        }
      }
    },
  );

  const result = (status: ChildResult["status"], output: string): ChildResult => ({
    agent: agentName,
    task,
    status,
    output: truncateOutput(output),
    turns,
    inputTokens,
    outputTokens,
    model: childModelSeen,
  });

  try {
    if (wasAborted) {
      return result("aborted", "Aborted");
    }

    if (outcome.spawnError) {
      return result("failed", `Failed to spawn: ${outcome.spawnError.message}`);
    }

    if (outcome.signal) {
      return result("failed", failureEvidence(errorMessage, outcome.signal, stderr, messages));
    }

    if (outcome.code !== 0) {
      return result("failed", failureEvidence(errorMessage ?? `exited with code ${outcome.code}`, null, stderr, messages));
    }

    if (stopReason === "aborted") {
      return result("aborted", "Aborted");
    }

    if (stopReason === "error") {
      return result("failed", failureEvidence(errorMessage, null, stderr, messages));
    }

    return result("completed", finalAnswer(messages) || "(no output)");
  } finally {
    if (promptDir) {
      fs.rmSync(promptDir, { recursive: true, force: true });
    }
  }
}

const TaskItem = Type.Object({
  agent: Type.Optional(
    Type.String({ description: "Agent name from ~/.pi/agent/agents; omit for a default child with all tools" }),
  ),
  task: Type.String({ description: "Self-contained task brief (the child cannot see this session's history)" }),
  cwd: Type.Optional(Type.String({ description: "Working directory for this child (default: the parent's)" })),
});

const SubagentParams = Type.Object({
  agent: Type.Optional(Type.String({ description: "Single mode: agent to invoke" })),
  task: Type.Optional(Type.String({ description: "Single mode: task brief" })),
  tasks: Type.Optional(
    Type.Array(TaskItem, { description: `Parallel mode: up to ${MAX_PARALLEL_TASKS} independent children` }),
  ),
});

interface SubagentDetails {
  results: ChildResult[];
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "subagent",
    label: "Subagent",
    description: [
      "Delegate a task to a child pi process with an isolated context window.",
      "Single mode: { task, agent? }. Parallel mode: { tasks: [{ task, agent?, cwd? }] }.",
      `Agents are defined in ${path.join(getAgentDir(), "agents")}/*.md; with no agent the child gets all tools and no extra system prompt.`,
      "Children inherit this session's model and thinking level unless their agent pins a model.",
    ].join(" "),
    parameters: SubagentParams,

    async execute(_toolCallId, params, signal, onUpdate, ctx): Promise<AgentToolResult<SubagentDetails>> {
      const dispatch = {
        model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined,
        thinkingLevel: ctx.thinkingLevel,
      };
      const agents = discoverAgents();
      const available = agents.map((agent) => agent.name).join(", ") || "(none defined)";

      const resolveAgent = (name: string | undefined): { agent?: AgentConfig } | { error: string } => {
        if (!name) {
          return {};
        }

        const agent = agents.find((candidate) => candidate.name === name);
        return agent ? { agent } : { error: `Unknown agent "${name}". Available: ${available}.` };
      };

      const progress = (text: string) =>
        onUpdate?.({ content: [{ type: "text", text }], details: { results: [] } });

      const runOne = (agent: AgentConfig | undefined, agentName: string, task: string, cwd: string) =>
        runChild({
          agent,
          agentName,
          task,
          cwd,
          model: dispatch.model,
          thinkingLevel: dispatch.thinkingLevel,
          signal,
          onProgress: progress,
        });

      if (params.task && params.tasks?.length) {
        return { content: [{ type: "text", text: "Provide either task or tasks, not both." }], details: { results: [] } };
      }

      // --- parallel mode ---
      if (params.tasks?.length) {
        if (params.tasks.length > MAX_PARALLEL_TASKS) {
          return {
            content: [{ type: "text", text: `Too many parallel tasks (${params.tasks.length}); max is ${MAX_PARALLEL_TASKS}.` }],
            details: { results: [] },
          };
        }

        let done = 0;
        const results = await mapWithConcurrencyLimit(params.tasks, MAX_CONCURRENCY, async (item) => {
          const resolved = resolveAgent(item.agent);
          if ("error" in resolved) {
            return { agent: item.agent ?? "?", task: item.task, status: "failed" as const, output: resolved.error, turns: 0, inputTokens: 0, outputTokens: 0 };
          }

          const cwd = item.cwd ? path.resolve(ctx.cwd, item.cwd) : ctx.cwd;
          const result = await runOne(resolved.agent, item.agent ?? "default", item.task, cwd);
          done++;
          progress(`Parallel: ${done}/${params.tasks!.length} done`);
          return result;
        });

        const succeeded = results.filter((result) => result.status === "completed").length;
        const summaries = results.map((result) => `### [${result.agent}] ${result.status}\n\n${result.output}`);
        return {
          content: [{ type: "text", text: `Parallel: ${succeeded}/${results.length} succeeded\n\n${summaries.join("\n\n---\n\n")}` }],
          details: { results },
        };
      }

      if (params.task) {
        const resolved = resolveAgent(params.agent);
        if ("error" in resolved) {
          return { content: [{ type: "text", text: resolved.error }], details: { results: [] } };
        }

        const result = await runOne(resolved.agent, params.agent ?? "default", params.task, ctx.cwd);
        return { content: [{ type: "text", text: result.output }], details: { results: [result] } };
      }

      return {
        content: [
          { type: "text", text: `Provide either task (single mode) or tasks (parallel mode). Agents: ${available}.` },
        ],
        details: { results: [] },
      };
    },
  });
}
