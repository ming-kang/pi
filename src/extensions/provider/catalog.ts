/**
 * Built-in model catalog index and reference matching for Use built-in data.
 *
 * The index is built lazily on first use from pi-ai's raw builtin catalog
 * (never from the runtime's user-modified getAll()). Matching is grouped by
 * exact id, normalized id, then fuzzy match; ties prefer the current API.
 */

import type { Api, Model } from "@earendil-works/pi-ai";
import { type BuiltinProvider, getBuiltinModels, getBuiltinProviders } from "@earendil-works/pi-ai/providers/all";
import { fuzzyFilter } from "@earendil-works/pi-tui";
import type { ModelsJsonModelOverride } from "../../core/model-config.ts";
import { applyModelOverride } from "../../core/provider-composer.ts";
import type { ChatModelEntry } from "./configuration.ts";
import { MAX_CANDIDATES, plural } from "./constants.ts";

export interface CatalogEntry {
	providerId: string;
	model: Model<Api>;
}

let indexCache: readonly CatalogEntry[] | undefined;

export function builtinCatalogIndex(): readonly CatalogEntry[] {
	if (indexCache) return indexCache;
	const entries: CatalogEntry[] = [];
	for (const providerId of getBuiltinProviders()) {
		for (const model of getBuiltinModels(providerId)) entries.push({ providerId, model });
	}
	indexCache = entries;
	return entries;
}

export function builtinProviderIds(): readonly string[] {
	return getBuiltinProviders();
}

/** True when models.json with this provider id overlays a built-in catalog. */
export function isBuiltinProviderId(providerId: string): providerId is BuiltinProvider {
	return (getBuiltinProviders() as readonly string[]).includes(providerId);
}

/** Runtime catalog lookup for a provider: the effective chat models before user composition. */
export type CatalogResolver = (providerId: string) => readonly Model<Api>[];

/**
 * Effective catalogs as the runtime sees them: bundled models merged with the
 * refreshed remote overlay (or a personalized replacement), before models.json
 * composition. The bundled catalog stands in when the runtime has none yet
 * (e.g. radius before its first refresh), and callers re-read after a refresh
 * via invalidate(), so the editor never lags the /model selector.
 */
export class EffectiveCatalog {
	private readonly cache = new Map<string, readonly Model<Api>[]>();
	private indexCache: readonly CatalogEntry[] | undefined;
	private readonly resolve: CatalogResolver;

	constructor(resolve: CatalogResolver) {
		this.resolve = resolve;
	}

	models(providerId: string): readonly Model<Api>[] {
		if (!isBuiltinProviderId(providerId)) return [];
		const hit = this.cache.get(providerId);
		if (hit) return hit;
		const resolved = this.resolve(providerId);
		const models = resolved.length > 0 ? resolved : getBuiltinModels(providerId);
		this.cache.set(providerId, models);
		return models;
	}

	model(providerId: string, modelId: string): Model<Api> | undefined {
		return this.models(providerId).find((model) => model.id === modelId);
	}

	ids(providerId: string): readonly string[] {
		return this.models(providerId).map((model) => model.id);
	}

	/** Every built-in provider's effective catalog, for cross-provider matching. */
	index(): readonly CatalogEntry[] {
		if (!this.indexCache) {
			const entries: CatalogEntry[] = [];
			for (const providerId of builtinProviderIds()) {
				for (const model of this.models(providerId)) entries.push({ providerId, model });
			}
			this.indexCache = entries;
		}
		return this.indexCache;
	}

	invalidate(providerId?: string): void {
		if (providerId === undefined) this.cache.clear();
		else this.cache.delete(providerId);
		this.indexCache = undefined;
	}
}

/** True when the model ships in the bundled catalog (vs arriving via the remote overlay). */
export function hasBundledModel(providerId: string, modelId: string): boolean {
	return isBuiltinProviderId(providerId) && getBuiltinModels(providerId).some((model) => model.id === modelId);
}

/**
 * Builtin fallback api/baseUrl for a custom model, mirroring the runtime's
 * findModelDefaults order: same id, then same api, then any openai-completions
 * model, then the first catalog entry.
 */
export function builtinDefaults(
	providerId: string,
	modelId?: string,
	api?: string,
	models?: readonly Model<Api>[],
): { api?: string; baseUrl?: string } {
	const resolved = models ?? (isBuiltinProviderId(providerId) ? getBuiltinModels(providerId) : []);
	if (resolved.length === 0) return {};
	const found =
		(modelId ? resolved.find((model) => model.id === modelId) : undefined) ??
		(api ? resolved.find((model) => model.api === api) : undefined) ??
		resolved.find((model) => model.api === "openai-completions") ??
		resolved[0];
	return { api: found!.api, baseUrl: found!.baseUrl };
}

