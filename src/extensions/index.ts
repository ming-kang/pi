import "./keybindings.ts";
import type { InlineExtension } from "../core/extensions/types.ts";
import agentExtension from "./agent/index.ts";
import btwExtension from "./btw/index.ts";
import cachedCompactionExtension from "./cached-compaction/index.ts";
import codemodeExtension from "./codemode/index.ts";
import deepwikiExtension from "./deepwiki/index.ts";
import llamaExtension from "./llama/index.ts";
import mcpExtension from "./mcp/index.ts";
import openaiAccountsExtension from "./openai-accounts/index.ts";
import providerExtension from "./provider/index.ts";
import questionExtension from "./question/index.ts";
import runSummaryExtension from "./run-summary/index.ts";
import searchExtension from "./search/index.ts";
import shellPathsExtension from "./shell-paths/index.ts";
import statuslineExtension from "./statusline/index.ts";
import tasksExtension from "./tasks/index.ts";
import toolPresentationExtension from "./tool-presentation/index.ts";
import toolSearchExtension from "./tool-search/index.ts";

export const builtInExtensions: InlineExtension[] = [
	{ name: "llama.cpp", factory: llamaExtension, builtin: true },
	// Distribution chrome resolves before the renderers it decorates: as the outermost
	// `registerToolRenderer` it receives the final definition, so `mcp`'s fallback renderer for a
	// tool whose server has not connected still applies and a user's replacement renderer keeps
	// owning its collapsed view.
	{ name: "tool-presentation", factory: toolPresentationExtension, builtin: true },
	// Replaceable: an extension that registers `codemode`, `tool_search`, or `/mcp` (such as a third-party
	// MCP extension) takes over instead of running alongside the built-in one.
	{ name: "codemode", factory: codemodeExtension, replaceable: true, builtin: true },
	{ name: "tool-search", factory: toolSearchExtension, replaceable: true, builtin: true },
	{ name: "mcp", factory: mcpExtension, replaceable: true, builtin: true },
	// Distribution additions follow upstream's built-ins.
	{ name: "Agent", factory: agentExtension, replaceable: true, builtin: true },
	{ name: "cached-compaction", factory: cachedCompactionExtension, replaceable: true, builtin: true },
	{ name: "btw", factory: btwExtension, builtin: true },
	{ name: "deepwiki", factory: deepwikiExtension, builtin: true },
	{ name: "openai-accounts", factory: openaiAccountsExtension, builtin: true },
	{ name: "provider", factory: providerExtension, builtin: true },
	{ name: "question", factory: questionExtension, builtin: true },
	{ name: "run-summary", factory: runSummaryExtension, replaceable: true, builtin: true },
	{ name: "statusline", factory: statuslineExtension, builtin: true },
	{ name: "tasks", factory: tasksExtension, replaceable: true, builtin: true },
	{ name: "search", factory: searchExtension, builtin: true },
	{ name: "shell-paths", factory: shellPathsExtension, builtin: true },
];
