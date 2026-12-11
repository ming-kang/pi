/** Shared gated-job helpers and tracked runtimes for the core task tests. */
import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import { vi } from "vitest";
import { TaskRuntime } from "../src/core/tasks/runtime.ts";
import type { TaskCompletion, TaskControl, TaskExecution } from "../src/core/tasks/types.ts";
import { createDeliveryHarness } from "./tasks-delivery-harness.ts";

export const result = (text = "done"): AgentToolResult<{ ok: boolean }> => ({
	content: [{ type: "text", text }],
	details: { ok: true },
});
export const tick = async () => {
	for (let i = 0; i < 8; i++) await Promise.resolve();
};
export function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
export function job(overrides: Partial<TaskExecution<{ ok: boolean }>> = {}) {
	const completion = deferred<TaskCompletion<{ ok: boolean }>>();
	let control!: TaskControl<{ ok: boolean }>;
	const run = vi.fn((next: TaskControl<{ ok: boolean }>) => {
		control = next;
		next.accept();
		return completion.promise;
	});
	const execution: TaskExecution<{ ok: boolean }> = {
		kind: "bash",
		title: "test",
		toolCallId: "call",
		run,
		...overrides,
	};
	return {
		execution,
		run,
		completion,
		get control() {
			return control;
		},
	};
}
const services: TaskRuntime[] = [];
export function service(options: ConstructorParameters<typeof TaskRuntime>[0] = {}) {
	const instance = new TaskRuntime({ enabled: true, ...options });
	services.push(instance);
	return instance;
}
const harnesses: ReturnType<typeof createDeliveryHarness>[] = [];
/** A runtime wired to TaskDelivery like a session host, so a test can ask what would be notified next. */
export function delivering(options: Parameters<typeof createDeliveryHarness>[0] = {}) {
	const harness = createDeliveryHarness(options);
	harnesses.push(harness);
	return harness;
}
export function disposeTrackedHarnesses(): void {
	for (const harness of harnesses.splice(0)) harness.dispose();
}
export function closeTrackedServices(): void {
	for (const instance of services.splice(0)) instance.close();
}
