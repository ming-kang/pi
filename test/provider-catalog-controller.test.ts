import type { Api, Model } from "@earendil-works/pi-ai";
import { describe, expect, it, vi } from "vitest";
import type { RefreshOutcome } from "../src/extensions/provider/refresh.ts";
import { CatalogController } from "../src/extensions/provider/ui/catalog-controller.ts";

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

function catalogModel(id: string): Model<Api> {
	return {
		id,
		name: id,
		api: "openai-completions",
		provider: "deepseek",
		baseUrl: "https://api.deepseek.com",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 128_000,
		maxTokens: 16_384,
	};
}

function fixture(resolve: () => readonly Model<Api>[]) {
	const store = { flush: vi.fn(async () => {}), getPendingError: vi.fn((): string | undefined => undefined) };
	const refresher = { refreshCatalog: vi.fn() };
	const sync = vi.fn();
	const repaint = vi.fn();
	const notify = vi.fn();
	const controller = new CatalogController({
		providerId: "deepseek",
		store,
		refresher,
		resolve,
		sync,
		repaint,
		notify,
	});
	return { controller, store, refresher, sync, repaint, notify };
}

describe("CatalogController", () => {
	it("joins quiet refreshes and queues a forced refresh behind them", async () => {
		const quiet = deferred<RefreshOutcome>();
		const { controller, refresher } = fixture(() => []);
		refresher.refreshCatalog
			.mockImplementationOnce(() => quiet.promise)
			.mockResolvedValueOnce({ ok: true, errors: [] });
		const first = controller.refresh(false);
		expect(controller.refresh(false)).toBe(first);
		const forced = controller.refresh(true);
		await vi.waitFor(() => expect(refresher.refreshCatalog).toHaveBeenCalledTimes(1));
		expect(refresher.refreshCatalog).toHaveBeenCalledWith("deepseek", {
			force: false,
			signal: expect.any(AbortSignal),
		});

		quiet.resolve({ ok: true, errors: [] });
		expect(await first).toEqual([]);
		expect(await forced).toEqual([]);
		expect(refresher.refreshCatalog).toHaveBeenCalledTimes(2);
		expect(refresher.refreshCatalog).toHaveBeenLastCalledWith("deepseek", {
			force: true,
			signal: expect.any(AbortSignal),
		});
		controller.dispose();
	});

	it("invalidates the catalog before synchronizing the editor", async () => {
		let models = [catalogModel("before")];
		const { controller, refresher, sync } = fixture(() => models);
		let syncedIds: readonly string[] = [];
		sync.mockImplementation(() => {
			syncedIds = controller.catalog.ids("deepseek");
		});
		refresher.refreshCatalog.mockImplementation(async () => {
			models = [catalogModel("after")];
			return { ok: true, errors: [] };
		});
		expect(controller.catalog.ids("deepseek")).toEqual(["before"]);

		expect(await controller.refresh(false)).toEqual(["after"]);
		expect(syncedIds).toEqual(["after"]);
		controller.dispose();
	});

	it("does not refresh over unsaved changes", async () => {
		const { controller, store, refresher, sync } = fixture(() => []);
		store.getPendingError.mockReturnValue("unsaved changes");

		expect(await controller.refresh(true)).toEqual([]);
		expect(refresher.refreshCatalog).not.toHaveBeenCalled();
		expect(controller.status()).toBe("Catalog not refreshed: unsaved changes failed to save.");
		expect(sync).not.toHaveBeenCalled();
		controller.dispose();
	});

	it("aborts and ignores a refresh that settles after disposal", async () => {
		const pending = deferred<RefreshOutcome>();
		const { controller, refresher, sync } = fixture(() => [catalogModel("late")]);
		refresher.refreshCatalog.mockReturnValue(pending.promise);
		const refreshing = controller.refresh(false);
		await vi.waitFor(() => expect(refresher.refreshCatalog).toHaveBeenCalledOnce());
		controller.dispose();
		pending.resolve({ ok: true, errors: [] });

		expect(await refreshing).toEqual([]);
		expect(sync).not.toHaveBeenCalled();
		await expect(controller.refresh(false)).resolves.toEqual([]);
	});
});
