import { readFile, rm, writeFile } from "node:fs/promises";
import type { Api, Model } from "@earendil-works/pi-ai";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { builtinModelFields, builtinModelIds } from "../src/extensions/provider/catalog.ts";
import { ProviderEdits } from "../src/extensions/provider/editing.ts";
import { RefreshCoordinator } from "../src/extensions/provider/refresh.ts";
import { DELETE, type ModelsJsonStore } from "../src/extensions/provider/store.ts";
import { providerCatalogModel } from "./helpers/provider-model.ts";
import { loadTempProviderStore } from "./helpers/provider-store.ts";

let directory: string;
let store: ModelsJsonStore;
let edits: ProviderEdits;
let refresher: RefreshCoordinator;

beforeEach(async () => {
	const loaded = await loadTempProviderStore("pi-provider-editing-", {
		providers: {
			custom: { api: "openai-completions", baseUrl: "https://example.test/v1", models: [{ id: "old" }] },
		},
	});
	directory = loaded.directory;
	store = loaded.store;
	refresher = new RefreshCoordinator({
		refresh: async () => ({ aborted: false, errors: new Map() }),
		getError: () => undefined,
	});
	edits = new ProviderEdits(store, "custom", refresher, vi.fn());
});

afterEach(async () => {
	await store.flush();
	await rm(directory, { recursive: true, force: true });
});

test("nested draft edits are isolated until committed and preserve literal dictionary keys", async () => {
	const draft = edits.draft();
	const value = { $var: "thinking.effort" };
	draft.setField(["compat", "chatTemplateKwargs", "__proto__"], value);
	value.$var = "changed";
	draft.setField(["thinkingLevelMap", "high"], "high");
	draft.setField(["thinkingLevelMap", "high"], DELETE);
	draft.setField(["id"], "new");
	expect(store.getModel("custom", "new")).toBeUndefined();
	expect(refresher.touchedProviders).toEqual([]);
	expect(edits.commitDraft(draft)).toBeUndefined();
	await store.flush();
	const saved = JSON.parse(await readFile(store.path, "utf8")).providers.custom.models[1];
	expect(saved.compat.chatTemplateKwargs).toEqual(JSON.parse('{"__proto__":{"$var":"thinking.effort"}}'));
	expect(saved.thinkingLevelMap).toEqual({});
	expect(refresher.touchedProviders).toEqual(["custom"]);
});

test("a model handle follows a saved rename and subsequent edits target the new id", async () => {
	const renamed = vi.fn();
	const model = edits.model("old", renamed);
	expect(await model.rename("new")).toBeUndefined();
	expect(renamed).toHaveBeenCalledWith("old", "new");
	model.setField(["name"], "Renamed model");
	await store.flush();
	expect(store.getModel("custom", "old")).toBeUndefined();
	expect(store.getModel("custom", "new")?.name).toBe("Renamed model");
});

test("a failed rename keeps the handle on its original id and permits retry", async () => {
	const initial = await readFile(store.path, "utf8");
	const model = edits.model("old", vi.fn());
	await writeFile(store.path, "{ broken");
	expect(await model.rename("new")).toBeDefined();
	expect(model.read().id).toBe("old");
	expect(edits.renaming).toBe(false);
	await writeFile(store.path, initial);
	expect(await model.rename("new")).toBeUndefined();
	expect(model.read().id).toBe("new");
});

test("batch edits and provider deletion both participate in runtime refresh", async () => {
	const model = edits.model("old", vi.fn());
	edits.batch(() => {
		model.setField(["name"], "Updated");
		edits.setProviderField(["apiKey"], "$FIXTURE_KEY");
	});
	await store.flush();
	expect(refresher.touchedProviders).toEqual(["custom"]);
	await refresher.flush();
	edits.removeProvider();
	await store.flush();
	expect(store.getProvider("custom")).toBeUndefined();
	expect(refresher.touchedProviders).toEqual(["custom"]);
});

test("an open override handle follows catalog refreshes in base() and read()", async () => {
	let catalog: readonly Model<Api>[] = [
		providerCatalogModel({
			id: "refreshed-model",
			name: "Before refresh",
			input: ["text"],
			contextWindow: 111000,
			maxTokens: 11000,
		}),
	];
	const builtin = new ProviderEdits(store, "deepseek", refresher, vi.fn(), () => catalog);
	const model = builtin.override("refreshed-model");
	expect(model.base()).toMatchObject({ name: "Before refresh", contextWindow: 111000, maxTokens: 11000 });
	expect(model.read()).toMatchObject({ name: "Before refresh", contextWindow: 111000 });

	model.setField(["maxTokens"], 4096);
	catalog = [
		providerCatalogModel({
			id: "refreshed-model",
			name: "After refresh",
			input: ["text"],
			contextWindow: 222000,
			maxTokens: 22000,
		}),
	];
	// The refreshed defaults show through, while the model's own override still wins.
	expect(model.base()).toMatchObject({ name: "After refresh", contextWindow: 222000, maxTokens: 22000 });
	expect(model.read()).toMatchObject({ name: "After refresh", contextWindow: 222000, maxTokens: 4096 });

	model.reset();
	await store.flush();
	expect(model.own()).toEqual({});
	expect(model.read()).toMatchObject({ name: "After refresh", contextWindow: 222000, maxTokens: 22000 });
});

test("built-in model overrides write only the changed fields and prune themselves away", async () => {
	const modelId = builtinModelIds("deepseek")[0]!;
	const catalog = builtinModelFields("deepseek", modelId)!;
	const builtin = new ProviderEdits(store, "deepseek", refresher, vi.fn());
	const model = builtin.override(modelId);
	expect(model.read()).toEqual(catalog);
	model.setField(["maxTokens"], 4096);
	model.setField(["compat", "supportsDeveloperRole"], false);
	expect(model.read().maxTokens).toBe(4096);
	expect(model.read().contextWindow).toBe(catalog.contextWindow);
	await store.flush();
	const saved = JSON.parse(await readFile(store.path, "utf8")).providers.deepseek;
	expect(saved).toEqual({
		modelOverrides: { [modelId]: { maxTokens: 4096, compat: { supportsDeveloperRole: false } } },
	});
	expect(refresher.touchedProviders).toEqual(["deepseek"]);

	model.setField(["compat", "supportsDeveloperRole"], DELETE);
	await store.flush();
	expect(JSON.parse(await readFile(store.path, "utf8")).providers.deepseek).toEqual({
		modelOverrides: { [modelId]: { maxTokens: 4096 } },
	});
	model.reset();
	await store.flush();
	// An entry that customizes nothing is removed instead of lingering as `"deepseek": {}`.
	expect(JSON.parse(await readFile(store.path, "utf8")).providers.deepseek).toBeUndefined();
	expect(model.read()).toEqual(catalog);
});
