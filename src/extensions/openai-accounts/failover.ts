import type { AssistantMessageEvent, AssistantMessageEventStream } from "@earendil-works/pi-ai";
import type { OAuthRequest } from "../../core/extensions/distribution-api.ts";

function isSubscriptionLimit(message = ""): boolean {
	// Some SSE errors lose their code in the SDK and retain only the provider's message.
	if (/\bsubscription_sharing_usage_limit_exceeded\b/u.test(message)) return true;
	return (
		!/\bsubscription_sharing_\w+/u.test(message) &&
		message.includes("The ChatGPT user has reached their Subscription Sharing usage limit.")
	);
}

function needsLogin(error: unknown): boolean {
	if (!(error instanceof Error) || !(error.cause instanceof Error)) return false;
	return /\b(?:invalid_grant|invalid_refresh_token|token_expired|refresh_token_(?:expired|invalidated|reused))\b|does not contain an issued client ID/u.test(
		error.cause.message,
	);
}

export interface FailoverPolicy {
	candidates(): string[];
	limited(slot: string, remaining: ReadonlySet<string>): string | undefined;
	loginRequired(slot: string): void;
	succeeded(slot: string): void;
}

export async function* streamWithFailover(
	request: OAuthRequest,
	policy: FailoverPolicy,
): AsyncIterable<AssistantMessageEvent> {
	const remaining = new Set(policy.candidates());
	let slot = request.slot;
	while (true) {
		remaining.delete(slot);
		let stream: AssistantMessageEventStream;
		try {
			stream = await request.attempt(slot);
		} catch (error) {
			if (!request.signal?.aborted && needsLogin(error)) {
				policy.loginRequired(slot);
				// Refresh responses can carry sensitive detail; keep it out of message history.
				throw new Error("ChatGPT login required. Reconnect this account in /openai-accounts.");
			}
			throw error;
		}
		// A start creates an assistant turn. Hold only that event, never text, reasoning or calls.
		let start: AssistantMessageEvent | undefined;
		let committed = false;
		let next: string | undefined;
		for await (const event of stream) {
			if (event.type === "start" && remaining.size && !committed) {
				start = event;
				continue;
			}
			if (
				event.type === "error" &&
				event.reason === "error" &&
				!request.signal?.aborted &&
				isSubscriptionLimit(event.error.errorMessage)
			) {
				const safe = !committed && !event.error.content.length && !event.error.usage.output;
				next = policy.limited(slot, safe ? remaining : new Set());
				if (next) break;
			}
			if (event.type === "done") policy.succeeded(slot);
			if (start) {
				yield start;
				start = undefined;
			}
			committed = true;
			yield event;
		}
		if (!next) return;
		slot = next;
	}
}
