import { randomUUID } from "node:crypto";
import type { OAuthCredential } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthStorage } from "../src/core/auth-storage.ts";
import { ModelRuntime } from "../src/core/model-runtime.ts";
import { createAgentSession } from "../src/core/sdk.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";
import openaiAccounts from "../src/extensions/openai-accounts/index.ts";
import { createHarness } from "./suite/harness.ts";
import { createTestExtensionsResult, createTestResourceLoader, userMsg } from "./utilities.ts";

const b = randomUUID();
const c = randomUUID();
const code = "subscription_sharing_usage_limit_exceeded";
const message =
	"The ChatGPT user has reached their Subscription Sharing usage limit. Ask the user to try again after their usage limit resets or use an API key instead.";
const prompt = { messages: [userMsg("Hello")] };

function token(access: string): OAuthCredential {
	return { type: "oauth", refresh: `refresh-${access}`, access, expires: Date.now() + 3_600_000 };
}

function sse(...events: unknown[]): Response {
	return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), {
		headers: { "Content-Type": "text/event-stream" },
	});
}

const created = { type: "response.created", response: { id: "resp_1" } };
const failed = { type: "response.failed", response: { status: "failed", error: { code, message: "quota" } } };
const success = () =>
	sse(
		created,
		{
			type: "response.output_item.added",
			output_index: 0,
			item: { type: "message", id: "msg", role: "assistant", content: [] },
		},
		{ type: "response.output_text.delta", output_index: 0, delta: "Hi" },
		{
			type: "response.output_item.done",
			output_index: 0,
			item: { type: "message", id: "msg", role: "assistant", content: [{ type: "output_text", text: "Hi" }] },
		},
		{ type: "response.completed", response: { id: "resp_1", status: "completed" } },
	);

function transport(reply: (key: string) => Response | Promise<Response>) {
	const sent: string[] = [];
	const fetch: typeof globalThis.fetch = async (_url, init) => {
		const key = new Headers(init?.headers).get("authorization")!.replace(/^Bearer /, "");
		sent.push(key);
		return reply(key);
	};
	return { fetch, sent };
}

