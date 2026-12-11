/** Owns the editor's effective catalog and the lifetime of its network refreshes. */

import { type CatalogResolver, EffectiveCatalog } from "../catalog.ts";
import { formatError, plural } from "../constants.ts";
import type { RefreshCoordinator } from "../refresh.ts";
import type { ModelsJsonStore } from "../store.ts";

interface CatalogControllerOptions {
	providerId: string;
	store: Pick<ModelsJsonStore, "flush" | "getPendingError">;
	refresher: Pick<RefreshCoordinator, "refreshCatalog">;
	resolve: CatalogResolver;
	notify: (message: string, type: "info" | "warning" | "error") => void;
	sync: () => void;
	repaint: () => void;
}

export class CatalogController {
	readonly catalog: EffectiveCatalog;
	private readonly options: CatalogControllerOptions;
	private readonly abort = new AbortController();
	private run: { force: boolean; promise: Promise<readonly string[]> } | undefined;
	private refreshing = false;
	private statusText: string | undefined;
	private disposed = false;

	constructor(options: CatalogControllerOptions) {
		this.options = options;
		this.catalog = new EffectiveCatalog(options.resolve);
	}

	/**
	 * Pull the provider's network catalog (or join the run already doing so; a
	 * forced request queues behind a quiet one). Resolves with the model ids
	 * that appeared; the snapshot and left column update in place.
	 */
	refresh(force: boolean): Promise<readonly string[]> {
		if (this.disposed) return Promise.resolve([]);
		if (this.run) {
			if (this.run.force || !force) return this.run.promise;
			return this.run.promise.then(() => this.refresh(true));
		}
		const promise = this.runRefresh(force);
		this.run = { force, promise };
		void promise.finally(() => {
			if (this.run?.promise === promise) this.run = undefined;
		});
		return promise;
	}

	status(): string | undefined {
		return this.refreshing ? "Refreshing catalog…" : this.statusText;
	}

	dispose(): void {
		this.disposed = true;
		this.abort.abort();
	}

	private async runRefresh(force: boolean): Promise<readonly string[]> {
		const { store, providerId } = this.options;
		this.refreshing = true;
		this.statusText = undefined;
		this.options.repaint();
		const before = new Set(this.catalog.ids(providerId));
		try {
			// The runtime reloads models.json on refresh; a failed save must land first.
			await store.flush();
			if (this.disposed) return [];
			const saveError = store.getPendingError(providerId);
			if (saveError) {
				if (force) this.statusText = "Catalog not refreshed: unsaved changes failed to save.";
				return [];
			}
			const outcome = await this.options.refresher.refreshCatalog(providerId, {
				force,
				signal: this.abort.signal,
			});
			if (this.disposed) return [];
			if (!outcome.ok) {
				if (force) this.statusText = `Catalog refresh failed: ${outcome.errors.join("; ")}`;
				return [];
			}
			this.catalog.invalidate(providerId);
			const appeared = this.catalog.ids(providerId).filter((id) => !before.has(id));
			if (force && appeared.length === 0) this.statusText = "Catalog is up to date.";
			this.options.sync();
			if (appeared.length > 0) {
				const shown = appeared.slice(0, 3).join(", ");
				const more = appeared.length > 3 ? `, +${appeared.length - 3} more` : "";
				this.options.notify(
					`Catalog updated: ${appeared.length} new ${plural(appeared.length, "model")} — ${shown}${more}`,
					"info",
				);
			}
			return appeared;
		} catch (error) {
			if (force && !this.disposed) this.statusText = `Catalog refresh failed: ${formatError(error)}`;
			return [];
		} finally {
			this.refreshing = false;
			if (!this.disposed) this.options.repaint();
		}
	}
}
