import { fauxAssistantMessage, type Usage } from "@earendil-works/pi-ai/compat";
import { Type } from "typebox";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentSession } from "../../src/core/agent-session.ts";
import tasksExtension from "../../src/extensions/tasks/index.ts";
import { sessionDelivery } from "../tasks-delivery-harness.ts";
import { createHarness, type Harness } from "./harness.ts";

const usage: Usage = {
	input: 10,
	output: 20,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 30,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.3 },
};

async function startTask(session: AgentSession, title: string, kind = "custom") {
	let finish!: () => void;
	const finished = new Promise<void>((resolve) => {
		finish = resolve;
	});
	const outcome = await session.tasks.execute({
		kind,
		title,
		toolCallId: title,
		background: true,
		run: async (control) => {
			control.accept();
			await finished;
			return { result: { content: [{ type: "text", text: `${title} report` }], details: undefined, usage } };
		},
	});
	if (outcome.kind !== "background") throw new Error("Expected a background handoff");
	return { id: outcome.task.id, finish };
}

describe("background completion delivery across a cleared queue", () => {
	let harness: Harness | undefined;
	afterEach(() => harness?.cleanup());

	it("delivers concurrent completions once after queue clearing and metadata rewrites, retaining next-turn context", async () => {
		let releaseTool!: () => void;
		let toolStarted = false;
		const toolGate = new Promise<void>((resolve) => {
			releaseTool = resolve;
		});
		harness = await createHarness({
			settings: { compaction: { enabled: false } },
			extensionFactories: [
				// Background work needs the tasks management tool.
				tasksExtension,
				(pi) => {
					pi.registerTool({
						name: "hold",
						label: "hold",
						description: "Hold the current tool batch while background workers finish",
						parameters: Type.Object({}),
						execute: async () => {
							toolStarted = true;
							await toolGate;
							return { content: [{ type: "text", text: "main tool finished" }], details: undefined };
						},
					});
					pi.on("message_end", (event) => {
						if (event.message.role === "custom" && event.message.customType === "task-completion") {
							return { message: { ...event.message, customType: "rewritten-notice", details: undefined } };
						}
					});
				},
			],
		});
		harness.setResponses([
			{
				...fauxAssistantMessage(""),
				stopReason: "toolUse",
				content: [{ type: "toolCall", id: "hold-call", name: "hold", arguments: {} }],
			},
			fauxAssistantMessage("main work and both reports received"),
			fauxAssistantMessage("retained context received"),
		]);
		const { session, sessionManager } = harness;
		const warning = vi.fn();
		await session.bindExtensions({ tasksEnabled: true, onError: warning });
		const prompting = session.prompt("Run the main task while two workers finish");
		await vi.waitFor(() => expect(toolStarted).toBe(true));
		const first = await startTask(session, "first");
		const second = await startTask(session, "second");
		const notices = () =>
			sessionManager
				.getEntries()
				.filter((entry) => entry.type === "custom_message" && entry.customType === "rewritten-notice");
		try {
			first.finish();
			second.finish();
			for (const { id } of [first, second])
				await vi.waitFor(() => expect(session.tasks.get(id).status).toBe("completed"));
			expect(notices()).toEqual([]);
			// Clearing queued user input must not drop or delay completions.
			session.clearQueue();
			await session.sendCustomMessage(
				{ customType: "aside", content: "retained context", display: false },
				{ deliverAs: "nextTurn" },
			);
			releaseTool();
			await prompting;
			const custom = () => sessionManager.getEntries().filter((entry) => entry.type === "custom_message");
			expect(custom().map((entry) => entry.customType)).toEqual(["rewritten-notice", "rewritten-notice"]);
			expect(String(custom()[0].content)).toContain(first.id);
			expect(String(custom()[1].content)).toContain(second.id);
			expect(sessionDelivery(session).pending()).toEqual([]);
			expect(warning).not.toHaveBeenCalledWith(expect.objectContaining({ event: "task_delivery" }));
			await session.prompt("next");
			expect(custom().map((entry) => entry.customType)).toEqual(["rewritten-notice", "rewritten-notice", "aside"]);
		} finally {
			first.finish();
			second.finish();
			releaseTool();
			await prompting;
		}
	});
});

