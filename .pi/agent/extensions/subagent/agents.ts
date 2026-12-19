/**
 * Agent definitions: ~/.pi/agent/agents/*.md
 *
 * Each file is markdown with optional YAML frontmatter; the body becomes
 * the child's system prompt:
 *
 *   ---
 *   name: reviewer
 *   description: Read-only code reviewer
 *   tools: read, grep, find, ls   (optional; omit to give the child all tools)
 *   model: provider/model-id      (optional; omit to inherit the parent's)
 *   ---
 *
 *   You are a careful code reviewer...
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { getAgentDir, parseFrontmatter } from "@earendil-works/pi-coding-agent";

export interface AgentConfig {
  name: string;
  description: string;
  /** Tool whitelist for the child; undefined means "all tools". */
  tools?: string[];
  /** Pinned model ("provider/id"); undefined means "inherit the parent's". */
  model?: string;
  systemPrompt: string;
  filePath: string;
}

interface AgentFrontmatter {
  name?: unknown;
  description?: unknown;
  tools?: unknown;
  model?: unknown;
}

function parseToolList(value: unknown): string[] | undefined {
  const text = Array.isArray(value) ? value.join(",") : typeof value === "string" ? value : "";
  const tools = text
    .split(",")
    .map((tool) => tool.trim())
    .filter(Boolean);
  return tools.length > 0 ? tools : undefined;
}

function loadAgent(filePath: string): AgentConfig | null {
  let content: string;
  try {
    content = fs.readFileSync(filePath, "utf-8");
  } catch {
    return null;
  }

  const { frontmatter, body } = parseFrontmatter<AgentFrontmatter>(content);
  if (typeof frontmatter.name !== "string" || typeof frontmatter.description !== "string") {
    return null; // missing required fields: skip, don't take down discovery
  }

  return {
    name: frontmatter.name,
    description: frontmatter.description,
    tools: parseToolList(frontmatter.tools),
    model: typeof frontmatter.model === "string" ? frontmatter.model : undefined,
    systemPrompt: body,
    filePath,
  };
}

export function discoverAgents(): AgentConfig[] {
  const dir = path.join(getAgentDir(), "agents");
  if (!fs.existsSync(dir)) return [];

  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => (entry.isFile() || entry.isSymbolicLink()) && entry.name.endsWith(".md"))
    .map((entry) => loadAgent(path.join(dir, entry.name)))
    .filter((agent): agent is AgentConfig => agent !== null);
}