/** Case-insensitive, separator-tolerant comparison key; keeps version/date/thinking variants. */
function normalizeId(id: string): string {
	const basename = id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id;
	return basename
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

export type MatchTier = "exact" | "normalized" | "fuzzy";

export interface CatalogMatch {
	entry: CatalogEntry;
	tier: MatchTier;
}

function sortTier(matches: CatalogMatch[], preferredApi: string | undefined): CatalogMatch[] {
	return matches.sort((a, b) => {
		if (preferredApi) {
			const aPreferred = a.entry.model.api === preferredApi ? 0 : 1;
			const bPreferred = b.entry.model.api === preferredApi ? 0 : 1;
			if (aPreferred !== bPreferred) return aPreferred - bPreferred;
		}
		return a.entry.model.id.localeCompare(b.entry.model.id);
	});
}

/** Grouped reference candidates for a query id; at most `max` entries, best first. */
export function matchBuiltinModels(
	query: string,
	preferredApi?: string,
	max: number = MAX_CANDIDATES,
	index: readonly CatalogEntry[] = builtinCatalogIndex(),
): CatalogMatch[] {
	const trimmed = query.trim();
	if (!trimmed) return [];
	const normalizedQuery = normalizeId(trimmed);
	const exact: CatalogMatch[] = [];
	const normalized: CatalogMatch[] = [];
	const consumed = new Set<CatalogEntry>();
	for (const entry of index) {
		if (entry.model.id === trimmed) {
			exact.push({ entry, tier: "exact" });
			consumed.add(entry);
		} else if (normalizeId(entry.model.id) === normalizedQuery) {
			normalized.push({ entry, tier: "normalized" });
			consumed.add(entry);
		}
	}
	const remaining = sortTier(
		index.filter((entry) => !consumed.has(entry)).map((entry) => ({ entry, tier: "fuzzy" })),
		preferredApi,
	);
	const fuzzy: CatalogMatch[] = fuzzyFilter(
		remaining,
		trimmed,
		({ entry }) => `${entry.model.id} ${entry.model.name} ${entry.providerId}`,
	);
	return [...sortTier(exact, preferredApi), ...sortTier(normalized, preferredApi), ...fuzzy].slice(0, max);
}

export type ReferenceField =
	| "name"
	| "reasoning"
	| "input"
	| "contextWindow"
	| "maxTokens"
	| "thinkingLevelMap"
	| "compat"
	| "cost";

export interface FieldPatch {
	path: readonly string[];
	value: unknown;
}

export interface FieldChange {
	/** Exact writes represented by this preview; empty for view-only fields. */
	patches: readonly FieldPatch[];
	field: ReferenceField;
	/** Pre-selected per the completion rules (unset scalar fields are checked; map/compat/cost never are). */
	checked: boolean;
	/** False = cross-API map/compat: view-only, cannot be applied. */
	applicable: boolean;
	/** Left side of the preview, e.g. `not set (falls back to id)`. */
	currentText: string;
	/** Right side of the preview, e.g. the reference value. */
	referenceText: string;
	/** Extra detail lines for the expandable view (thinking map entries, compat keys, cost rates). */
	referenceDetails?: string[];
	/** Reference carries tiers; applying cost keeps current tiers and never imports reference tiers. */
	referenceHasTiers?: boolean;
}

const DEFAULT_CONTEXT_WINDOW = 128000;
const DEFAULT_MAX_TOKENS = 16384;

/** The four $/M rates as the model page lists them: input / output / cacheRead / cacheWrite. */
function formatCostRates(cost: { input: number; output: number; cacheRead: number; cacheWrite: number }): string {
	return [cost.input, cost.output, cost.cacheRead, cost.cacheWrite].join(" / ");
}

/**
 * Compute the per-field change list for applying `reference` onto `current`.
 * Only fields the reference actually has appear; an absent map/compat on the
 * reference never implies clearing the current value.
 */
export function computeFieldChanges(
	current: Partial<ChatModelEntry> & { id?: string },
	reference: Model<Api>,
	effectiveApi: string | undefined,
): FieldChange[] {
	const changes: FieldChange[] = [];
	const unset = (key: keyof ChatModelEntry) => current[key] === undefined;

	changes.push({
		field: "name",
		patches: [{ path: ["name"], value: reference.name }],
		checked: unset("name") && reference.name !== reference.id,
		applicable: true,
		currentText: current.name ?? `not set (falls back to id${current.id ? ` "${current.id}"` : ""})`,
		referenceText: reference.name,
	});
	changes.push({
		field: "reasoning",
		patches: [{ path: ["reasoning"], value: reference.reasoning }],
		checked: unset("reasoning") && reference.reasoning === true,
		applicable: true,
		currentText: current.reasoning === undefined ? "false (default)" : String(current.reasoning),
		referenceText: String(reference.reasoning),
	});
	changes.push({
		field: "input",
		patches: [{ path: ["input"], value: reference.input }],
		checked: unset("input"),
		applicable: true,
		currentText: current.input ? current.input.join(", ") : "text (default)",
		referenceText: reference.input.join(", "),
	});
	changes.push({
		field: "contextWindow",
		patches: [{ path: ["contextWindow"], value: reference.contextWindow }],
		checked: unset("contextWindow"),
		applicable: true,
		currentText:
			current.contextWindow === undefined ? `${DEFAULT_CONTEXT_WINDOW} (default)` : String(current.contextWindow),
		referenceText: String(reference.contextWindow),
	});
	changes.push({
		field: "maxTokens",
		patches: [{ path: ["maxTokens"], value: reference.maxTokens }],
		checked: unset("maxTokens"),
		applicable: true,
		currentText: current.maxTokens === undefined ? `${DEFAULT_MAX_TOKENS} (default)` : String(current.maxTokens),
		referenceText: String(reference.maxTokens),
	});

	const sameApi = effectiveApi !== undefined && reference.api === effectiveApi;
	if (reference.thinkingLevelMap && Object.keys(reference.thinkingLevelMap).length > 0) {
		const details = Object.entries(reference.thinkingLevelMap).map(
			([level, target]) => `${level}: ${target === null ? "null (hidden)" : target}`,
		);
		changes.push({
			field: "thinkingLevelMap",
			patches: sameApi
				? Object.entries(reference.thinkingLevelMap).map(([level, value]) => ({
						path: ["thinkingLevelMap", level],
						value,
					}))
				: [],
			checked: false,
			applicable: sameApi,
			currentText: current.thinkingLevelMap
				? `${Object.keys(current.thinkingLevelMap).length} ${plural(Object.keys(current.thinkingLevelMap).length, "level")}`
				: "not set",
			// Cross-api maps are view-only; the preview pane annotates that.
			referenceText: `${details.length} ${plural(details.length, "level")}`,
			referenceDetails: details,
		});
	}
	if (reference.compat && Object.keys(reference.compat).length > 0) {
		const patches: FieldPatch[] = [];
		if (sameApi) {
			for (const [key, value] of Object.entries(reference.compat)) {
				if (
					["chatTemplateKwargs", "chatTemplateArgs", "openRouterRouting", "vercelGatewayRouting"].includes(key) &&
					value !== null &&
					typeof value === "object" &&
					!Array.isArray(value)
				) {
					for (const [entry, item] of Object.entries(value))
						patches.push({ path: ["compat", key, entry], value: item });
				} else patches.push({ path: ["compat", key], value });
			}
		}
		const details = Object.entries(reference.compat).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
		changes.push({
			field: "compat",
			patches,
			checked: false,
			applicable: sameApi,
			currentText: current.compat
				? `${Object.keys(current.compat).length} ${plural(Object.keys(current.compat).length, "entry")}`
				: "not set",
			referenceText: `${details.length} ${plural(details.length, "entry")}`,
			referenceDetails: details,
		});
	}
	if (reference.cost) {
		const { input, output, cacheRead, cacheWrite } = reference.cost;
		const rates = { input, output, cacheRead, cacheWrite };
		changes.push({
			field: "cost",
			patches: current.cost
				? Object.entries(rates).map(([rate, value]) => ({ path: ["cost", rate], value }))
				: [{ path: ["cost"], value: rates }],
			checked: false,
			applicable: true,
			currentText: current.cost ? formatCostRates(current.cost) : "not set",
			referenceText: formatCostRates(reference.cost),
			referenceDetails: [
				`input: $${reference.cost.input} / M tokens`,
				`output: $${reference.cost.output} / M tokens`,
				`cacheRead: $${reference.cost.cacheRead} / M tokens`,
				`cacheWrite: $${reference.cost.cacheWrite} / M tokens`,
			],
			referenceHasTiers: Array.isArray(reference.cost.tiers) && reference.cost.tiers.length > 0,
		});
	}
	return changes;
}

/** Built-in catalog model ids for a provider, in catalog order; empty for custom providers. */
export function builtinModelIds(providerId: string): string[] {
	return isBuiltinProviderId(providerId) ? getBuiltinModels(providerId).map((model) => model.id) : [];
}

/**
 * The catalog model as models.json fields, optionally with a `modelOverrides`
 * entry applied through the runtime's own merge. `catalogModel` supplies the
 * effective runtime catalog entry when the model is not in the bundled one
 * (it arrived via the remote overlay). Undefined when neither knows the id.
 */
export function builtinModelFields(
	providerId: string,
	modelId: string,
	override: ModelsJsonModelOverride = {},
	catalogModel?: Model<Api>,
): ChatModelEntry | undefined {
	const catalog =
		catalogModel ??
		(isBuiltinProviderId(providerId)
			? getBuiltinModels(providerId).find((entry) => entry.id === modelId)
			: undefined);
	if (!catalog) return undefined;
	const model = applyModelOverride(catalog, override);
	return structuredClone({
		id: model.id,
		name: model.name,
		api: model.api,
		baseUrl: model.baseUrl,
		reasoning: model.reasoning,
		thinkingLevelMap: model.thinkingLevelMap,
		input: model.input,
		cost: model.cost,
		contextWindow: model.contextWindow,
		maxTokens: model.maxTokens,
		compat: model.compat,
		headers: model.headers,
		inputLimits: model.inputLimits,
		promptCache: model.promptCache,
		samplingParams: model.samplingParams,
		samplingParamsByThinkingLevel: model.samplingParamsByThinkingLevel,
	}) as ChatModelEntry;
}
