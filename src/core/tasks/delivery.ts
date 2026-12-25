import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { CustomMessage } from "../messages.ts";
import { taskCompletionMessage } from "./presentation.ts";
import type { TaskSnapshot, TasksContext } from "./types.ts";

/** All the delivery policy needs from a runtime: its public, session-independent surface. */
export type TaskDeliveryService = Pick<TasksContext, "enabled" | "closed" | "list" | "retain">;

export const MAX_DELIVERY_BATCH_MESSAGES = 8;
export const MAX_DELIVERY_BATCH_BYTES = 96 * 1024;

export interface TaskDeliveryOptions {
	service(): TaskDeliveryService;
	/** Whether the host is idle and can start a completion turn. */
	canDeliver(): boolean;
	/** Whether the host has an active run that can take completions at its next turn boundary. */
	canSteer?(): boolean;
	/** Run a completion turn for one batch; resolves once that run has settled. */
	deliver(messages: CustomMessage[]): Promise<void>;
	warn(event: string, message: string): void;
}

/** A settled handoff the model has not yet seen, kept retained by a lease until it has. */
interface Completion {
	service: TaskDeliveryService;
	/** The retention lease: the record and its output stay available until delivery or acknowledgement. */
	release(): void;
	/** Handed to the host and awaiting persistence. */
	claimed: boolean;
}

interface DeliveryItem {
	id: string;
	completion: Completion;
	/** Agent-core preserves message identity; extension rewrites mutate it in place. */
	message: CustomMessage;
	phase: "pending" | "started" | "persisted";
}

export function messageContentBytes(message: CustomMessage): number {
	if (typeof message.content === "string") return Buffer.byteLength(message.content);
	let total = 0;
	for (const block of message.content) {
		if (block.type === "text") total += Buffer.byteLength(block.text);
	}
	return total;
}

/**
 * Sole owner of "has this completion reached the model": the pending queue, claims, the in-flight
 * completion batches, holds and pauses. An idle host starts a turn for a batch; an active run takes
 * one at each turn boundary through `steer()`, independently of the user's steering queue. An
 * undelivered completion is a retention lease on its task, so the runtime keeps the record and its
 * output exactly as long as delivery needs them, and a bare runtime carries no delivery concept at all.
 */
export class TaskDelivery {
	private readonly options: TaskDeliveryOptions;
	private disposed = false;
	private pauses = 0;
	private timer?: ReturnType<typeof setTimeout>;
	/** The batch that started its own turn; set until that whole run settles. */
	private delivery?: DeliveryItem[];
	/** The batch claimed for the active run's next request; set until it is persisted or the run ends. */
	private steered?: DeliveryItem[];
	/** Undelivered completion leases keyed by task ID; `pending()` orders delivery by launch order. */
	private readonly completions = new Map<string, Completion>();
	/** Completions that wait for the next input: their delivery failed, or the user aborted the run. */
	private readonly held = new Set<string>();
	private readonly listeners = new Set<() => void>();
	constructor(options: TaskDeliveryOptions) {
		this.options = options;
	}
	private get service(): TaskDeliveryService {
		return this.options.service();
	}
	private warn(event: string, message: string): void {
		this.options.warn(event, message);
	}
	/** Called whenever what `hasDeliverableWork()` reads may have changed. */
	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	private changed(): void {
		for (const listener of [...this.listeners]) {
			try {
				listener();
			} catch {
				// Observers cannot interrupt delivery.
			}
		}
	}

	/**
	 * Whether a completion is in flight or will be delivered without further input: queued on the
	 * current runtime, visible on the branch and not held. A held completion waits for the next
	 * input, so it does not count.
	 */
	hasDeliverableWork(): boolean {
		if (this.disposed) return false;
		const service = this.service;
		if (service.closed) return false;
		if (this.delivery || this.steered) return true;
		if (!service.enabled || this.completions.size === 0) return false;
		return service.list().some((task) => {
			const completion = this.completions.get(task.id);
			return completion?.service === service && !this.held.has(task.id);
		});
	}

	/** Nestable across asynchronous preflight and service replacement. */
	pause(): () => void {
		this.pauses++;
		let released = false;
		return () => {
			if (released) return;
			released = true;
			this.pauses--;
			this.schedule();
		};
	}

	retry(): void {
		this.held.clear();
		this.schedule(true);
		this.changed();
	}

	/** A handed-off task settled on `service`; it awaits automatic delivery under a retention lease. */
	enqueue(service: TaskDeliveryService, taskId: string): void {
		if (this.disposed || service.closed || this.completions.has(taskId)) return;
		this.completions.set(taskId, { service, release: service.retain(taskId), claimed: false });
		this.schedule();
		this.changed();
	}

	/** The model has the result (or the host consumed it): stop waiting to deliver and release the lease. */
	acknowledge(taskId: string): void {
		this.held.delete(taskId);
		const completion = this.completions.get(taskId);
		if (!completion) return;
		this.completions.delete(taskId);
		completion.release();
		this.changed();
	}

	/** Release every lease held for a runtime that closed or was replaced, so its output cleanup can run. */
	discard(service: TaskDeliveryService): void {
		for (const [id, completion] of [...this.completions]) {
			if (completion.service !== service) continue;
			this.completions.delete(id);
			this.held.delete(id);
			completion.release();
		}
		this.changed();
	}

