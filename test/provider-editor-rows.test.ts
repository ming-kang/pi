import { describe, expect, it } from "vitest";
import type { ModelsJsonProvider } from "../src/core/model-config.ts";
import { EffectiveCatalog } from "../src/extensions/provider/catalog.ts";
import type { ChatModelEntry } from "../src/extensions/provider/configuration.ts";
import type { DraftModelHandle } from "../src/extensions/provider/editing.ts";
import {
	buildLeftItems,
	isRow,
	movedRowIndex,
	removalRowIndex,
	selectableIndex,
} from "../src/extensions/provider/ui/editor-rows.ts";

function customRows() {
	const models: ChatModelEntry[] = [{ id: "model", name: "Before" }];
	const provider: ModelsJsonProvider = { models };
	const draftValues: Partial<ChatModelEntry> = {};
	const draft: DraftModelHandle = {
		kind: "draft",
		read: () => draftValues,
		own: () => draftValues,
		base: () => undefined,
		setField: () => {},
	};
	let fetchStatus: string | undefined;
	const items = buildLeftItems({
		providerId: "custom",
		builtin: false,
		store: {
			getProvider: () => provider,
			getModels: () => models,
			getModel: (_providerId, modelId) => models.find((model) => model.id === modelId),
		},
		catalog: new EffectiveCatalog(() => []),
		draft,
		fetchStatus: () => fetchStatus,
		isCurrentModel: () => false,
		removal: { label: "Delete provider", verb: "delete" },
	});
	return {
		items,
		models,
		draftValues,
		setFetchStatus: (status: string | undefined) => {
			fetchStatus = status;
		},
	};
}

describe("provider editor rows", () => {
	it("keeps model, draft, and fetch labels live without rebuilding rows", () => {
		const { items, models, draftValues, setFetchStatus } = customRows();
		const rows = items.filter(isRow);
		const model = rows.find((row) => row.kind === "model");
		const draft = rows.find((row) => row.kind === "draft");
		const fetch = rows.find((row) => row.kind === "fetch");
		expect(model?.label().text).toBe("Before");
		expect(draft?.label()).toEqual({ text: "New model", note: "· draft", dim: true });
		expect(fetch?.label().note).toBeUndefined();

		models[0]!.name = "After";
		draftValues.name = "Draft name";
		setFetchStatus("· 2 imported");
		expect(model?.label().text).toBe("After");
		expect(draft?.label()).toEqual({ text: "Draft name", note: "· draft", dim: false });
		expect(fetch?.label().note).toBe("· 2 imported");
	});

	it("moves across sections and wraps without losing the removal landing behavior", () => {
		const { items } = customRows();
		const authentication = selectableIndex(items, 0);
		const fetch = movedRowIndex(items, authentication, 1);
		const model = movedRowIndex(items, fetch, 1);
		const draft = movedRowIndex(items, model, 1);
		const add = movedRowIndex(items, draft, 1);
		const remove = movedRowIndex(items, add, 1);
		expect(movedRowIndex(items, remove, 1)).toBe(authentication);
		expect(movedRowIndex(items, authentication, -1)).toBe(remove);

		const withoutModel = items.filter((item) => !isRow(item) || item.kind !== "model");
		expect(removalRowIndex(withoutModel, model)).toBe(draft - 1);
		expect(removalRowIndex(items, draft)).toBe(draft);
	});
});
