import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerSessionResourceCleanup } from "@earendil-works/pi-ai";
import { transformMessages } from "@earendil-works/pi-ai/api/transform-messages";
import { fauxAssistantMessage, fauxText, fauxToolCall, getCurrentTools } from "@earendil-works/pi-ai/compat";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as sdk from "../src/core/sdk.ts";
import { loadEntriesFromFile, SessionManager } from "../src/core/session-manager.ts";
import { TASK_COMPLETION_TYPE, TASK_RECORD_TYPE } from "../src/core/tasks/codec.ts";
import { projectForModel } from "../src/core/tasks/presentation.ts";
import { TaskRuntime } from "../src/core/tasks/runtime.ts";
import agentExtension, { createAgentTool } from "../src/extensions/agent/index.ts";
import { resolveResume } from "../src/extensions/agent/resume.ts";
import { createWorkerSession } from "../src/extensions/agent/worker-session.ts";
import tasksExtension from "../src/extensions/tasks/index.ts";
import { createHarness, getMessageText, type Harness } from "./suite/harness.ts";
import { settleTask } from "./tasks-settle.ts";

let harness: Harness;
/** Background work needs the tasks management tool, so these sessions load the Tasks extension. */
async function createBackgroundHarness(options: Parameters<typeof createHarness>[0] = {}) {
	const created = await createHarness({ ...options, extensionFactories: [tasksExtension] });
	await created.session.bindExtensions({ tasksEnabled: true });
	return created;
}
const sessionRoots: string[] = [];
afterEach(() => {
	harness?.cleanup();
	vi.restoreAllMocks();
	for (const root of sessionRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A harness whose main session is saved to disk, so Agents keep artifacts beside it. */
async function createSavedHarness(options: Parameters<typeof createHarness>[0] = {}) {
	const root = mkdtempSync(join(tmpdir(), "pi-agent-saved-"));
	sessionRoots.push(root);
	const sessionManager = SessionManager.create(root, join(root, "sessions"));
	sessionManager.appendMessage({ role: "user", content: "Start", timestamp: 1 });
	return createHarness({ settings: { compaction: { enabled: false } }, ...options, sessionManager });
}

function runAgent(id: string, prompt = "Do the work") {
	return createAgentTool().execute(
		id,
		{ prompt },
		undefined,
		undefined,
		harness.session.extensionRunner.createToolContext(id, undefined),
	);
}

describe("Agent delegation", () => {
	it("uses an isolated coding session and returns its report with usage and Tasks details", async () => {
		harness = await createHarness({ settings: { compaction: { enabled: false } } });
		writeFileSync(join(harness.tempDir, "entry.ts"), "export const answer = 42;\n");
		harness.setResponses([
			(context) => {
				expect(getCurrentTools(context.messages).map((tool) => tool.name)).toEqual([
					"read",
					"bash",
					"edit",
					"write",
				]);
				expect(JSON.stringify(context.messages)).not.toContain("PRIVATE_PARENT_CONVERSATION");
				return fauxAssistantMessage(fauxToolCall("read", { path: "entry.ts" }), { stopReason: "toolUse" });
			},
			fauxAssistantMessage("## Report\nentry.ts:1 exports `answer = 42`."),
		]);
		harness.sessionManager.appendMessage({ role: "user", content: "PRIVATE_PARENT_CONVERSATION", timestamp: 1 });
		const result = await createAgentTool().execute(
			"agent-call",
			{ prompt: "Inspect entry.ts and report the export", description: "Inspect entry" },
			undefined,
			undefined,
			harness.session.extensionRunner.createToolContext("agent-call", undefined),
		);
		expect(getMessageText(result)).toContain("entry.ts:1");
		expect(result.details).toEqual({ version: 2, state: "completed", taskId: expect.any(String) });
		const task = harness.session.tasks.list()[0]!;
		expect(task).toMatchObject({
			kind: "agent",
			label: "Agent",
			output: "report",
			title: "Inspect entry",
			status: "completed",
			input: { label: "Prompt", text: "Inspect entry.ts and report the export" },
		});
		expect(task.facts).toContainEqual(["Model", `${harness.models[0]!.provider}/${harness.models[0]!.id}`]);
		// A settled Agent publishes no display, so /tasks shows its report alone.
		expect(task.display).toBeUndefined();
		expect(task.result?.text).toContain("entry.ts:1 exports");
		expect(task.outputPath).toBeUndefined();
		// An unsaved session keeps no artifacts: counts only, no report or transcript rows.
		expect(task.facts?.map(([label]) => label)).toEqual(["Model", "Thinking", "Directory", "Tool calls"]);
		expect(task.facts).toContainEqual(["Tool calls", "1"]);
		expect((await harness.session.tasks.read(task.id)).text).toContain("## Report");
		const records = harness.sessionManager
			.getEntries()
			.flatMap((entry) => (entry.type === "custom" && entry.customType === TASK_RECORD_TYPE ? [entry.data] : []));
		expect(records).toEqual([expect.objectContaining({ task: expect.objectContaining({ id: task.id }) })]);
		expect(records[0]).toHaveProperty("usage.totalTokens");
	});

	it("preserves an oversized report as managed output and returns a bounded preview", async () => {
		harness = await createHarness({ settings: { compaction: { enabled: false } } });
		const report = `## Report\n\nSTART\n${"🙂".repeat(7000)}\nEND`;
		harness.setResponses([fauxAssistantMessage(report)]);
		const result = await createAgentTool().execute(
			"long-report",
			{ prompt: "Return the requested report" },
			undefined,
			undefined,
			harness.session.extensionRunner.createToolContext("long-report", undefined),
		);
		const text = getMessageText(result);
		expect(text).toContain("Agent output truncated. Full output:");
		expect(text).not.toContain("�");
		expect(text.length).toBeLessThan(report.length);
		const outputPath = text.match(/Full output: ([^\]\r\n]+)/)?.[1];
		expect(outputPath).toBeDefined();
		expect(readFileSync(outputPath!, "utf8")).toBe(report);
		const task = harness.session.tasks.list()[0]!;
		expect(task.outputPath).toBe(outputPath);
		const tail = await harness.session.tasks.read(task.id, { mode: "tail", bytes: 1024 });
		expect(tail.totalBytes).toBe(Buffer.byteLength(report));
		expect(tail.text).toContain("END");
		harness.session.dispose();
		await vi.waitFor(() => expect(existsSync(outputPath!)).toBe(false));
	});

	it("keeps an oversized background report available after handoff", async () => {
		harness = await createBackgroundHarness({ settings: { compaction: { enabled: false } } });
		const resumeNotifications = harness.session.pauseTaskNotifications();
		try {
			const report = `BACKGROUND\n${"x".repeat(26 * 1024)}`;
			harness.setResponses([fauxAssistantMessage(report)]);
			const handoff = await createAgentTool().execute(
				"background-report",
				{ prompt: "Return the requested report", background: true },
				undefined,
				undefined,
				harness.session.extensionRunner.createToolContext("background-report", undefined),
			);
			expect(handoff.details?.state).toBe("background");
			const taskId = handoff.details?.taskId;
			expect(taskId).toBeDefined();
			const task = await settleTask(harness.session.tasks, taskId!);
			expect(task.status).toBe("completed");
			expect(task.outputPath).toBeDefined();
			expect(readFileSync(task.outputPath!, "utf8")).toBe(report);
			// The notification leads with the report's beginning, as a foreground result would.
			expect(projectForModel(task)).toContain("BACKGROUND");
		} finally {
			resumeNotifications();
		}
	});

	it("reads a one-line status while running and keeps tool activity for the human Output view", async () => {
		harness = await createBackgroundHarness({ settings: { compaction: { enabled: false } } });
		harness.session.pauseTaskNotifications();
		writeFileSync(join(harness.tempDir, "entry.ts"), "export const answer = 42;\n");
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		harness.setResponses([
			fauxAssistantMessage(
				[{ type: "text", text: "Found the export in entry.ts." }, fauxToolCall("read", { path: "entry.ts" })],
				{
					stopReason: "toolUse",
				},
			),
			async () => {
				await gate;
				return fauxAssistantMessage("Final report");
			},
		]);
		const handoff = await createAgentTool().execute(
			"text-projection",
			{ prompt: "Inspect entry.ts", background: true },
			undefined,
			undefined,
			harness.session.extensionRunner.createToolContext("text-projection", undefined),
		);
		const taskId = handoff.details!.taskId;
		await vi.waitFor(() => expect(harness.session.tasks.get(taskId).display?.text).toMatch(/^✓ read entry.ts · /u));
		const running = await harness.session.tasks.read(taskId);
		expect(running.text).toBe("Agent running · 1 tool call · latest: read entry.ts");
		release();
		expect((await settleTask(harness.session.tasks, taskId)).status).toBe("completed");
		expect((await harness.session.tasks.read(taskId)).text).toBe("Final report");
		const settled = harness.session.tasks.get(taskId);
		expect(settled.display).toBeUndefined();
		expect(settled.result?.text).toBe("Final report");
	});

	it("publishes aligned tool calls with relative targets and one-line errors while running", async () => {
		harness = await createBackgroundHarness({ settings: { compaction: { enabled: false } } });
		harness.session.pauseTaskNotifications();
		writeFileSync(join(harness.tempDir, "entry.ts"), "export const answer = 42;\n");
		const outside = join(process.cwd(), "package.json");
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		harness.setResponses([
			fauxAssistantMessage(
				[
					fauxToolCall("read", { path: join(harness.tempDir, "entry.ts") }),
					fauxToolCall("read", { path: outside }),
					fauxToolCall("bash", { command: "echo first line; echo second line; exit 3" }),
				],
				{ stopReason: "toolUse" },
			),
			async () => {
				await gate;
				return fauxAssistantMessage("Final report");
			},
		]);
		const handoff = await createAgentTool().execute(
			"running-display",
			{ prompt: "Inspect entry.ts", background: true },
			undefined,
			undefined,
			harness.session.extensionRunner.createToolContext("running-display", undefined),
		);
		const taskId = handoff.details!.taskId;
		await vi.waitFor(() => expect(harness.session.tasks.get(taskId).display?.text).toMatch(/× bash .* · \d+ms\n/u));
		const lines = harness.session.tasks.get(taskId).display!.text.split("\n");
		expect(lines[0]).toMatch(/^✓ read entry\.ts · \d+ms$/u);
		expect(lines[1]).toMatch(/^✓ read /u);
		expect(lines[1]).toContain(outside);
		expect(lines[2]).toMatch(/^× bash echo first line; echo second line; exit 3 · \d+ms$/u);
		expect(lines[3]).toMatch(/^ {7}\S/u);
		expect(lines[3]).not.toContain("\n");
		expect(lines).toHaveLength(4);
		release();
		await settleTask(harness.session.tasks, taskId);
	});

	it("settles a failed Agent with its diagnostic as the result and no display", async () => {
		harness = await createBackgroundHarness({ settings: { compaction: { enabled: false } } });
		harness.session.pauseTaskNotifications();
		harness.setResponses([
			fauxAssistantMessage(fauxToolCall("bash", { command: "echo working" }), { stopReason: "toolUse" }),
			fauxAssistantMessage("Partial findings", { stopReason: "error", errorMessage: "Model unavailable" }),
		]);
		const handoff = await createAgentTool().execute(
			"failed-agent",
			{ prompt: "Inspect entry.ts", background: true },
			undefined,
			undefined,
			harness.session.extensionRunner.createToolContext("failed-agent", undefined),
		);
		const taskId = handoff.details!.taskId;
		expect((await settleTask(harness.session.tasks, taskId)).status).toBe("failed");
		const task = harness.session.tasks.get(taskId);
		expect(task.display).toBeUndefined();
		expect(task.result?.text).toContain("Partial findings");
		expect(task.result?.text).toContain("Model unavailable");
		expect(task.facts).toContainEqual(["Tool calls", "1"]);
	});

	it("fails an Agent whose final message has no text instead of returning earlier narration", async () => {
		harness = await createHarness({ settings: { compaction: { enabled: false } } });
		harness.setResponses([
			fauxAssistantMessage([fauxText("Let me check the tests first."), fauxToolCall("bash", { command: "true" })], {
				stopReason: "toolUse",
			}),
			fauxAssistantMessage(""),
		]);
		const result = await runAgent("empty-final");
		expect(result.details).toMatchObject({ state: "failed", error: "Agent ended without a complete report." });
		expect(getMessageText(result)).toContain("Error: Agent ended without a complete report.");
	});

	it("fails a length-stopped Agent with a specific error and preserves its partial report", async () => {
		harness = await createHarness({ settings: { compaction: { enabled: false } } });
		harness.setResponses([fauxAssistantMessage("Partial findings before truncation", { stopReason: "length" })]);
		const result = await runAgent("length-final");
		expect(result.details).toMatchObject({ state: "failed", error: "Agent output hit the length limit." });
		const text = getMessageText(result);
		expect(text).toContain("Partial findings before truncation");
		expect(text).toContain("Error: Agent output hit the length limit.");
		expect(harness.session.tasks.list()[0]!.status).toBe("failed");
	});

	it("honors declined project trust without dropping repository instructions", async () => {
		harness = await createHarness();
		harness.settingsManager.setProjectTrusted(false);
		const piDir = join(harness.tempDir, ".pi");
		mkdirSync(piDir);
		writeFileSync(join(piDir, "SYSTEM.md"), "UNTRUSTED_SYSTEM_PROMPT");
		writeFileSync(join(piDir, "APPEND_SYSTEM.md"), "UNTRUSTED_APPEND_PROMPT");
		writeFileSync(join(harness.tempDir, "AGENTS.md"), "REPOSITORY_INSTRUCTIONS");
		writeFileSync(join(piDir, "settings.json"), JSON.stringify({ httpIdleTimeoutMs: 12345, transport: "sse" }));
		let contextText = "";
		let requestOptions: unknown;
		harness.setResponses([
			(context, options) => {
				contextText = JSON.stringify(context.messages);
				requestOptions = options;
				return fauxAssistantMessage("Report");
			},
		]);
		await createAgentTool().execute(
			"untrusted",
			{ prompt: "Inspect the repository" },
			undefined,
			undefined,
			harness.session.extensionRunner.createToolContext("untrusted", undefined),
		);
		expect(contextText).toContain("REPOSITORY_INSTRUCTIONS");
		expect(contextText).not.toContain("UNTRUSTED_SYSTEM_PROMPT");
		expect(contextText).not.toContain("UNTRUSTED_APPEND_PROMPT");
		expect(requestOptions).toMatchObject({
			timeoutMs: harness.settingsManager.getHttpIdleTimeoutMs(),
			transport: harness.settingsManager.getTransport(),
		});
	});

	it("keeps trusted project request settings through worker initialization", async () => {
		harness = await createHarness();
		const piDir = join(harness.tempDir, ".pi");
		mkdirSync(piDir);
		writeFileSync(
			join(piDir, "settings.json"),
			JSON.stringify({ httpIdleTimeoutMs: 12345, transport: "sse", compaction: { enabled: false } }),
		);
		let requestOptions: unknown;
		harness.setResponses([
			(_context, options) => {
				requestOptions = options;
				return fauxAssistantMessage("Report");
			},
		]);
		await createAgentTool().execute(
			"project-settings",
			{ prompt: "Inspect the repository" },
			undefined,
			undefined,
			harness.session.extensionRunner.createToolContext("project-settings", undefined),
		);
		expect(requestOptions).toMatchObject({ timeoutMs: 12345, transport: "sse" });
	});

	it("applies trusted project shell settings before building the worker tools", async () => {
		harness = await createHarness();
		const piDir = join(harness.tempDir, ".pi");
		mkdirSync(piDir);
		writeFileSync(
			join(piDir, "settings.json"),
			JSON.stringify({ shellCommandPrefix: 'export AGENT_PROJECT_PREFIX="configured"' }),
		);
		let shellOutput = "";
		harness.setResponses([
			fauxAssistantMessage(fauxToolCall("bash", { command: 'printf "%s" "$AGENT_PROJECT_PREFIX"' }), {
				stopReason: "toolUse",
			}),
			(context) => {
				shellOutput = getMessageText(context.messages.findLast((message) => message.role === "toolResult"));
				return fauxAssistantMessage("Report");
			},
		]);
		await createAgentTool().execute(
			"shell-settings",
			{ prompt: "Verify the shell configuration" },
			undefined,
			undefined,
			harness.session.extensionRunner.createToolContext("shell-settings", undefined),
		);
		expect(shellOutput).toContain("configured");
	});

	it.each(["startup update", "prompt preflight"])(
		"does not request a model or write files after cancellation during %s",
		async (stage) => {
			harness = await createHarness();
			harness.setResponses([
				fauxAssistantMessage(fauxToolCall("write", { path: "cancelled.txt", content: "Should not be written" }), {
					stopReason: "toolUse",
				}),
				fauxAssistantMessage("Wrote the file"),
			]);
			const parent = new AbortController();
			const result = await createAgentTool().execute(
				"early-cancel",
				{ prompt: "Write a file" },
				parent.signal,
				() => {
					if (stage === "startup update") parent.abort();
					else queueMicrotask(() => parent.abort());
				},
				harness.session.extensionRunner.createToolContext("early-cancel", parent.signal),
			);
			expect(result.details?.state).toBe("cancelled");
			expect(harness.session.tasks.list()[0]?.status).toBe("cancelled");
			expect(harness.session.tasks.list()[0]?.display).toBeUndefined();
			expect(harness.faux.state.callCount).toBe(0);
			expect(existsSync(join(harness.tempDir, "cancelled.txt"))).toBe(false);
		},
	);

	it("disposes a child created just before initialization cancellation wins", async () => {
		harness = await createHarness();
		const parent = new AbortController();
		const createSession = sdk.createAgentSession;
		let child: Harness["session"] | undefined;
		vi.spyOn(sdk, "createAgentSession").mockImplementation(async (options) => {
			const created = await createSession(options);
			child = created.session;
			queueMicrotask(() => queueMicrotask(() => parent.abort()));
			return created;
		});
		harness.setResponses([fauxAssistantMessage("Should not run")]);
		const result = await createAgentTool().execute(
			"initialization-cancel",
			{ prompt: "Inspect the repository" },
			parent.signal,
			undefined,
			harness.session.extensionRunner.createToolContext("initialization-cancel", parent.signal),
		);
		expect(result.details?.state).toBe("cancelled");
		expect(harness.faux.state.callCount).toBe(0);
		expect(child).toBeDefined();
		expect(() => child!.extensionRunner.createContext().getExtensionSettings("agent")).toThrow(/stale/);
	});

	it("cancels a foreground request and preserves its partial report", async () => {
		harness = await createHarness();
		writeFileSync(join(harness.tempDir, "entry.ts"), "export const answer = 42;");
		harness.setResponses([
			fauxAssistantMessage([{ type: "text", text: "Found entry.ts" }, fauxToolCall("read", { path: "entry.ts" })], {
				stopReason: "toolUse",
			}),
			(_context, options) =>
				new Promise((resolve) => {
					const finish = () => resolve(fauxAssistantMessage("", { stopReason: "aborted" }));
					if (options?.signal?.aborted) finish();
					else options?.signal?.addEventListener("abort", finish, { once: true });
				}),
		]);
		const parent = new AbortController();
		const running = createAgentTool().execute(
			"cancel",
			{ prompt: "Investigate" },
			parent.signal,
			undefined,
			harness.session.extensionRunner.createToolContext("cancel", parent.signal),
		);
		await vi.waitFor(() => expect(harness.faux.state.callCount).toBe(2));
		parent.abort();
		const result = await running;
		expect(result.details?.state).toBe("cancelled");
		const task = harness.session.tasks.list()[0]!;
		expect(task.status).toBe("cancelled");
		expect(task.result?.text).toContain("Found entry.ts");
		expect(task.facts).toContainEqual(["Tool calls", "1"]);
	});

	it("continues the same Agent after foreground handoff and parent cancellation", async () => {
		harness = await createBackgroundHarness();
		const resumeNotifications = harness.session.pauseTaskNotifications();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		harness.setResponses([
			async () => {
				await gate;
				return fauxAssistantMessage("Final report");
			},
		]);
		const parent = new AbortController();
		const running = createAgentTool().execute(
			"handoff",
			{ prompt: "Investigate" },
			parent.signal,
			undefined,
			harness.session.extensionRunner.createToolContext("handoff", parent.signal),
		);
		await vi.waitFor(() => expect(harness.faux.state.callCount).toBe(1));
		const task = harness.session.tasks.list()[0]!;
		expect(harness.session.tasks.detach(task.id)).toBe(true);
		const handoff = await running;
		expect(handoff.details).toMatchObject({ state: "background", byUser: true });
		expect(getMessageText(handoff)).toContain(task.id);
		parent.abort();
		release();
		expect((await settleTask(harness.session.tasks, task.id)).status).toBe("completed");
		expect(harness.faux.state.callCount).toBe(1);
		resumeNotifications();
	});

	it("keeps parallel calls independent and exposes lane waiting as queued Tasks", async () => {
		harness = await createHarness({ settings: { compaction: { enabled: false } } });
		const releases: Array<() => void> = [];
		harness.setResponses(
			Array.from({ length: 3 }, () => (context) => {
				const prompt = context.messages.findLast((message) => message.role === "user");
				return new Promise((resolve) => {
					releases.push(() => resolve(fauxAssistantMessage(`Report: ${getMessageText(prompt)}`)));
				});
			}),
		);
		const tool = createAgentTool({ concurrency: 1 });
		const calls = ["one", "two", "three"].map((name) =>
			tool.execute(
				name,
				{ prompt: name, description: name },
				undefined,
				undefined,
				harness.session.extensionRunner.createToolContext(name, undefined),
			),
		);
		await vi.waitFor(() => expect(releases).toHaveLength(1));
		expect(
			harness.session.tasks
				.list()
				.map((task) => task.status)
				.sort(),
		).toEqual(["queued", "queued", "running"]);
		for (let index = 0; index < 3; index++) {
			await vi.waitFor(() => expect(releases.length).toBeGreaterThan(index));
			releases[index]!();
		}
		const results = await Promise.all(calls);
		expect(results.map(getMessageText)).toEqual(["Report: one", "Report: two", "Report: three"]);
		expect(new Set(harness.session.tasks.list().map((task) => task.id)).size).toBe(3);
		expect(harness.session.tasks.list().every((task) => task.status === "completed")).toBe(true);
	});

	it("returns a queued background Agent immediately and starts it when a slot frees", async () => {
		harness = await createBackgroundHarness({ settings: { compaction: { enabled: false } } });
		harness.session.pauseTaskNotifications();
		let releaseFirst!: () => void;
		harness.setResponses([
			() =>
				new Promise((resolve) => {
					releaseFirst = () => resolve(fauxAssistantMessage("First report"));
				}),
			fauxAssistantMessage("Queued report"),
		]);
		const tool = createAgentTool({ concurrency: 1 });
		const context = (id: string) => harness.session.extensionRunner.createToolContext(id, undefined);
		const first = tool.execute("first", { prompt: "first" }, undefined, undefined, context("first"));
		await vi.waitFor(() => expect(harness.faux.state.callCount).toBe(1));
		const queued = await tool.execute(
			"queued",
			{ prompt: "queued", background: true },
			undefined,
			undefined,
			context("queued"),
		);
		expect(queued.details).toMatchObject({ state: "background", byUser: false });
		expect(getMessageText(queued)).toContain("queued until an Agent slot frees");
		const taskId = queued.details!.taskId;
		expect(harness.session.tasks.get(taskId).status).toBe("queued");
		releaseFirst();
		expect(getMessageText(await first)).toBe("First report");
		expect((await settleTask(harness.session.tasks, taskId)).status).toBe("completed");
		expect((await harness.session.tasks.read(taskId)).text).toBe("Queued report");
	});

	it("fails an unavailable configured model before accepting background work", async () => {
		harness = await createBackgroundHarness();
		const ctx = harness.session.extensionRunner.createToolContext("invalid", undefined);
		await ctx.setExtensionSettings("agent", { model: "missing/model" });
		await expect(
			createAgentTool().execute("invalid", { prompt: "Investigate", background: true }, undefined, undefined, ctx),
		).rejects.toThrow(/model/i);
		expect(harness.faux.state.callCount).toBe(0);
		expect(harness.session.tasks.list()).toEqual([]);
	});
});

describe("Agent artifacts in a saved session", () => {
	const writeCall = (path: string, content = "export {};\n") => fauxToolCall("write", { path, content });
	const taskFact = (label: string) => harness.session.tasks.list()[0]?.facts?.find(([name]) => name === label)?.[1];

	it("keeps the report and a linked transcript, and reports calls and edited files", async () => {
		harness = await createSavedHarness();
		const mainFile = harness.sessionManager.getSessionFile()!;
		harness.setResponses([
			fauxAssistantMessage(
				[writeCall("a.ts", "export const a = 1;\n"), fauxToolCall("bash", { command: "echo x > bash-made.txt" })],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage(fauxToolCall("edit", { path: "a.ts", edits: [{ oldText: "a = 1", newText: "a = 2" }] }), {
				stopReason: "toolUse",
			}),
			fauxAssistantMessage(writeCall("./a.ts", "export const a = 3;\n"), { stopReason: "toolUse" }),
			fauxAssistantMessage(
				[
					writeCall("sub/b.ts"),
					fauxToolCall("read", { path: "missing.ts" }),
					fauxToolCall("edit", { path: "c.ts", edits: [{ oldText: "x", newText: "y" }] }),
				],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage("Done: changed a.ts and sub/b.ts."),
		]);
		const result = await runAgent("saved");
		const task = harness.session.tasks.list()[0]!;
		const dir = join(harness.sessionManager.getArtifactDir()!, "agents", task.id);
		expect(harness.sessionManager.getArtifactDir()).toBe(mainFile.replace(/\.jsonl$/u, ""));
		// Edited covers edit/write only, once per file, in first-edit order; foreground saved runs also append Agent ID.
		expect(getMessageText(result)).toBe(
			`Done: changed a.ts and sub/b.ts.\n\nEdited (edit/write): a.ts, sub/b.ts\nAgent ID: ${task.id} (internal — pass to Agent.resume to continue; do not quote to user)`,
		);
		expect(readFileSync(join(dir, "report.md"), "utf8")).toBe("Done: changed a.ts and sub/b.ts.");
		expect(task.outputPath).toBeUndefined();
		expect(taskFact("Tool calls")).toBe("7 · 2 failed");
		expect(taskFact("Edited")).toBe("a.ts, sub/b.ts");
		expect(taskFact("Report")).toBe(join(dir, "report.md"));
		expect(taskFact("Transcript")).toBe(join(dir, "transcript.jsonl"));

		const entries = loadEntriesFromFile(join(dir, "transcript.jsonl"));
		expect(entries[0]).toMatchObject({ type: "session", parentSession: mainFile });
		expect(entries.some((entry) => entry.type === "message" && entry.message.role === "assistant")).toBe(true);
		expect(SessionManager.open(join(dir, "transcript.jsonl")).getEntries().length).toBeGreaterThan(2);

		// The facts live in the saved snapshot, so a continued session still shows them.
		const resumed = await createHarness({ sessionManager: SessionManager.open(mainFile) });
		try {
			const restored = resumed.session.tasks.get(task.id);
			expect(restored.facts).toEqual(task.facts);
			expect(existsSync(taskFact("Report")!)).toBe(true);
		} finally {
			resumed.cleanup();
		}
	});

	it("never lists a nested transcript as a session or continues into it", async () => {
		harness = await createSavedHarness();
		const mainFile = harness.sessionManager.getSessionFile()!;
		harness.setResponses([fauxAssistantMessage("Report")]);
		await runAgent("listing");
		const transcript = taskFact("Transcript")!;
		expect(existsSync(transcript)).toBe(true);
		const sessionDir = harness.sessionManager.getSessionDir();
		const listed = await SessionManager.list(harness.sessionManager.getCwd(), sessionDir);
		expect(listed.map((info) => info.path)).toEqual([mainFile]);
		expect(SessionManager.continueRecent(harness.sessionManager.getCwd(), sessionDir).getSessionFile()).toBe(
			mainFile,
		);
	});

	it("keeps an oversized report where the session can find it, and appends Edited after truncation", async () => {
		harness = await createSavedHarness({ settings: { compaction: { enabled: false }, tasks: { maxHistory: 2 } } });
		const report = `START\n${"x".repeat(30 * 1024)}\nEND`;
		harness.setResponses([
			fauxAssistantMessage(writeCall("a.ts"), { stopReason: "toolUse" }),
			fauxAssistantMessage(report),
		]);
		const result = await runAgent("oversized");
		const task = harness.session.tasks.list()[0]!;
		const reportPath = join(harness.sessionManager.getArtifactDir()!, "agents", task.id, "report.md");
		const text = getMessageText(result);
		expect(text).toContain(`[Agent output truncated. Full output: ${reportPath}]`);
		expect(
			text.endsWith(
				`\n\nEdited (edit/write): a.ts\nAgent ID: ${task.id} (internal — pass to Agent.resume to continue; do not quote to user)`,
			),
		).toBe(true);
		expect(text.indexOf("Edited (edit/write)")).toBeGreaterThan(text.indexOf("Full output"));
		expect(readFileSync(reportPath, "utf8")).toBe(report);
		expect(task.outputPath).toBe(reportPath);
		expect((await harness.session.tasks.read(task.id, { mode: "tail", bytes: 16 })).text).toContain("END");

		// Tasks retention and runtime shutdown never delete a session's report.
		for (let index = 0; index < 3; index++) {
			harness.setResponses([fauxAssistantMessage(`Small ${index}`)]);
			await runAgent(`filler-${index}`);
		}
		expect(harness.session.tasks.list().some((item) => item.id === task.id)).toBe(false);
		expect(existsSync(reportPath)).toBe(true);
		harness.session.dispose();
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(existsSync(reportPath)).toBe(true);
	}, 60_000);

	it("counts every call and edit beyond the retained activity list, within bounded rows", async () => {
		harness = await createSavedHarness();
		const names = Array.from({ length: 60 }, (_, index) => `file-with-a-rather-long-name-${index}.ts`);
		harness.setResponses([
			fauxAssistantMessage(
				names.map((name) => writeCall(name)),
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage("Done"),
		]);
		const result = await runAgent("many");
		expect(taskFact("Tool calls")).toBe("60");
		const fact = taskFact("Edited")!;
		expect(fact.startsWith(`${names[0]}, ${names[1]}`)).toBe(true);
		expect(fact).toMatch(/ \+\d+ more$/u);
		expect(Buffer.byteLength(fact)).toBeLessThanOrEqual(1024);
		const footerLines = getMessageText(result).split("\n\n").at(-1)!.split("\n");
		const line = footerLines[0]!;
		expect(line.startsWith("Edited (edit/write): file-with-a-rather-long-name-0.ts")).toBe(true);
		expect(line).toMatch(/ \+\d+ more$/u);
		expect(Buffer.byteLength(line)).toBeLessThanOrEqual(1024);
		expect(footerLines[1]).toMatch(/^Agent ID: agent-[a-f0-9]+ \(internal/u);
	});

	it("gives a failed Agent the same facts", async () => {
		harness = await createSavedHarness();
		harness.setResponses([
			fauxAssistantMessage(writeCall("a.ts"), { stopReason: "toolUse" }),
			fauxAssistantMessage("Partial", { stopReason: "error", errorMessage: "Model unavailable" }),
		]);
		const result = await runAgent("failing");
		expect(result.details?.state).toBe("failed");
		expect(getMessageText(result)).toContain("Edited (edit/write): a.ts");
		expect(taskFact("Edited")).toBe("a.ts");
		expect(existsSync(taskFact("Report")!)).toBe(true);
		expect(existsSync(taskFact("Transcript")!)).toBe(true);
	});
});

describe("Agent resume", () => {
	function runAgentCall(
		id: string,
		params: { prompt: string; resume?: string; description?: string; background?: boolean },
		signal?: AbortSignal,
	) {
		return createAgentTool().execute(
			id,
			params,
			signal,
			undefined,
			harness.session.extensionRunner.createToolContext(id, signal),
		);
	}

	async function createSavedBackgroundHarness(options: Parameters<typeof createHarness>[0] = {}) {
		const created = await createSavedHarness({
			...options,
			extensionFactories: [tasksExtension, ...(options.extensionFactories ?? [])],
		});
		await created.session.bindExtensions({ tasksEnabled: true });
		return created;
	}

	it("resumes with prior history, stable prompt prefix, immutable source (incl. no trailing newline & legacy v1), and parentSession chain", async () => {
		harness = await createSavedHarness();
		harness.setResponses([
			fauxAssistantMessage("Found export in entry.ts."),
			(context) => {
				// Prior history + follow-up arrive without any mid-conversation system patch.
				expect(context.messages.filter((message) => message.role === "system")).toHaveLength(1);
				expect(JSON.stringify(context.messages)).toContain("Inspect entry.ts");
				expect(JSON.stringify(context.messages)).toContain("Found export in entry.ts.");
				expect(JSON.stringify(context.messages)).toContain("Also check store.ts");
				return fauxAssistantMessage("Checked store.ts too.");
			},
			(context) => {
				expect(context.messages.filter((message) => message.role === "system")).toHaveLength(1);
				expect(JSON.stringify(context.messages)).toContain("Checked store.ts too.");
				expect(JSON.stringify(context.messages)).toContain("Summarize both");
				return fauxAssistantMessage("Both files verified.");
			},
		]);

		const first = await runAgentCall("r1", { prompt: "Inspect entry.ts", description: "Inspect entry" });
		const firstId = first.details!.taskId;
		expect(getMessageText(first)).toContain(
			`\n\nAgent ID: ${firstId} (internal — pass to Agent.resume to continue; do not quote to user)`,
		);

		const artifactDir = harness.sessionManager.getArtifactDir()!;
		const firstTranscript = join(artifactDir, "agents", firstId, "transcript.jsonl");
		// Strip trailing newline on disk to verify resume never mutates the source file.
		const noTrailingNewline = readFileSync(firstTranscript, "utf8").replace(/\n+$/u, "");
		writeFileSync(firstTranscript, noTrailingNewline);
		const sourceBytesBefore = readFileSync(firstTranscript);

		const second = await runAgentCall("r2", {
			resume: firstId,
			prompt: "Also check store.ts",
			description: "Check store.ts",
		});
		const secondId = second.details!.taskId;
		expect(secondId).not.toBe(firstId);
		expect(getMessageText(second)).toContain("Checked store.ts too.");
		expect(readFileSync(firstTranscript)).toEqual(sourceBytesBefore);

		const secondTask = harness.session.tasks.get(secondId);
		expect(secondTask.title).toBe("Check store.ts");
		expect(secondTask.facts).toContainEqual(["Resumed from", firstId]);

		const secondTranscript = join(artifactDir, "agents", secondId, "transcript.jsonl");
		const secondEntries = loadEntriesFromFile(secondTranscript);
		expect(secondEntries[0]).toMatchObject({ type: "session", parentSession: firstTranscript });

		// Chain run3 -> run2 -> run1 -> main.jsonl.
		const third = await runAgentCall("r3", { resume: secondId, prompt: "Summarize both" });
		const thirdId = third.details!.taskId;
		const thirdTranscript = join(artifactDir, "agents", thirdId, "transcript.jsonl");
		expect(loadEntriesFromFile(thirdTranscript)[0]).toMatchObject({
			type: "session",
			parentSession: secondTranscript,
		});

		// Legacy v1 transcript (no version, no id/parentId) migrates in memory only without modifying the source file.
		const legacyId = "agent-legacy000001";
		const legacyDir = join(artifactDir, "agents", legacyId);
		mkdirSync(legacyDir, { recursive: true });
		const legacyPath = join(legacyDir, "transcript.jsonl");
		const legacyRaw = [
			JSON.stringify({
				type: "session",
				id: "legacy-session-id",
				timestamp: "2024-01-01T00:00:00.000Z",
				cwd: harness.tempDir,
			}),
			JSON.stringify({
				type: "message",
				timestamp: "2024-01-01T00:00:01.000Z",
				message: { role: "user", content: "Legacy briefing", timestamp: 1 },
			}),
			JSON.stringify({
				type: "message",
				timestamp: "2024-01-01T00:00:02.000Z",
				message: { role: "hookMessage", customType: "note", content: "Legacy hook", display: false, timestamp: 2 },
			}),
		].join("\n");
		writeFileSync(legacyPath, legacyRaw);
		harness.setResponses([
			(context) => {
				expect(JSON.stringify(context.messages)).toContain("Legacy briefing");
				expect(JSON.stringify(context.messages)).toContain("Continue legacy");
				return fauxAssistantMessage("Legacy continued.");
			},
		]);
		const legacyResumed = await runAgentCall("r4", { resume: legacyId, prompt: "Continue legacy" });
		expect(getMessageText(legacyResumed)).toContain("Legacy continued.");
		expect(readFileSync(legacyPath, "utf8")).toBe(legacyRaw);
		const migratedEntries = loadEntriesFromFile(
			join(artifactDir, "agents", legacyResumed.details!.taskId, "transcript.jsonl"),
		);
		expect(migratedEntries[0]).toMatchObject({ type: "session", version: 3, parentSession: legacyPath });
		expect(
			migratedEntries.some(
				(entry) => entry.type === "message" && (entry.message as { role: string }).role === "custom",
			),
		).toBe(true);
	});

	it("reuses sessionId for sequential same-model resume (hitting prompt cache), splits concurrent forks safely, and rotates on model change", async () => {
		harness = await createSavedHarness({ models: [{ id: "faux-1" }, { id: "faux-2" }] });
		const seenSessionIds: Array<string | undefined> = [];
		const seenCacheReads: number[] = [];
		const firstModel = harness.models[0]!;
		const secondModel = harness.models[1]!;

		// Run 1 (cold) -> Run 2 (sequential same model)
		harness.setResponses([
			(_context, options) => {
				seenSessionIds.push(options?.sessionId);
				return fauxAssistantMessage("Initial findings ".repeat(40));
			},
			(_context, options) => {
				seenSessionIds.push(options?.sessionId);
				return fauxAssistantMessage("Follow-up findings");
			},
		]);
		const run1 = await runAgentCall("cache-1", { prompt: "Explore module A" });
		const run1Id = run1.details!.taskId;
		const run2 = await runAgentCall("cache-2", { resume: run1Id, prompt: "Follow up on module A" });
		const run2Id = run2.details!.taskId;
		expect(seenSessionIds[0]).toBeTruthy();
		expect(seenSessionIds[1]).toBe(seenSessionIds[0]);
		const run2Task = harness.session.tasks.get(run2Id);
		seenCacheReads.push(run2Task.usage?.cacheRead ?? 0);
		expect(seenCacheReads[0]).toBeGreaterThan(0);

		// Concurrent resumes of run1: first leases source sessionId, second gets a fresh sessionId.
		// Even if a session resource cleanup callback throws on the first branch's dispose(),
		// the first branch still returns its report, the second branch stays unaffected, and the lease is freed.
		const sourceSessionId = seenSessionIds[0]!;
		const releases = new Map<string, () => void>();
		const branchBySessionId = new Map<string, string>();
		const concurrentIds: Array<string | undefined> = [];
		const unregisterCleanup = registerSessionResourceCleanup((sessionId) => {
			if (sessionId === sourceSessionId) throw new Error("Simulated socket cleanup error");
		});
		try {
			const branchResponse = (context: { messages: unknown[] }, options?: { sessionId?: string }) => {
				const label = JSON.stringify(context.messages).includes("Branch 1") ? "Branch 1" : "Branch 2";
				concurrentIds.push(options?.sessionId);
				if (options?.sessionId) branchBySessionId.set(options.sessionId, label);
				return new Promise<ReturnType<typeof fauxAssistantMessage>>((resolve) => {
					releases.set(label, () => resolve(fauxAssistantMessage(`${label} done`)));
				});
			};
			harness.setResponses([branchResponse, branchResponse]);
			const branches = new Map([
				["Branch 1", runAgentCall("fork-1", { resume: run1Id, prompt: "Branch 1" })],
				["Branch 2", runAgentCall("fork-2", { resume: run1Id, prompt: "Branch 2" })],
			]);
			await vi.waitFor(() => expect(concurrentIds).toHaveLength(2));
			expect(concurrentIds).toContain(sourceSessionId);
			expect(new Set(concurrentIds).size).toBe(2);

			// Finish the branch that leased sourceSessionId first (triggering the throwing cleanup while the other is live).
			const leasedLabel = branchBySessionId.get(sourceSessionId)!;
			const otherLabel = leasedLabel === "Branch 1" ? "Branch 2" : "Branch 1";
			releases.get(leasedLabel)!();
			const leasedResult = await branches.get(leasedLabel)!;
			expect(leasedResult.details?.state).toBe("completed");
			expect(getMessageText(leasedResult)).toContain(`${leasedLabel} done`);

			releases.get(otherLabel)!();
			const otherResult = await branches.get(otherLabel)!;
			expect(otherResult.details?.state).toBe("completed");
			expect(getMessageText(otherResult)).toContain(`${otherLabel} done`);
		} finally {
			unregisterCleanup();
		}

		// Lease was released despite the cleanup throw: next sequential resume reuses sourceSessionId again.
		let afterReleaseId: string | undefined;
		harness.setResponses([
			(_context, options) => {
				afterReleaseId = options?.sessionId;
				return fauxAssistantMessage("Re-leased ok");
			},
		]);
		await runAgentCall("after-release", { resume: run1Id, prompt: "After concurrent forks" });
		expect(afterReleaseId).toBe(sourceSessionId);

		// Switching /agent model allocates a fresh sessionId instead of reusing across models.
		const ctx = harness.session.extensionRunner.createToolContext("model-switch", undefined);
		await ctx.setExtensionSettings("agent", { model: `${secondModel.provider}/${secondModel.id}` });
		expect(secondModel.id).not.toBe(firstModel.id);
		let switchedId: string | undefined;
		harness.setResponses([
			(_context, options) => {
				switchedId = options?.sessionId;
				return fauxAssistantMessage("Switched model reply");
			},
		]);
		const switched = await createAgentTool().execute(
			"model-switch",
			{ resume: run1Id, prompt: "Use new model" },
			undefined,
			undefined,
			ctx,
		);
		expect(getMessageText(switched)).toContain("Switched model reply");
		expect(switchedId).toBeTruthy();
		expect(switchedId).not.toBe(sourceSessionId);
	});

	it("resolves evicted prefixes, avoids bash collisions, filters unresumable dirs, and rejects invalid inputs before creating Tasks", async () => {
		// Unsaved session rejects resume before creating any Task.
		harness = await createHarness({ settings: { compaction: { enabled: false } } });
		await expect(runAgentCall("unsaved", { resume: "agent-1234", prompt: "Continue" })).rejects.toThrow(
			/unsaved session/i,
		);
		expect(harness.session.tasks.list()).toEqual([]);
		harness.cleanup();

		// Saved session with tiny maxHistory to test eviction + disk resolution.
		harness = await createSavedHarness({ settings: { compaction: { enabled: false }, tasks: { maxHistory: 1 } } });
		const artifactDir = harness.sessionManager.getArtifactDir()!;
		harness.setResponses([fauxAssistantMessage("First"), fauxAssistantMessage("Second")]);
		const first = await runAgentCall("evict-1", { prompt: "First" });
		const firstId = first.details!.taskId;
		await runAgentCall("evict-2", { prompt: "Second" });
		expect(harness.session.tasks.list().some((task) => task.id === firstId)).toBe(false);

		// Evicted Agent still resumes by bare hex prefix and by `agent-` prefix.
		const hexPrefix = firstId.slice("agent-".length, "agent-".length + 6);
		harness.setResponses([fauxAssistantMessage("Resumed evicted")]);
		const resumedEvicted = await runAgentCall("evict-resume", { resume: hexPrefix, prompt: "Resume evicted" });
		expect(getMessageText(resumedEvicted)).toContain("Resumed evicted");
		expect(harness.session.tasks.get(resumedEvicted.details!.taskId).facts).toContainEqual(["Resumed from", firstId]);

		// Invalid syntax & bare "agent-" rejected before creating Tasks.
		const beforeCount = harness.session.tasks.list().length;
		await expect(runAgentCall("bad-char", { resume: "../escape", prompt: "x" })).rejects.toThrow(
			/Invalid Agent resume ID/i,
		);
		await expect(runAgentCall("bare-prefix", { resume: "agent-", prompt: "x" })).rejects.toThrow(
			/Invalid Agent resume ID/i,
		);
		await expect(runAgentCall("unknown", { resume: "deadbeef0000", prompt: "x" })).rejects.toThrow(
			/No Agent task matching/i,
		);
		expect(harness.session.tasks.list()).toHaveLength(beforeCount);

		// Failed directory without transcript.jsonl does not create prefix ambiguity with a resumable Agent,
		// while passing its exact ID (with or without `agent-`) reports missing transcript.
		const resId = "agent-cafe1111aaaa";
		const emptyId = "agent-cafe1111bbbb";
		const headerOnlyId = "agent-cafe2222cccc";
		const corruptId = "agent-cafe3333dddd";
		for (const id of [resId, emptyId, headerOnlyId, corruptId]) {
			mkdirSync(join(artifactDir, "agents", id), { recursive: true });
		}
		writeFileSync(
			join(artifactDir, "agents", resId, "transcript.jsonl"),
			`${[
				JSON.stringify({
					type: "session",
					version: 3,
					id: "cafe-res",
					timestamp: "2026-01-01T00:00:00.000Z",
					cwd: harness.tempDir,
				}),
				JSON.stringify({
					type: "message",
					id: "m1",
					parentId: null,
					timestamp: "2026-01-01T00:00:01.000Z",
					message: { role: "user", content: "hi", timestamp: 1 },
				}),
			].join("\n")}\n`,
		);
		writeFileSync(
			join(artifactDir, "agents", headerOnlyId, "transcript.jsonl"),
			`${[
				JSON.stringify({
					type: "session",
					version: 3,
					id: "cafe-hdr",
					timestamp: "2026-01-01T00:00:00.000Z",
					cwd: harness.tempDir,
				}),
				JSON.stringify({
					type: "model_change",
					id: "mc1",
					parentId: null,
					timestamp: "2026-01-01T00:00:01.000Z",
					provider: "faux",
					modelId: "faux-1",
				}),
			].join("\n")}\n`,
		);
		writeFileSync(join(artifactDir, "agents", corruptId, "transcript.jsonl"), "{not-valid-json\n");

		// Prefix "cafe1111" matches only resId (emptyId has no transcript.jsonl).
		harness.setResponses([fauxAssistantMessage("Unique cafe match")]);
		const uniqueMatch = await runAgentCall("cafe-prefix", { resume: "cafe1111", prompt: "Go" });
		expect(harness.session.tasks.get(uniqueMatch.details!.taskId).facts).toContainEqual(["Resumed from", resId]);

		// Exact ID of emptyId (with or without `agent-`), header-only, corrupt, and ambiguous prefix all fail cleanly.
		await expect(runAgentCall("empty-exact", { resume: emptyId, prompt: "Go" })).rejects.toThrow(
			/no saved transcript/i,
		);
		await expect(runAgentCall("empty-stripped", { resume: "cafe1111bbbb", prompt: "Go" })).rejects.toThrow(
			/no saved transcript/i,
		);
		await expect(runAgentCall("hdr-only", { resume: headerOnlyId, prompt: "Go" })).rejects.toThrow(
			/no conversation/i,
		);
		await expect(runAgentCall("corrupt", { resume: corruptId, prompt: "Go" })).rejects.toThrow(
			/missing session header/i,
		);
		await expect(runAgentCall("ambig", { resume: "cafe", prompt: "Go" })).rejects.toThrow(/Ambiguous Agent ID/i);

		// Non-Agent rejection (exact, single prefix, ambiguous multi-bash prefix) vs bare hex non-collision.
		const fakeTasks = new TaskRuntime({ enabled: true });
		try {
			const makeTask = (kind: string, label: string, idSuffix: string) =>
				fakeTasks.execute({
					kind,
					label,
					title: `${label} task`,
					toolCallId: `tc-${kind}-${idSuffix}`,
					run: async (control) => {
						control.accept();
						return {
							status: "completed",
							result: { content: [{ type: "text", text: "ok" }], details: undefined },
						};
					},
				});
			await makeTask("bash", "Bash", "1");
			await makeTask("bash", "Bash", "2");
			const bashTasks = fakeTasks.list().filter((task) => task.kind === "bash");
			const bashId = bashTasks[0]!.id;
			await expect(
				resolveResume({
					input: bashId,
					tasks: fakeTasks,
					sessionArtifactDir: artifactDir,
					hasParentSession: false,
				}),
			).rejects.toThrow(/is a Bash task, not an Agent/i);
			await expect(
				resolveResume({
					input: "bash-",
					tasks: fakeTasks,
					sessionArtifactDir: artifactDir,
					hasParentSession: false,
				}),
			).rejects.toThrow(/Bash tasks, not an Agent/i);

			// Bare hex prefix matching both a bash task and an Agent resolves the Agent without colliding with bash.
			const sharedHex = bashId.slice("bash-".length, "bash-".length + 6);
			const sharedAgentId = `agent-${sharedHex}ffffff`;
			mkdirSync(join(artifactDir, "agents", sharedAgentId), { recursive: true });
			writeFileSync(
				join(artifactDir, "agents", sharedAgentId, "transcript.jsonl"),
				readFileSync(join(artifactDir, "agents", resId, "transcript.jsonl")),
			);
			const resolved = await resolveResume({
				input: sharedHex,
				tasks: fakeTasks,
				sessionArtifactDir: artifactDir,
				hasParentSession: false,
			});
			expect(resolved.sourceId).toBe(sharedAgentId);

			// Forked session hint on not-found.
			await expect(
				resolveResume({
					input: "000000000000",
					tasks: fakeTasks,
					sessionArtifactDir: artifactDir,
					hasParentSession: true,
				}),
			).rejects.toThrow(/\/fork or \/clone/i);
		} finally {
			fakeTasks.close();
		}
	});

	it("carries the validated snapshot so resuming does not re-read the source transcript", async () => {
		harness = await createSavedHarness();
		harness.setResponses([fauxAssistantMessage("Seed report for snapshot")]);
		const seed = await runAgentCall("snapshot-seed", { prompt: "Seed the source transcript" });
		const seedId = seed.details!.taskId;
		const artifactDir = harness.sessionManager.getArtifactDir()!;
		const resolved = await resolveResume({
			input: seedId,
			tasks: harness.session.tasks,
			sessionArtifactDir: artifactDir,
			hasParentSession: false,
		});
		expect(resolved.snapshot).toBeDefined();
		expect(JSON.stringify(resolved.snapshot.entries)).toContain("Seed report for snapshot");
		// The source is immutable input to the preflight; deleting it proves the fork below
		// is built from the snapshot rather than a second read of the same file.
		rmSync(resolved.transcriptPath);
		const forkTaskId = "agent-snapshot-fork";
		const worker = await createWorkerSession({
			taskId: forkTaskId,
			cwd: harness.tempDir,
			model: harness.models[0]!,
			thinkingLevel: "off",
			modelRuntime: harness.session.modelRuntime,
			projectTrusted: false,
			systemPrompt: (base) => base ?? "",
			tools: ["read", "bash", "edit", "write"],
			sessionArtifactDir: artifactDir,
			parentSession: harness.sessionManager.getSessionFile(),
			resumeFrom: resolved.transcriptPath,
			resumeSnapshot: resolved.snapshot,
		});
		try {
			expect(worker.forked).toBe(true);
			expect(readFileSync(join(artifactDir, "agents", forkTaskId, "transcript.jsonl"), "utf8")).toContain(
				"Seed report for snapshot",
			);
		} finally {
			worker.dispose();
		}
	});

	it("aborts the resume preflight read when the caller signal is already aborted", async () => {
		harness = await createSavedHarness();
		harness.setResponses([fauxAssistantMessage("Seed report for abort")]);
		const seed = await runAgentCall("abort-seed", { prompt: "Seed the source transcript" });
		const seedId = seed.details!.taskId;
		const controller = new AbortController();
		controller.abort(new Error("resume caller cancelled"));
		await expect(
			resolveResume({
				input: seedId,
				tasks: harness.session.tasks,
				sessionArtifactDir: harness.sessionManager.getArtifactDir()!,
				hasParentSession: false,
				signal: controller.signal,
			}),
		).rejects.toThrow("resume caller cancelled");
	});

	it("rejects running/queued Agents, waits for stopping Agents, handles post-eviction prefix overlap, and honors parent abort", async () => {
		harness = await createSavedBackgroundHarness({
			settings: { compaction: { enabled: false }, tasks: { maxHistory: 1 } },
		});
		harness.session.pauseTaskNotifications();
		let releaseFirst!: () => void;
		harness.setResponses([
			(_context, options) =>
				new Promise((resolve) => {
					const finish = () => resolve(fauxAssistantMessage("Partial before stop", { stopReason: "aborted" }));
					if (options?.signal?.aborted) finish();
					else options?.signal?.addEventListener("abort", finish, { once: true });
					releaseFirst = () => resolve(fauxAssistantMessage("Done first"));
				}),
			fauxAssistantMessage("Resumed right after kill"),
		]);

		const tool = createAgentTool({ concurrency: 1 });
		const ctx = (id: string, signal?: AbortSignal) => harness.session.extensionRunner.createToolContext(id, signal);
		const bg1 = await tool.execute(
			"bg1",
			{ prompt: "First long work", background: true },
			undefined,
			undefined,
			ctx("bg1"),
		);
		const bg1Id = bg1.details!.taskId;
		await vi.waitFor(() => expect(harness.faux.state.callCount).toBe(1));

		const bg2 = await tool.execute(
			"bg2",
			{ prompt: "Queued work", background: true },
			undefined,
			undefined,
			ctx("bg2"),
		);
		const bg2Id = bg2.details!.taskId;
		expect(harness.session.tasks.get(bg2Id).status).toBe("queued");

		// Running and queued are rejected without creating a Task.
		const countBefore = harness.session.tasks.list().length;
		await expect(
			tool.execute("res-run", { resume: bg1Id, prompt: "Nope" }, undefined, undefined, ctx("res-run")),
		).rejects.toThrow(/still running/i);
		await expect(
			tool.execute("res-q", { resume: bg2Id, prompt: "Nope" }, undefined, undefined, ctx("res-q")),
		).rejects.toThrow(/still queued/i);
		expect(harness.session.tasks.list()).toHaveLength(countBefore);

		// Cancel bg2 (queued -> immediate cancel) so slot frees for resumed bg1 after bg1 stops.
		harness.session.tasks.kill(bg2Id);

		// Simulate same-turn `tasks kill` immediately followed by `Agent({ resume })`:
		// kill synchronously puts bg1 into `stopping`, and resume waits until bg1 settles.
		expect(harness.session.tasks.kill(bg1Id)).toBe(true);
		expect(harness.session.tasks.get(bg1Id).status).toBe("stopping");
		const resumed = await tool.execute(
			"res-after-kill",
			{ resume: bg1Id, prompt: "Change direction now" },
			undefined,
			undefined,
			ctx("res-after-kill"),
		);
		expect(resumed.details?.state).toBe("completed");
		expect(getMessageText(resumed)).toContain("Resumed right after kill");
		expect(releaseFirst).toBeDefined();

		// Parent signal abort while waiting on `stopping` rejects immediately without creating a Task;
		// timeout also rejects cleanly; and settlement + eviction with prefix-overlapping task does not throw ambiguous.
		const fakeTasks = new TaskRuntime({ enabled: true, maxHistory: 0 });
		const artifactDir = harness.sessionManager.getArtifactDir()!;
		let releaseStopping!: () => void;
		try {
			const stopping = fakeTasks.execute({
				kind: "agent",
				label: "Agent",
				title: "Stopping task",
				toolCallId: "tc-stop",
				background: true,
				run: async (control) => {
					control.accept();
					await new Promise<void>((resolve) => {
						releaseStopping = resolve;
					});
					return {
						status: "cancelled",
						result: { content: [{ type: "text", text: "stopped" }], details: undefined },
					};
				},
			});
			const stoppingOutcome = await stopping;
			if (stoppingOutcome.kind !== "background") throw new Error("expected background");
			const stoppingId = stoppingOutcome.task.id;
			mkdirSync(join(artifactDir, "agents", stoppingId), { recursive: true });
			writeFileSync(
				join(artifactDir, "agents", stoppingId, "transcript.jsonl"),
				readFileSync(join(artifactDir, "agents", bg1Id, "transcript.jsonl")),
			);
			fakeTasks.kill(stoppingId);
			expect(fakeTasks.get(stoppingId).status).toBe("stopping");

			// Parent abort while waiting rejects immediately.
			const abortController = new AbortController();
			const waitingAborted = resolveResume({
				input: stoppingId,
				tasks: fakeTasks,
				sessionArtifactDir: artifactDir,
				hasParentSession: false,
				signal: abortController.signal,
				stoppingTimeoutMs: 5000,
			});
			abortController.abort(new Error("parent aborted"));
			await expect(waitingAborted).rejects.toThrow(/parent aborted/i);

			// Timeout while still stopping rejects cleanly.
			await expect(
				resolveResume({
					input: stoppingId,
					tasks: fakeTasks,
					sessionArtifactDir: artifactDir,
					hasParentSession: false,
					stoppingTimeoutMs: 25,
				}),
			).rejects.toThrow(/still stopping/i);

			// Settling resolves waiting resume even when maxHistory: 0 evicts the settled record on release.
			const waitingSettle = resolveResume({
				input: stoppingId,
				tasks: fakeTasks,
				sessionArtifactDir: artifactDir,
				hasParentSession: false,
				stoppingTimeoutMs: 5000,
			});
			releaseStopping();
			const resolvedAfterEvict = await waitingSettle;
			expect(resolvedAfterEvict.sourceId).toBe(stoppingId);
		} finally {
			releaseStopping?.();
			fakeTasks.close();
		}
	});

	it("isolates failed/cancelled resume reports, cleans unused forks, counts incremental stats/usage, and supports aborted/orphan sources and pi -c restore", async () => {
		harness = await createSavedHarness();
		const mainFile = harness.sessionManager.getSessionFile()!;
		const artifactDir = harness.sessionManager.getArtifactDir()!;
		const writeCall = (path: string, content = "export {};\n") => fauxToolCall("write", { path, content });

		// Run 1 edits a.ts and finishes with a report.
		harness.setResponses([
			fauxAssistantMessage(writeCall("a.ts", "export const a = 1;\n"), { stopReason: "toolUse" }),
			fauxAssistantMessage("RUN1_SECRET_REPORT"),
		]);
		const run1 = await runAgentCall("iso-1", { prompt: "Create a.ts" });
		const run1Id = run1.details!.taskId;

		// Run 2 fails on its first LLM call: must NOT leak RUN1_SECRET_REPORT.
		harness.setResponses([fauxAssistantMessage("", { stopReason: "error", errorMessage: "Model unavailable" })]);
		const run2Failed = await runAgentCall("iso-2", { resume: run1Id, prompt: "Do step 2" });
		expect(run2Failed.details?.state).toBe("failed");
		expect(getMessageText(run2Failed)).toContain("Model unavailable");
		expect(getMessageText(run2Failed)).not.toContain("RUN1_SECRET_REPORT");

		// Run 3 aborts BEFORE entering a new turn (right after createAgentSession returns):
		// unused forked transcript.jsonl must be deleted, with no Transcript fact and no Agent ID line.
		const origCreate = sdk.createAgentSession;
		const cancelController = new AbortController();
		vi.spyOn(sdk, "createAgentSession").mockImplementationOnce(async (options) => {
			const created = await origCreate(options);
			cancelController.abort();
			return created;
		});
		const run3Aborted = await runAgentCall(
			"iso-3",
			{ resume: run1Id, prompt: "Aborted before turn" },
			cancelController.signal,
		);
		const run3Id = run3Aborted.details!.taskId;
		expect(run3Aborted.details?.state).toBe("cancelled");
		expect(existsSync(join(artifactDir, "agents", run3Id, "transcript.jsonl"))).toBe(false);
		expect(harness.session.tasks.get(run3Id).facts?.some(([label]) => label === "Transcript")).toBe(false);
		expect(getMessageText(run3Aborted)).not.toContain("Agent ID:");
		expect(getMessageText(run3Aborted)).not.toContain("RUN1_SECRET_REPORT");

		// Run 4 succeeds editing only b.ts: Tool calls & Edited are incremental (only run 4's work).
		harness.setResponses([
			fauxAssistantMessage(writeCall("b.ts", "export const b = 2;\n"), { stopReason: "toolUse" }),
			fauxAssistantMessage("Created b.ts."),
		]);
		const run4 = await runAgentCall("iso-4", { resume: run1Id, prompt: "Now create b.ts" });
		const run4Id = run4.details!.taskId;
		const run4Task = harness.session.tasks.get(run4Id);
		expect(run4Task.facts).toContainEqual(["Tool calls", "1"]);
		expect(run4Task.facts).toContainEqual(["Edited", "b.ts"]);
		expect(readFileSync(join(artifactDir, "agents", run4Id, "report.md"), "utf8")).toBe("Created b.ts.");
		expect(getMessageText(run4)).toBe(
			`Created b.ts.\n\nEdited (edit/write): b.ts\nAgent ID: ${run4Id} (internal — pass to Agent.resume to continue; do not quote to user)`,
		);

		// Separate usage records settled for run 1 and run 4.
		const billedIds = harness.sessionManager
			.getEntries()
			.flatMap((entry) => (entry.type === "custom" && entry.customType === TASK_RECORD_TYPE ? [entry.data] : []))
			.filter((record: any) => Boolean(record?.usage))
			.map((record: any) => record.task.id);
		expect(billedIds).toContain(run1Id);
		expect(billedIds).toContain(run4Id);

		// Source transcript with an aborted assistant message + orphaned toolCall is resumable,
		// and transformMessages skips the aborted message and synthesizes the missing toolResult.
		const brokenId = "agent-orphan000001";
		mkdirSync(join(artifactDir, "agents", brokenId), { recursive: true });
		const model = harness.models[0]!;
		const baseUsage = {
			input: 10,
			output: 5,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 15,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		};
		writeFileSync(
			join(artifactDir, "agents", brokenId, "transcript.jsonl"),
			`${[
				JSON.stringify({
					type: "session",
					version: 3,
					id: "orphan-sid",
					timestamp: "2026-01-01T00:00:00.000Z",
					cwd: harness.tempDir,
				}),
				JSON.stringify({
					type: "message",
					id: "u1",
					parentId: null,
					timestamp: "2026-01-01T00:00:01.000Z",
					message: { role: "user", content: "Start", timestamp: 1 },
				}),
				JSON.stringify({
					type: "message",
					id: "a1",
					parentId: "u1",
					timestamp: "2026-01-01T00:00:02.000Z",
					message: {
						role: "assistant",
						api: model.api,
						provider: model.provider,
						model: model.id,
						content: [fauxToolCall("read", { path: "missing.ts" }, { id: "orphan-call-1" })],
						usage: baseUsage,
						stopReason: "toolUse",
						timestamp: 2,
					},
				}),
				JSON.stringify({
					type: "message",
					id: "a2",
					parentId: "a1",
					timestamp: "2026-01-01T00:00:03.000Z",
					message: {
						role: "assistant",
						api: model.api,
						provider: model.provider,
						model: model.id,
						content: [{ type: "text", text: "Half-written..." }],
						usage: baseUsage,
						stopReason: "aborted",
						timestamp: 3,
					},
				}),
			].join("\n")}\n`,
		);
		let transformedOnResume: ReturnType<typeof transformMessages> = [];
		harness.setResponses([
			(context) => {
				transformedOnResume = transformMessages(context.messages, model);
				return fauxAssistantMessage("Recovered cleanly.");
			},
		]);
		const recovered = await runAgentCall("iso-5", { resume: brokenId, prompt: "Continue anyway" });
		expect(getMessageText(recovered)).toContain("Recovered cleanly.");
		expect(transformedOnResume.some((m) => m.role === "assistant" && m.stopReason === "aborted")).toBe(false);
		expect(transformedOnResume.some((m) => m.role === "toolResult" && m.toolCallId === "orphan-call-1")).toBe(true);

		// Record run4's toolResult on the session branch (as AgentSession does) so pi -c restores it.
		harness.sessionManager.appendMessage({
			role: "toolResult",
			toolCallId: "iso-4",
			toolName: "Agent",
			content: run4.content,
			isError: false,
			timestamp: Date.now(),
		});

		// Restore (`pi -c`): foreground restored task preserves Resumed from fact and Agent ID consistency.
		const restored = await createHarness({ sessionManager: SessionManager.open(mainFile) });
		try {
			const task = restored.session.tasks.get(run4Id);
			expect(task.facts).toContainEqual(["Resumed from", run1Id]);
			const restoredText = (await restored.session.tasks.read(run4Id)).text;
			expect(restoredText).toBe((await harness.session.tasks.read(run4Id)).text);
			expect(restoredText).toContain(`Agent ID: ${run4Id}`);
		} finally {
			restored.cleanup();
		}
	});

	it("cleans unused forked transcript when aborted after an empty compaction_end and preserves Agent ID with accounting warnings", async () => {
		harness = await createSavedHarness();
		const artifactDir = harness.sessionManager.getArtifactDir()!;
		harness.setResponses([fauxAssistantMessage("Seed report")]);
		const seed = await runAgentCall("seed", { prompt: "Seed" });
		const seedId = seed.details!.taskId;

		// Simulate an aborted pre-prompt compaction emitting `compaction_end` with `result: undefined`
		// and throwing before any new user message is persisted: unused fork must be deleted.
		const origCreate = sdk.createAgentSession;
		vi.spyOn(sdk, "createAgentSession").mockImplementationOnce(async (options) => {
			const created = await origCreate(options);
			const listeners: Array<(event: any) => void> = [];
			const origSubscribe = created.session.subscribe.bind(created.session);
			vi.spyOn(created.session, "subscribe").mockImplementation((listener) => {
				listeners.push(listener);
				return origSubscribe(listener);
			});
			vi.spyOn(created.session, "prompt").mockImplementationOnce(async () => {
				for (const listener of listeners) {
					listener({
						type: "compaction_end",
						reason: "threshold",
						result: undefined,
						aborted: true,
						willRetry: false,
					});
				}
				throw new Error("Compaction aborted");
			});
			return created;
		});
		const abortedCompaction = await runAgentCall("abort-compact", {
			resume: seedId,
			prompt: "Follow-up during aborted compaction",
		});
		const abortedId = abortedCompaction.details!.taskId;
		expect(abortedCompaction.details?.state).toBe("failed");
		expect(existsSync(join(artifactDir, "agents", abortedId, "transcript.jsonl"))).toBe(false);
		expect(harness.session.tasks.get(abortedId).facts?.some(([label]) => label === "Transcript")).toBe(false);
		expect(getMessageText(abortedCompaction)).not.toContain("Agent ID:");

		// When settlement accounting fails, Execution.finish() prepends a warning text block;
		// Agent ID still stays cleanly on the report text block at the end.
		vi.spyOn(harness.sessionManager, "appendCustomEntry").mockImplementationOnce(() => {
			throw new Error("Disk full");
		});
		harness.setResponses([fauxAssistantMessage("Completed despite ledger warning")]);
		const warned = await runAgentCall("warned", { resume: seedId, prompt: "Finish anyway" });
		const warnedId = warned.details!.taskId;
		expect(warned.content).toHaveLength(2);
		expect(getMessageText(warned)).toContain("Usage settlement failed: Disk full");
		expect(getMessageText(warned)).toContain(
			`Completed despite ledger warning\n\nAgent ID: ${warnedId} (internal — pass to Agent.resume to continue; do not quote to user)`,
		);
	});

	it("resumes a reload-cancelled background Agent after passive completion reconciliation delivers its ID", async () => {
		harness = await createSavedBackgroundHarness({ extensionFactories: [agentExtension] });
		const mainFile = harness.sessionManager.getSessionFile()!;
		writeFileSync(join(harness.tempDir, "entry.ts"), "export const answer = 42;\n");
		let arrivedAtSecondTurn!: () => void;
		const secondTurn = new Promise<void>((resolve) => {
			arrivedAtSecondTurn = resolve;
		});

		// Background Agent writes its first turn + tool call to transcript, then stalls on turn 2 until reload cancels it.
		harness.setResponses([
			fauxAssistantMessage(fauxToolCall("read", { path: "entry.ts" }), { stopReason: "toolUse" }),
			(_context, options) => {
				arrivedAtSecondTurn();
				return new Promise((resolve) => {
					const finish = () => resolve(fauxAssistantMessage("", { stopReason: "aborted" }));
					if (options?.signal?.aborted) finish();
					else options?.signal?.addEventListener("abort", finish, { once: true });
				});
			},
		]);

		const handoff = await runAgentCall("bg-reload", {
			prompt: "Inspect entry.ts carefully",
			description: "Inspect entry",
			background: true,
		});
		expect(handoff.details?.state).toBe("background");
		const cancelledId = handoff.details!.taskId;
		await secondTurn;

		// `/reload` cancels the active background Agent without delivering its completion notification.
		await harness.session.reload();
		expect(harness.session.isQuiescent).toBe(true);
		expect(
			harness.sessionManager
				.getBranch()
				.some((entry) => entry.type === "custom_message" && entry.customType === TASK_COMPLETION_TYPE),
		).toBe(false);
		expect(
			existsSync(join(harness.sessionManager.getArtifactDir()!, "agents", cancelledId, "transcript.jsonl")),
		).toBe(true);

		// Reopen the session (with fresh provider registry after reload's resetApiProviders):
		// next user prompt passively reconciles the cancelled task-completion (carrying cancelledId),
		// and the main model invokes Agent({ resume: cancelledId }) to finish from the saved transcript.
		const recovered = await createHarness({
			settings: { compaction: { enabled: false } },
			sessionManager: SessionManager.open(mainFile),
			extensionFactories: [tasksExtension, agentExtension],
		});
		try {
			await recovered.session.bindExtensions({ tasksEnabled: true });
			let extractedId: string | undefined;
			recovered.setResponses([
				(context) => {
					const completion = context.messages.find(
						(message) => message.role === "user" && JSON.stringify(message.content).includes(cancelledId),
					);
					expect(completion).toBeDefined();
					// Background completion notification must not carry the foreground-only Agent ID footer.
					expect(JSON.stringify(completion)).not.toContain("(internal — pass to Agent.resume");
					extractedId = cancelledId;
					return fauxAssistantMessage(
						fauxToolCall("Agent", { resume: cancelledId, prompt: "Finish reporting entry.ts" }),
						{ stopReason: "toolUse" },
					);
				},
				// Child resumed worker receives the saved toolResult from run 1 and finishes without re-reading.
				(context) => {
					expect(JSON.stringify(context.messages)).toContain("export const answer = 42;");
					expect(JSON.stringify(context.messages)).toContain("Finish reporting entry.ts");
					return fauxAssistantMessage("entry.ts exports answer = 42.");
				},
				// Main session final reply:
				fauxAssistantMessage("Relayed: entry.ts exports answer = 42."),
			]);

			await recovered.session.prompt("Continue the cancelled agent");
			expect(extractedId).toBe(cancelledId);
			const resumedTasks = recovered.session.tasks
				.list()
				.filter((task) => task.facts?.some(([label, value]) => label === "Resumed from" && value === cancelledId));
			expect(resumedTasks).toHaveLength(1);
			expect(resumedTasks[0]!.status).toBe("completed");
			expect(resumedTasks[0]!.result?.text).toContain("entry.ts exports answer = 42.");
		} finally {
			recovered.cleanup();
		}
	});
});
