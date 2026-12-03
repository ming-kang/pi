import { stripVTControlCharacters } from "node:util";
import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import { Text, visibleWidth } from "@earendil-works/pi-tui";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolRenderContext } from "../src/core/extensions/types.ts";
import { activityTarget } from "../src/extensions/agent/activity.ts";
import { agentRenderers } from "../src/extensions/agent/render.ts";
import type { AgentActivity, AgentToolDetails } from "../src/extensions/agent/types.ts";
import { keyHint, keyText } from "../src/modes/interactive/components/keybinding-hints.ts";
import { initTheme, theme } from "../src/modes/interactive/theme/theme.ts";

type RenderContext = ToolRenderContext<Record<string, unknown>, unknown, AgentToolDetails>;

function context(result?: AgentToolResult<AgentToolDetails>, overrides: Partial<RenderContext> = {}): RenderContext {
	return {
		args: { description: "Inspect boundaries", prompt: "PRIVATE PROMPT" },
		result,
		toolCallId: "call",
		invalidate: () => {},
		onDispose: () => {},
		lastComponent: undefined,
		state: {},
		cwd: "/",
		executionStarted: false,
		argsComplete: true,
		isPartial: false,
		expanded: false,
		showImages: false,
		isError: result?.isError ?? false,
		durationMs: overrides.isPartial ? undefined : 6520,
		outputPad: 1,
		keyText,
		keyHint,
		...overrides,
	};
}

function render(
	result: AgentToolResult<AgentToolDetails>,
	overrides: Partial<RenderContext> = {},
	width = 100,
): string {
	const ctx = context(result, overrides);
	const call = agentRenderers.renderCall(ctx.args, theme, ctx);
	const body = agentRenderers.renderResult(result, ctx, theme, ctx);
	return stripVTControlCharacters([...call.render(width), ...body.render(width)].join("\n")).trim();
}

const activities: AgentActivity[] = Array.from({ length: 7 }, (_, index) => ({
	id: `call/${index}`,
	name: "read",
	args: `{"path":"src/${index}.ts"}`,
	target: `src/${index}.ts`,
	status: index === 6 ? "running" : "ok",
	durationMs: index === 6 ? undefined : index + 1,
}));

function result(
	state: AgentToolDetails["state"],
	text = "progress",
	error?: string,
	list = activities,
): AgentToolResult<AgentToolDetails> {
	const taskId = "agent-test";
	return {
		content: [{ type: "text", text }],
		details:
			state === "running"
				? { version: 2, state, taskId, activities: list }
				: state === "background"
					? { version: 2, state, taskId, byUser: false }
					: { version: 2, state, taskId, error },
		isError: state === "failed" || state === "cancelled",
	};
}

const longBriefing =
	"Inspect offline fixture. Trace how Tasks persistence and completion delivery cooperate across session reload, cancellation, foreground handoff, branch restoration, and retained reports. Return relevant paths and verification.";

const call = (ctx: RenderContext) => agentRenderers.renderCall(ctx.args, theme, ctx);