describe("background completion batching inside an active run", () => {
	let harness: Harness | undefined;
	const finishers: Array<() => void> = [];
	afterEach(() => {
		for (const finish of finishers.splice(0)) finish();
		harness?.cleanup();
	});

	/** A session whose `hold` tool blocks each call until `release()`. */
	async function holdingHarness() {
		const waiting: Array<() => void> = [];
		harness = await createHarness({
			settings: { compaction: { enabled: false } },
			extensionFactories: [
				tasksExtension,
				(pi) => {
					pi.registerTool({
						name: "hold",
						label: "hold",
						description: "Hold the current tool batch",
						parameters: Type.Object({}),
						execute: async () => {
							await new Promise<void>((resolve) => {
								waiting.push(resolve);
								finishers.push(resolve);
							});
							return { content: [{ type: "text", text: "held" }], details: undefined };
						},
					});
				},
			],
		});
		await harness.session.bindExtensions({ tasksEnabled: true });
		return {
			session: harness.session,
			setResponses: harness.setResponses,
			held: () => vi.waitFor(() => expect(waiting).toHaveLength(1)),
			release: () => waiting.shift()?.(),
		};
	}

	const holdCall = (id: string) => ({
		...fauxAssistantMessage(""),
		stopReason: "toolUse" as const,
		content: [{ type: "toolCall" as const, id, name: "hold", arguments: {} }],
	});

	async function settledTask(session: AgentSession, title: string, kind?: string) {
		const task = await startTask(session, title, kind);
		task.finish();
		await vi.waitFor(() => expect(session.tasks.get(task.id).status).toBe("completed"));
		return task.id;
	}

	/** The transcript as roles, with each completion as its task title and user messages as their text. */
	const transcript = (session: AgentSession) =>
		session.messages.flatMap((message) => {
			if (message.role === "system") return [];
			if (message.role === "custom") {
				return [(message.details as { task: { title: string } }).task.title];
			}
			if (message.role !== "user") return [message.role];
			return [
				typeof message.content === "string"
					? message.content
					: message.content.map((part) => (part.type === "text" ? part.text : "")).join(""),
			];
		});

	it("injects every ready agent and bash completion before the next request while user steering stays one at a time", async () => {
		const { session, setResponses, held, release } = await holdingHarness();
		expect(session.steeringMode).toBe("one-at-a-time");
		setResponses([holdCall("hold-1"), fauxAssistantMessage("noticed"), fauxAssistantMessage("second steer")]);
		const prompting = session.prompt("start");
		await held();
		await session.steer("steer 1");
		await session.steer("steer 2");
		await settledTask(session, "agent task", "agent");
		await settledTask(session, "bash task", "bash");
		await settledTask(session, "another bash", "bash");
		release();
		await prompting;
		expect(transcript(session)).toEqual([
			"start",
			"assistant",
			"toolResult",
			"agent task",
			"bash task",
			"another bash",
			"steer 1",
			"assistant",
			"steer 2",
			"assistant",
		]);
		expect(sessionDelivery(session).pending()).toEqual([]);
	});

	it("continues the run for completions that settle during its final response, splitting at the batch limit", async () => {
		const { session, setResponses } = await holdingHarness();
		let runs = 0;
		session.subscribe((event) => {
			if (event.type === "agent_start") runs++;
		});
		const titles = Array.from({ length: 9 }, (_, index) => `task ${index}`);
		setResponses([
			async () => {
				for (const title of titles) await settledTask(session, title);
				return fauxAssistantMessage("done");
			},
			fauxAssistantMessage("first batch"),
			fauxAssistantMessage("second batch"),
		]);
		await session.prompt("start");
		expect(transcript(session)).toEqual([
			"start",
			"assistant",
			...titles.slice(0, 8),
			"assistant",
			titles[8],
			"assistant",
		]);
		expect(runs).toBe(1);
	});

	it("injects completions into a run that another completion started", async () => {
		const { session, setResponses, held, release } = await holdingHarness();
		setResponses([holdCall("hold-1"), fauxAssistantMessage("noticed")]);
		await settledTask(session, "waking");
		await held();
		await settledTask(session, "during 1");
		await settledTask(session, "during 2");
		release();
		await session.waitForQuiescence();
		expect(transcript(session)).toEqual(["waking", "assistant", "toolResult", "during 1", "during 2", "assistant"]);
	});

	it("keeps completions that were ready at an abort for the next prompt instead of waking the model", async () => {
		const { session, setResponses, held, release } = await holdingHarness();
		setResponses([holdCall("hold-1"), fauxAssistantMessage("answer"), fauxAssistantMessage("noticed")]);
		const prompting = session.prompt("start");
		await held();
		await settledTask(session, "first");
		await settledTask(session, "second");
		session.clearQueue();
		const aborting = session.abort();
		release();
		await aborting;
		await prompting;
		await session.waitForQuiescence();
		expect(transcript(session)).not.toContain("first");
		await session.prompt("next");
		await session.waitForQuiescence();
		const messages = transcript(session);
		expect(messages.slice(messages.indexOf("next"))).toEqual(["next", "assistant", "first", "second", "assistant"]);
	});
});
