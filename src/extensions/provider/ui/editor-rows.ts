/** Left-column row data, ordering, and selection math for the provider editor. */

import { builtinModelFields, type EffectiveCatalog } from "../catalog.ts";
import type { DraftModelHandle, ProviderView } from "../editing.ts";

export interface LeftRowLabel {
	text: string;
	note?: string;
	dim?: boolean;
}

interface LeftRowBase {
	readonly key: string;
	readonly middleTruncate?: boolean;
	label(): LeftRowLabel;
	/** The right column's base pane title when it differs from the label. */
	title?(): string;
	readonly actionVerb?: string;
	readonly removeVerb?: string;
}

export type LeftRow =
	| (LeftRowBase & { kind: "authentication" | "fetch" | "builtinModels" | "addModel" | "removeProvider" })
	| (LeftRowBase & { kind: "model"; modelId: string })
	| (LeftRowBase & { kind: "override"; modelId: string; orphan?: boolean })
	| (LeftRowBase & { kind: "draft"; draft: DraftModelHandle });

export type LeftItem = LeftRow | { readonly section: string };

export function isRow(item: LeftItem | undefined): item is LeftRow {
	return item !== undefined && !("section" in item);
}

export const modelKey = (modelId: string) => `model:${modelId}`;

interface LeftRowsInput {
	providerId: string;
	builtin: boolean;
	store: ProviderView;
	catalog: EffectiveCatalog;
	draft: DraftModelHandle | undefined;
	fetchStatus: () => string | undefined;
	isCurrentModel: (modelId: string) => boolean;
	removal: { label: string; verb: string };
}

/** Build row identity and presentation only; the screen owns panes and actions. */
export function buildLeftItems(input: LeftRowsInput): LeftItem[] {
	const { store, providerId, builtin, catalog } = input;
	const catalogIds = builtin ? catalog.ids(providerId) : [];
	const items: LeftItem[] = [
		{ section: "SETUP" },
		{ kind: "authentication", key: "authentication", label: () => ({ text: "Authentication" }) },
	];
	if (!builtin) {
		items.push({
			kind: "fetch",
			key: "fetch",
			label: () => ({ text: "Fetch models", note: input.fetchStatus() }),
			actionVerb: "fetch",
		});
	}

	const models = store.getModels(providerId);
	items.push({ section: builtin || models.length > 0 || input.draft ? "MODELS" : "MODELS · none yet" });
	for (const model of models) {
		const modelId = model.id;
		items.push({
			kind: "model",
			key: modelKey(modelId),
			modelId,
			middleTruncate: true,
			label: () => {
				const current = store.getModel(providerId, modelId);
				const origin = catalogIds.includes(modelId) ? "replaced" : "custom";
				const notes = [builtin ? origin : "", input.isCurrentModel(modelId) ? "in use" : ""].filter(Boolean);
				return {
					text: current ? (current.name ?? current.id) : modelId,
					note: notes.length > 0 ? `· ${notes.join(" · ")}` : undefined,
				};
			},
			removeVerb: "delete",
		});
	}

	if (builtin) {
		const overrides = store.getProvider(providerId)?.modelOverrides ?? {};
		const known = new Set(catalogIds);
		const modeled = new Set(models.map((model) => model.id));
		for (const modelId of catalogIds) {
			if (Object.hasOwn(overrides, modelId)) items.push(overrideRow(input, modelId, false));
		}
		for (const modelId of Object.keys(overrides)) {
			if (!known.has(modelId) && !modeled.has(modelId)) items.push(overrideRow(input, modelId, true));
		}
		items.push({
			kind: "builtinModels",
			key: "builtinModels",
			label: () => ({ text: "Built-in models", note: `· ${catalogIds.length}` }),
		});
	}

	if (input.draft) {
		const draft = input.draft;
		items.push({
			kind: "draft",
			key: "draft",
			draft,
			middleTruncate: true,
			label: () => {
				const { name, id } = draft.read();
				return { text: name ?? id ?? "New model", note: "· draft", dim: !name && !id };
			},
			title: () => "New model",
		});
	}
	items.push(
		{ section: "MANAGE" },
		{
			kind: "addModel",
			key: "addModel",
			label: () => ({ text: "+ Add model" }),
			title: () => "Add model",
			actionVerb: "create",
		},
		{
			kind: "removeProvider",
			key: "removeProvider",
			label: () => ({ text: input.removal.label }),
			actionVerb: input.removal.verb,
		},
	);
	return items;
}

function overrideRow(input: LeftRowsInput, modelId: string, orphan: boolean): LeftRow & { kind: "override" } {
	const { store, providerId, catalog } = input;
	return {
		kind: "override",
		key: `override:${modelId}`,
		modelId,
		orphan,
		middleTruncate: true,
		label: () => {
			if (orphan) return { text: modelId, note: "· not in catalog", dim: true };
			const own = store.getProvider(providerId)?.modelOverrides?.[modelId];
			return {
				text: builtinModelFields(providerId, modelId, own, catalog.model(providerId, modelId))?.name ?? modelId,
			};
		},
		removeVerb: "reset",
	};
}

export function findRow(items: readonly LeftItem[], key: string | undefined): number {
	return items.findIndex((item) => isRow(item) && item.key === key);
}

export function selectableIndex(items: readonly LeftItem[], start: number): number {
	const index = items.findIndex((item, i) => i >= start && isRow(item));
	return index >= 0 ? index : items.findIndex(isRow);
}

export function movedRowIndex(items: readonly LeftItem[], current: number, delta: number): number {
	const selectable = items.map((item, index) => ({ item, index })).filter((entry) => isRow(entry.item));
	if (selectable.length === 0) return current;
	const position = selectable.findIndex((entry) => entry.index === current);
	return selectable[(position + delta + selectable.length) % selectable.length]!.index;
}

export function removalRowIndex(items: readonly LeftItem[], current: number): number {
	let index = Math.min(current, items.length - 1);
	while (index > 0 && !isRow(items[index])) index--;
	return isRow(items[index]) ? index : selectableIndex(items, 0);
}