const dispose: (() => void)[] = [];
afterEach(() => {
	while (dispose.length) dispose.pop()!();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

async function setup({
	autoSwitch = true,
	active = "default",
	noDefault = false,
	disabled = "",
	third = false,
	noSecond = false,
} = {}) {
	const credentials = AuthStorage.inMemory({
		...(!noDefault ? { openai: token("A") } : {}),
		...(!noSecond ? { [`openai@${b}`]: token("B") } : {}),
		...(third ? { [`openai@${c}`]: token("C") } : {}),
	});
	const runtime = await ModelRuntime.create({ credentials, modelsPath: null });
	const settingsManager = SettingsManager.inMemory({
		defaultProvider: "openai",
		defaultModel: "gpt-5.4-mini",
		extensionSettings: {
			"openai-accounts": {
				autoSwitch,
				active,
				accounts: ["default", b, c].map((slot, index) => ({
					slot,
					enabled: slot !== disabled,
					name: `Profile ${index}`,
				})),
			},
		},
	});
	const extensionsResult = await createTestExtensionsResult([openaiAccounts]);
	const harness = await createHarness({ withConfiguredAuth: false });
	dispose.push(harness.cleanup);
	const { session } = await createAgentSession({
		cwd: harness.tempDir,
		agentDir: harness.tempDir,
		modelRuntime: runtime,
		settingsManager,
		sessionManager: harness.sessionManager,
		resourceLoader: createTestResourceLoader({ extensionsResult }),
	});
	dispose.push(() => session.dispose());
	expect(extensionsResult.errors).toEqual([]);
	expect(session.model?.provider).toBe("openai");
	return { runtime, model: session.model!, session, credentials, settingsManager };
}

describe("ChatGPT subscription accounts", () => {
	it("selects a named account before SDK model selection even when the default was logged out", async () => {
		const { runtime, model } = await setup({ active: b, noDefault: true });
		expect(runtime.hasConfiguredAuth("openai")).toBe(true);
		expect((await runtime.getAuth(model))?.auth.apiKey).toBe("B");
	});

	it("does not silently fall back if the selected account was removed by another process", async () => {
		const { runtime, model } = await setup({ active: b, noSecond: true });
		expect(await runtime.getAuth(model)).toBeUndefined();
		expect(await runtime.checkAuth("openai")).toBeUndefined();
	});

	it("does not retry or expose refresh response details when a login needs to be renewed", async () => {
		const { runtime, model, credentials } = await setup({ active: b });
		await credentials.modify(`openai@${b}`, async () => ({ ...token("B"), expires: 0 }));
		vi.spyOn(runtime.getProvider("openai")!.auth.oauth!, "refresh").mockRejectedValue(
			new Error("invalid_grant secret-detail"),
		);
		const { fetch, sent } = transport(success);
		const result = await runtime.completeSimple(model, prompt, { fetch });
		expect(sent).toEqual([]);
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).not.toContain("secret-detail");
	});

	it("keeps one native assistant message after an SSE failure and sticks to the replacement", async () => {
		const { runtime, model, session } = await setup();
		const { fetch, sent } = transport((key) =>
			key === "A" ? sse(created, { type: "error", error: { message } }) : success(),
		);
		vi.stubGlobal("fetch", fetch);
		const starts: string[] = [];
		session.subscribe((event) => {
			if (event.type === "message_start") starts.push(event.message.role);
		});
		await session.prompt("Hello");
		expect(sent).toEqual(["A", "B"]);
		expect(starts.filter((role) => role === "assistant")).toHaveLength(1);
		expect(session.messages.filter((entry) => entry.role === "assistant")).toMatchObject([
			{ provider: "openai", model: model.id, stopReason: "stop", content: [{ text: "Hi" }] },
		]);
		await runtime.completeSimple(model, prompt, { fetch });
		expect(sent).toEqual(["A", "B", "B"]);
	});

	it("reprepares native requests after HTTP 429 without trying disabled accounts", async () => {
		const { runtime, model } = await setup({ disabled: b, third: true });
		const { fetch, sent } = transport((key) =>
			key === "A" ? Response.json({ error: { code, message: "quota" } }, { status: 429 }) : success(),
		);
		const headers = vi.fn((values) => values);
		const result = await runtime.complete(model, prompt, { fetch, transformHeaders: headers, maxRetries: 0 });
		expect(sent).toEqual(["A", "C"]);
		expect(headers).toHaveBeenCalledTimes(2);
		expect(result.stopReason).toBe("stop");
	});

	it("tries every enabled account at most once, even when all fail", async () => {
		const { runtime, model } = await setup({ third: true });
		const { fetch, sent } = transport(() => sse(created, failed));
		const stream = runtime.streamSimple(model, prompt, { fetch });
		const events = [];
		for await (const event of stream) events.push(event.type);
		expect(sent).toEqual(["A", "B", "C"]);
		expect(events).toEqual(["start", "error"]);
		expect((await stream.result()).errorMessage).toContain(code);
	});

	it("does not rotate concurrent failures past the account another request selected", async () => {
		const { runtime, model } = await setup({ third: true });
		const both = Promise.withResolvers<void>();
		const { fetch, sent } = transport(async (key) => {
			if (key !== "A") return success();
			if (sent.length === 2) both.resolve();
			await both.promise;
			return sse(created, failed);
		});
		await Promise.all([
			runtime.completeSimple(model, prompt, { fetch }),
			runtime.completeSimple(model, prompt, { fetch }),
		]);
		expect(sent).toEqual(["A", "A", "B", "B"]);
	});

	it.each([
		{ type: "message", role: "assistant", content: [] },
		{ type: "reasoning", summary: [] },
		{ type: "function_call", name: "read", call_id: "call_1", arguments: "" },
	])("never replays a request after $type starts", async (item) => {
		const { runtime, model } = await setup();
		const { fetch, sent } = transport(() =>
			sse(created, { type: "response.output_item.added", output_index: 0, item: { ...item, id: "item_1" } }, failed),
		);
		const result = await runtime.completeSimple(model, prompt, { fetch });
		expect(result.errorMessage).toContain(code);
		expect(sent).toEqual(["A"]);
	});

	it.each([
		"rate_limit_exceeded",
		"subscription_sharing_workplace_individual_usage_limit_exceeded",
		"subscription_sharing_user_unavailable",
		"subscription_sharing_invalid_user",
		"slow_down",
	])("ignores %s", async (other) => {
		const { runtime, model } = await setup();
		const { fetch, sent } = transport(() => sse(created, { type: "error", code: other, message: "Try later" }));
		expect((await runtime.completeSimple(model, prompt, { fetch })).stopReason).toBe("error");
		expect(sent).toEqual(["A"]);
	});

	it("never retries if switching is off, a key was supplied, or the user aborted", async () => {
		const off = await setup({ autoSwitch: false });
		const { runtime, model } = await setup();
		const { fetch, sent } = transport(() => sse(created, failed));
		await off.runtime.completeSimple(off.model, prompt, { fetch });
		await runtime.completeSimple(model, prompt, { fetch, apiKey: "sk-request" });
		const controller = new AbortController();
		const result = await runtime.completeSimple(model, prompt, {
			fetch,
			signal: controller.signal,
			onProviderStreamEvent: () => controller.abort(),
		});
		expect(result.stopReason).toBe("aborted");
		expect(sent).toEqual(["A", "sk-request", "A"]);
	});
});