describe("Agent transcript renderer", () => {
	beforeAll(() => initTheme("dark"));

	it("keeps running collapsed to the latest activity and expands only the last five", () => {
		const running = result("running");
		expect(render(running, { isPartial: true })).toBe("Agent Inspect boundaries · read src/6.ts");
		const expanded = render(running, { isPartial: true, expanded: true });
		expect(expanded).toContain("Agent Inspect boundaries");
		expect(expanded).toContain("src/2.ts");
		expect(expanded).toContain("src/6.ts");
		expect(expanded).not.toContain("src/1.ts");
		expect(expanded.split("\n")).toHaveLength(6);
	});

	it("uses concise shell commands and preserves the PowerShell tool name", () => {
		const running = result("running", "progress", undefined, [
			{
				id: "bash",
				name: "bash",
				args: '{"command":"npm run check\\nnpm test"}',
				target: activityTarget("bash", { command: "npm run check\nnpm test" }),
				status: "ok",
				durationMs: 100,
			},
			{
				id: "powershell",
				name: "powershell",
				args: '{"command":"Get-ChildItem src"}',
				target: activityTarget("powershell", { command: "Get-ChildItem src" }),
				status: "running",
			},
		]);
		expect(render(running, { isPartial: true })).toBe("Agent Inspect boundaries · powershell Get-ChildItem src");
		const expanded = render(running, { isPartial: true, expanded: true });
		expect(expanded).toMatch(/bash {5}npm run check +· 100ms/u);
		expect(expanded).toContain("powershell Get-ChildItem src");
	});

	it("aligns expanded activity columns, colors each part in the task status vocabulary and shows error lines", () => {
		vi.useFakeTimers();
		// Spinner frame 3 of the running marker.
		vi.setSystemTime(360);
		const running = result("running", "progress", undefined, [
			{ id: "a", name: "read", args: "{}", target: "src/a.ts", status: "ok", durationMs: 4 },
			{
				id: "b",
				name: "bash",
				args: "{}",
				target: "npm test",
				status: "error",
				durationMs: 1500,
				error: "first line\nsecond line",
			},
			{ id: "c", name: "powershell", args: "{}", target: "Get-Date", status: "running" },
			{ id: "d", name: "write", args: "", status: "cancelled", durationMs: 65_000 },
		]);
		const ctx = context(running, { isPartial: true, expanded: true });
		const rows = agentRenderers.renderResult(running, ctx, theme, ctx).render(100);
		vi.useRealTimers();
		// Durations sit right-aligned in one column at the end of the longest row, not the pane edge.
		expect(rows.map((row) => stripVTControlCharacters(row).trimEnd())).toEqual([
			"✓ read     src/a.ts   ·   4ms",
			"× bash     npm test   ·  1.5s",
			"           first line",
			"✶ powershell Get-Date",
			"○ write               · 1m 5s",
		]);
		expect(rows[0]).toContain(theme.fg("success", "✓"));
		expect(rows[0]).toContain(theme.fg("toolTitle", "read"));
		expect(rows[0]).toContain(theme.fg("muted", "src/a.ts"));
		expect(rows[0]).toContain(theme.fg("dim", "4ms"));
		expect(rows[1]).toContain(theme.fg("error", "×"));
		expect(rows[2]).toContain(theme.fg("error", "first line"));
		expect(rows[3]).toContain(theme.fg("accent", "✶"));
		expect(rows[4]).toContain(theme.fg("warning", "○"));
	});

	it("keeps background handoff to one status line", () => {
		expect(render(result("background", "long handoff guidance"))).toBe(
			"Agent Inspect boundaries · Background · /tasks",
		);
	});

	it("keeps cancellation and failure diagnostics to the same single-line treatment", () => {
		expect(render(result("cancelled", "Agent cancelled.", "Agent cancelled."))).toBe(
			"Agent Inspect boundaries · Cancelled · 6.5s · /tasks",
		);
		expect(render(result("failed", "Error: Model unavailable", "Model unavailable"), { expanded: true })).toBe(
			"Agent Inspect boundaries · Model unavailable · 6.5s · /tasks",
		);
	});

	it("renders exactly the same single status line for settled collapsed and expanded views", () => {
		const completed = result("completed", "## Report\n\nfirst\n\nsecond\n\nthird\n\nfourth");
		const collapsed = render(completed);
		expect(collapsed).toBe("Agent Inspect boundaries · 6.5s · /tasks");
		expect(render(completed, { expanded: true })).toBe(collapsed);
	});

	it("preserves duration and Tasks access for long default briefing labels", () => {
		const completed = result("completed", "Report.");
		const ctx = context(completed, { args: { prompt: longBriefing }, expanded: true });
		for (const width of [100, 60]) {
			const lines = call(ctx).render(width);
			expect(lines).toHaveLength(1);
			expect(visibleWidth(lines[0]!)).toBeLessThanOrEqual(width);
			expect(stripVTControlCharacters(lines[0]!)).toContain("/tasks");
			expect(stripVTControlCharacters(lines[0]!)).toContain("6.5s");
			expect(agentRenderers.renderResult(completed, ctx, theme, ctx).render(width)).toEqual([]);
		}
	});

	it("keeps long failure diagnostics width-safe and preserves Tasks access where it fits", () => {
		const error =
			"Resource temporarily unavailable: failed to connect to socket /tmp/worker.sock after 5 attempts over 30000ms";
		const ctx = context(result("failed", `Error: ${error}`, error), { args: { prompt: longBriefing } });
		for (const width of [0, 1, 5, 10, 20, 40, 60, 100]) {
			const lines = call(ctx).render(width);
			for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			const text = stripVTControlCharacters(lines.join("\n"));
			if (width >= 40) {
				expect(text).toContain("Resource");
				expect(text).toContain("/tasks");
				expect(text).toContain("6.5s");
			}
		}
	});

	it("reuses lastComponent and respects CJK and emoji widths", () => {
		const ctx = context(result("completed"), {
			args: { prompt: "🔍 审查边界条件与后台任务生命周期，确保宽度计算正确" },
		});
		const first = call(ctx);
		ctx.lastComponent = first;
		expect(call(ctx)).toBe(first);
		for (const width of [60, 45, 30]) {
			const lines = first.render(width);
			expect(lines).toHaveLength(1);
			expect(visibleWidth(lines[0]!)).toBeLessThanOrEqual(width);
		}
	});

	it("handles non-object call args and non-Container lastComponent safely", () => {
		const ctx = context(result("running"), {
			args: null as unknown as Record<string, unknown>,
			isPartial: true,
			expanded: true,
			lastComponent: new Text("stale", 0, 0),
		});
		expect(stripVTControlCharacters(agentRenderers.renderCall(ctx.args, theme, ctx).render(80).join("\n"))).toContain(
			"Delegated task",
		);
		const body = agentRenderers.renderResult(ctx.result!, ctx, theme, ctx);
		const rendered = stripVTControlCharacters(body.render(80).join("\n"));
		expect(rendered).toContain("src/2.ts");
		expect(rendered).toContain("src/6.ts");
	});

	it("marks resumed calls in the heading row, updates lastComponent as args stream, and degrades safely on narrow widths", () => {
		const completed = result("completed", "Report.");
		const streamingCtx = context(result("running"), {
			args: { description: "Fix store.ts", prompt: "Also fix store.ts" },
			isPartial: true,
		});
		const component = call(streamingCtx);
		expect(stripVTControlCharacters(component.render(100).join("\n"))).not.toContain("resumed");

		// Streaming args add `resume` on the reused component.
		streamingCtx.lastComponent = component;
		streamingCtx.args = {
			resume: "agent-3f2a9c01b7de",
			description: "Fix store.ts",
			prompt: "Also fix store.ts",
		};
		expect(call(streamingCtx)).toBe(component);
		expect(stripVTControlCharacters(component.render(100).join("\n"))).toBe(
			"Agent resumed · Fix store.ts · read src/6.ts",
		);

		const settledCtx = context(completed, {
			args: { resume: "agent-3f2a9c01b7de", description: "Fix store.ts", prompt: "Also fix store.ts" },
			lastComponent: component,
		});
		expect(call(settledCtx)).toBe(component);
		expect(stripVTControlCharacters(component.render(100).join("\n"))).toBe(
			"Agent resumed · Fix store.ts · 6.5s · /tasks",
		);

		// Width safety across narrow terminals; 20-col prioritizes duration and /tasks by dropping resumed.
		for (const width of [0, 1, 5, 10, 20, 40, 60, 100]) {
			const lines = component.render(width);
			for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			const text = stripVTControlCharacters(lines.join("\n"));
			if (width === 20) {
				expect(text).toContain("6.5s");
				expect(text).toContain("/tasks");
				expect(text).not.toContain("resumed");
			}
			if (width >= 40) {
				expect(text).toContain("resumed");
				expect(text).toContain("6.5s");
				expect(text).toContain("/tasks");
			}
		}

		// Clearing resume on reuse removes the badge.
		settledCtx.args = { description: "Fresh task", prompt: "Do fresh work" };
		expect(stripVTControlCharacters(call(settledCtx).render(100).join("\n"))).toBe(
			"Agent Fresh task · 6.5s · /tasks",
		);
	});

	describe("clock lifecycle", () => {
		beforeEach(() => vi.useFakeTimers());
		afterEach(() => {
			vi.clearAllTimers();
			vi.useRealTimers();
		});

		it("stops periodic row invalidation after a foreground Agent hands off", () => {
			const invalidate = vi.fn();
			const ctx = context(result("running"), { executionStarted: true, isPartial: true, invalidate });
			call(ctx).render(100);
			vi.advanceTimersByTime(1000);
			expect(invalidate).toHaveBeenCalled();
			const settled: RenderContext = { ...ctx, result: result("background"), isPartial: false, durationMs: 1000 };
			expect(stripVTControlCharacters(call(settled).render(100).join("\n"))).toBe(
				"Agent Inspect boundaries · Background · /tasks",
			);
			invalidate.mockClear();
			vi.advanceTimersByTime(3000);
			expect(invalidate).not.toHaveBeenCalled();
		});

		it("does not arm a clock before execution or for an immediate background handoff", () => {
			const invalidate = vi.fn();
			call(context(undefined, { isPartial: true, invalidate })).render(100);
			call(context(result("background"), { executionStarted: true, invalidate })).render(100);
			vi.advanceTimersByTime(3000);
			expect(invalidate).not.toHaveBeenCalled();
			expect(vi.getTimerCount()).toBe(0);
		});

		it("stops live timing when the row is disposed and cannot rearm afterwards", () => {
			const invalidate = vi.fn();
			const cleanups: Array<() => void> = [];
			let disposed = false;
			const onDispose = (cleanup: () => void) => (disposed ? cleanup() : cleanups.push(cleanup));
			const ctx = context(result("running"), { executionStarted: true, isPartial: true, invalidate, onDispose });
			call(ctx).render(100);
			vi.advanceTimersByTime(1000);
			expect(invalidate).toHaveBeenCalled();
			disposed = true;
			for (const cleanup of cleanups) cleanup();
			expect(vi.getTimerCount()).toBe(0);
			invalidate.mockClear();
			call(ctx).render(100);
			vi.advanceTimersByTime(3000);
			expect(invalidate).not.toHaveBeenCalled();
			expect(vi.getTimerCount()).toBe(0);
		});
	});
});
