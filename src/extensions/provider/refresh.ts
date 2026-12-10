/**
 * Runtime refresh coordination for /provider.
 *
 * Saves hit disk immediately; runtime refreshes are deferred: normal field
 * edits mark the provider as touched and flush when the session closes, while
 * Fetch models refreshes the current provider right before auth resolution
 * and right after importing. Save failures and refresh failures are reported
 * separately so a successful write is never misreported.
 */

import type { ModelRuntime } from "../../core/model-runtime.ts";
import { formatError, REFRESH_TIMEOUT_MS } from "./constants.ts";

export interface RefreshOutcome {
	ok: boolean;
	errors: string[];
}

export class RefreshCoordinator {
	private readonly runtime: Pick<ModelRuntime, "refresh" | "getError">;
	private readonly pending = new Map<string, number>();
	private readonly changed = new Set<string>();
	private revision = 0;

	constructor(runtime: Pick<ModelRuntime, "refresh" | "getError">) {
		this.runtime = runtime;
	}

	touch(providerId: string): void {
		this.pending.set(providerId, ++this.revision);
		this.changed.add(providerId);
	}

	get touchedProviders(): readonly string[] {
		return [...this.changed];
	}

	/** Offline-scoped refresh of a single provider (fetch prep / post-import). */
	async refreshNow(providerId: string, signal?: AbortSignal): Promise<RefreshOutcome> {
		return this.run([providerId], { allowNetwork: false, signal });
	}

	/**
	 * Network catalog refresh of a single provider (the pi.dev overlay), bypassing
	 * the freshness window when `force` is set. Independent of the edit ledger:
	 * it never marks providers touched, so closing the editor does not redo it.
	 */
	async refreshCatalog(
		providerId: string,
		options: { force?: boolean; signal?: AbortSignal } = {},
	): Promise<RefreshOutcome> {
		return this.run([providerId], { allowNetwork: true, force: options.force, signal: options.signal });
	}

	/** Refresh everything touched, including deleted provider ids. */
	async flush(signal?: AbortSignal): Promise<RefreshOutcome> {
		const providers = [...this.pending.keys()];
		if (providers.length === 0) return { ok: true, errors: [] };
		return this.run(providers, { allowNetwork: false, signal });
	}

	private async run(
		providers: readonly string[],
		options: { allowNetwork: boolean; force?: boolean; signal?: AbortSignal },
	): Promise<RefreshOutcome> {
		const revisions = new Map(providers.map((id) => [id, this.pending.get(id)]));
		const combined = AbortSignal.any([
			...(options.signal ? [options.signal] : []),
			AbortSignal.timeout(REFRESH_TIMEOUT_MS),
		]);
		const errors: string[] = [];
		try {
			const result = await this.runtime.refresh({
				allowNetwork: options.allowNetwork,
				providers,
				...(options.force ? { force: true } : {}),
				signal: combined,
			});
			for (const [providerId, error] of result.errors) {
				errors.push(`${providerId}: ${formatError(error)}`);
			}
			const configError = this.runtime.getError();
			if (configError) errors.push(configError);
			const aborted = result.aborted || combined.aborted;
			if (aborted && errors.length === 0) errors.push("Refresh was cancelled or timed out.");
			const ok = errors.length === 0 && !aborted;
			if (ok) {
				for (const id of providers) {
					if (this.pending.get(id) === revisions.get(id)) this.pending.delete(id);
				}
			}
			return { ok, errors };
		} catch (error) {
			errors.push(formatError(error));
			return { ok: false, errors };
		}
	}
}