	/** Whether live delivery currently owns this task ID (queued, held, or in flight). */
	has(taskId: string): boolean {
		return this.completions.has(taskId) || this.inFlight().some((item) => item.id === taskId);
	}

	/**
	 * Completions that would be delivered next, oldest launch first: on the visible branch and not
	 * claimed. Held completions stay listed until the next retry.
	 */
	pending(): TaskSnapshot[] {
		const service = this.service;
		if (service.closed || this.completions.size === 0) return [];
		return service.list().filter((task) => {
			const completion = this.completions.get(task.id);
			return completion?.service === service && !completion.claimed;
		});
	}

	schedule(force = false): void {
		if (this.disposed || this.timer || this.delivery || (!force && this.completions.size === 0)) return;
		this.timer = setTimeout(() => {
			this.timer = undefined;
			void this.drain().catch(() =>
				this.warn("task_delivery", "Background notification drain failed; delivery was not confirmed."),
			);
		}, 0);
		this.timer.unref?.();
	}

	private inFlight(): DeliveryItem[] {
		return [...(this.delivery ?? []), ...(this.steered ?? [])];
	}

	private isOpen(service: TaskDeliveryService): boolean {
		return !this.disposed && service === this.service && service.enabled && this.pauses === 0;
	}

	private canDeliver(service: TaskDeliveryService): boolean {
		return this.isOpen(service) && this.options.canDeliver();
	}

	/** Claim the next deliverable completions, up to the message and byte budget. */
	private claimBatch(): DeliveryItem[] {
		const items: DeliveryItem[] = [];
		let totalBytes = 0;
		for (const task of this.pending()) {
			if (items.length >= MAX_DELIVERY_BATCH_MESSAGES) break;
			if (this.held.has(task.id)) continue;
			const message = taskCompletionMessage(task);
			const size = messageContentBytes(message);
			if (items.length > 0 && totalBytes + size > MAX_DELIVERY_BATCH_BYTES) break;
			const completion = this.completions.get(task.id)!;
			completion.claimed = true;
			items.push({ id: task.id, completion, message, phase: "pending" });
			totalBytes += size;
		}
		return items;
	}

	private failed(item: DeliveryItem, error?: unknown): void {
		if (this.completions.has(item.id)) this.held.add(item.id);
		const reason = error instanceof Error ? `: ${error.message}` : "";
		this.warn(
			"task_delivery",
			`Background completion delivery failed for ${item.id}${reason}; it will retry on the next input.`,
		);
	}

	/**
	 * The batch the active run must inject before its next request, claiming one when none is
	 * outstanding. Repeated calls return the same messages until they are persisted.
	 */
	steer(): CustomMessage[] {
		if (!this.steered && this.isOpen(this.service) && this.options.canSteer?.()) {
			const items = this.claimBatch();
			if (items.length > 0) this.steered = items;
		}
		return this.steeredMessages;
	}

	/** The claimed batch the active run has not persisted yet. */
	get steeredMessages(): CustomMessage[] {
		return this.steered?.map((item) => item.message) ?? [];
	}

	/** Keep every undelivered completion for the next input, so an aborted run is not followed by a new turn. */
	hold(): void {
		for (const task of this.pending()) this.held.add(task.id);
		this.changed();
	}

	private async drain(): Promise<void> {
		const service = this.service;
		if (this.delivery || !this.canDeliver(service)) return;
		const items = this.claimBatch();
		if (items.length === 0) return;
		this.delivery = items;
		let deliveryError: unknown;
		try {
			await this.options.deliver(items.map((item) => item.message));
		} catch (error) {
			deliveryError = error;
		} finally {
			this.delivery = undefined;
			for (const item of items) {
				if (item.phase === "persisted") continue;
				item.completion.claimed = false;
				this.failed(item, deliveryError);
			}
			if (this.canDeliver(this.service) && this.pending().some((task) => !this.held.has(task.id))) this.schedule();
			this.changed();
		}
	}

	/** Record emission before message hooks can fail or rewrite the notification. */
	messageStarted(message: AgentMessage): void {
		const item = this.inFlight().find((entry) => entry.message === message);
		if (item?.phase === "pending") item.phase = "started";
	}

	/** Release a steered batch the run did not persist. Items it never emitted stay deliverable. */
	agentEnded(): void {
		const items = this.steered;
		if (!items) return;
		this.steered = undefined;
		for (const item of items) {
			if (item.phase === "persisted") continue;
			item.completion.claimed = false;
			if (item.phase === "started") this.failed(item, new Error("the completion message was not persisted"));
		}
		this.changed();
	}

	/** Acknowledge only successful appends, using identity even when metadata was rewritten. */
	messagePersisted(message: AgentMessage): void {
		const item = this.inFlight().find((entry) => entry.message === message);
		if (!item || item.phase === "persisted") return;
		item.phase = "persisted";
		if (this.steered?.every((entry) => entry.phase === "persisted")) this.steered = undefined;
		this.acknowledge(item.id);
	}

	dispose(): void {
		this.disposed = true;
		for (const completion of this.completions.values()) completion.release();
		this.completions.clear();
		this.held.clear();
		this.steered = undefined;
		if (this.timer) clearTimeout(this.timer);
		this.timer = undefined;
		this.changed();
		this.listeners.clear();
	}
}
