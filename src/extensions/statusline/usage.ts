import type { Model } from "@earendil-works/pi-ai";
import type { ContextUsage } from "../../core/extensions/types.ts";
import type { ReadonlySessionManager } from "../../core/session-manager.ts";
import { addUsageToTotals, createUsageTotals, getAccountedUsages, type UsageTotals } from "../../core/usage-totals.ts";
import { cacheHitPercent } from "../../utils/usage.ts";

export interface UsageSummary extends UsageTotals {
	latestCacheHitPercent: number | undefined;
}

/** Entry count is O(1) on the concrete manager but absent from its readonly view. */
function entryCount(manager: ReadonlySessionManager): number | undefined {
	const candidate = manager as { getEntryCount?: unknown };
	return typeof candidate.getEntryCount === "function"
		? (candidate.getEntryCount as () => number).call(manager)
		: undefined;
}

/**
 * Memoized `getContextUsage()` reads. A hit requires the same manager, session, leaf, entry
 * count, selected model, and reader; genuine boundaries call {@link invalidate} explicitly,
 * because a virtual selection's routed limits can change without any of those moving.
 */
export class ContextUsageCache {
	private cached?: {
		manager: ReadonlySessionManager;
		sessionId: string;
		leafId: string | null;
		entryCount: number | undefined;
		model: Pick<Model<string>, "provider" | "id" | "api" | "contextWindow"> | undefined;
		modelContextWindow: number | undefined;
		read: () => ContextUsage | undefined;
		value: ContextUsage | undefined;
	};
	private stale = true;

	invalidate(): void {
		this.stale = true;
	}

	read(
		manager: ReadonlySessionManager,
		model: Pick<Model<string>, "provider" | "id" | "api" | "contextWindow"> | undefined,
		readUsage: () => ContextUsage | undefined,
	): ContextUsage | undefined {
		const sessionId = manager.getSessionId();
		const leafId = manager.getLeafId();
		const entriesCount = entryCount(manager);
		const cached = this.cached;
		if (
			!this.stale &&
			cached !== undefined &&
			cached.manager === manager &&
			cached.sessionId === sessionId &&
			cached.leafId === leafId &&
			cached.entryCount === entriesCount &&
			cached.model === model &&
			cached.modelContextWindow === model?.contextWindow &&
			cached.read === readUsage
		) {
			return cached.value;
		}
		const value = readUsage();
		this.cached = {
			manager,
			sessionId,
			leafId,
			entryCount: entriesCount,
			model,
			modelContextWindow: model?.contextWindow,
			read: readUsage,
			value,
		};
		this.stale = false;
		return value;
	}
}

/** Branch accounting cache. Persisted entries are append-only; every append moves the leaf. */
export class BranchUsage {
	private cached?: {
		manager: ReadonlySessionManager;
		sessionId: string;
		leafId: string | null;
		entryCount: number | undefined;
		usage: UsageSummary;
	};

	invalidate(): void {
		this.cached = undefined;
	}

	read(manager: ReadonlySessionManager): UsageSummary {
		const sessionId = manager.getSessionId();
		const leafId = manager.getLeafId();
		const entriesCount = entryCount(manager);
		if (
			this.cached?.manager === manager &&
			this.cached.sessionId === sessionId &&
			this.cached.leafId === leafId &&
			this.cached.entryCount === entriesCount
		) {
			return this.cached.usage;
		}

		const entries = manager.getBranch();
		const totals = createUsageTotals();
		for (const usage of getAccountedUsages(entries)) addUsageToTotals(totals, usage);

		// CH belongs to the latest assistant request, including failures. Other
		// usage contributes to totals without replacing that request's cache rate.
		let latestCacheHitPercent: number | undefined;
		for (let index = entries.length - 1; index >= 0; index--) {
			const entry = entries[index];
			if (entry.type !== "message" || entry.message.role !== "assistant") continue;
			latestCacheHitPercent = cacheHitPercent(entry.message.usage);
			break;
		}

		const usage = { ...totals, latestCacheHitPercent };
		this.cached = { manager, sessionId, leafId, entryCount: entriesCount, usage };
		return usage;
	}
}
