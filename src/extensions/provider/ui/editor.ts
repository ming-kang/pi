/**
 * Two-pane provider editor.
 *
 * Left column groups connection, models, and management actions. The right
 * column hosts the selected item's field pane and sub-pane stack. Both columns
 * scroll inside a fixed-height frame; below the wide-layout threshold, only
 * the focused column is shown. Typing on a value row overwrites, Enter tweaks
 * or enters, ←/→ switch panes, and Esc cancels/pops/backs out.
 */

import "../keybindings.ts";
import type { Component, Focusable, TUI } from "@earendil-works/pi-tui";
import type { KeybindingsManager } from "../../../core/keybindings.ts";
import type { ModelRuntime } from "../../../core/model-runtime.ts";
import type { Theme } from "../../../modes/interactive/theme/theme.ts";
import { type EffectiveCatalog, isBuiltinProviderId } from "../catalog.ts";
import { effectiveModelSettings, hasProviderSettings } from "../configuration.ts";
import { fetchProviderModels, importProviderModels } from "../connection.ts";
import { API_TYPES } from "../constants.ts";
import { type DraftModelHandle, ProviderEdits } from "../editing.ts";
import type { RefreshCoordinator } from "../refresh.ts";
import type { ModelsJsonStore } from "../store.ts";
import { BuiltinModelsPane } from "./builtin-models.ts";
import { CatalogController } from "./catalog-controller.ts";
import type { CredentialRuntime } from "./credential.ts";
import { ConfirmPane, InfoPane } from "./dialogs.ts";
import { renderEditorFrame } from "./editor-frame.ts";
import {
	buildLeftItems,
	findRow,
	isRow,
	type LeftItem,
	type LeftRow,
	modelKey,
	movedRowIndex,
	removalRowIndex,
	selectableIndex,
} from "./editor-rows.ts";
import { FetchModelsPane } from "./fetch-models.ts";
import { ModelFieldsPane } from "./model-fields.ts";
import type { EditorHost, EditorPane } from "./pane.ts";
import { AuthenticationPane, createProviderApiPane, type SetupOutcome } from "./provider-fields.ts";
import { frameBodyRows } from "./value-row.ts";

export interface ProviderEditorOptions {
	store: ModelsJsonStore;
	refresher: RefreshCoordinator;
	providerId: string;
	/** Session model at /provider open time; protects it and its provider from delete/rename. */
	currentModel?: { provider: string; id: string };
	runtime: CredentialRuntime & Pick<ModelRuntime, "getAuth" | "getCatalogModels">;
	notify: (message: string, type: "info" | "warning" | "error") => void;
}

export type ProviderEditorResult = "back" | "deleted";

/** Removing a custom provider deletes its definition; removing a built-in's entry only resets it. */
const REMOVAL = {
	custom: {
		label: "Delete provider",
		verb: "delete",
		confirm: (id: string) => `Delete provider "${id}" from models.json? Stored credentials in auth.json are kept.`,
		info: ["Press Enter to delete this provider from models.json."],
	},
	builtin: {
		label: "Reset provider",
		verb: "reset",
		confirm: (id: string) => `Remove ${id} from models.json? Built-in models and credentials stay.`,
		info: [
			"Press Enter to remove this provider's models.json entry.",
			"Built-in models, endpoints, and stored credentials stay.",
		],
	},
} as const;

export class ProviderEditorScreen implements Component, Focusable {
	private readonly tui: TUI;
	private readonly theme: Theme;
	private readonly keybindings: KeybindingsManager;
	private readonly done: (result: ProviderEditorResult) => void;
	private readonly options: ProviderEditorOptions;
	private readonly host: EditorHost;

	private leftItems: LeftItem[] = [];
	private leftIndex = 0;
	private focusPane: "left" | "right" = "left";
	private stack: EditorPane[] = [];
	private draft: DraftModelHandle | undefined;
	private readonly edits: ProviderEdits;
	private fetchStatus: string | undefined;
	/** Built-in providers list the catalog behind Built-in models; custom ones discover through Fetch models. */
	private readonly builtin: boolean;
	private readonly catalogController: CatalogController;
	/** Live effective catalogs (remote overlay included), re-read after a catalog refresh. */
	private readonly catalog: EffectiveCatalog;
	private readonly removal: (typeof REMOVAL)[keyof typeof REMOVAL];
	private disposed = false;
	private _focused = false;
	/** Stack depth to hand focus back to the left column at: a confirm opened from there returns there. */
	private returnLeftAt: number | undefined;
	private cache: { width: number; rows: number; lines: string[] } | undefined;

	constructor(
		tui: TUI,
		theme: Theme,
		keybindings: KeybindingsManager,
		done: (result: ProviderEditorResult) => void,
		options: ProviderEditorOptions,
	) {
		this.tui = tui;
		this.theme = theme;
		this.keybindings = keybindings;
		this.done = done;
		this.options = options;
		this.builtin = isBuiltinProviderId(options.providerId);
		this.catalogController = new CatalogController({
			providerId: options.providerId,
			store: options.store,
			refresher: options.refresher,
			resolve: (providerId) => options.runtime.getCatalogModels?.(providerId) ?? [],
			notify: options.notify,
			sync: () => this.syncFromStore(),
			repaint: () => this.refresh(),
		});
		this.catalog = this.catalogController.catalog;
		this.removal = REMOVAL[this.builtin ? "builtin" : "custom"];
		this.edits = new ProviderEdits(
			options.store,
			options.providerId,
			options.refresher,
			() => this.refresh(),
			(providerId) => this.catalog.models(providerId),
		);
		this.host = this.createHost();
		this.rebuildLeftItems();
		this.leftIndex = selectableIndex(this.leftItems, 0);
		this.resetRightStack();
		const fresh = !this.builtin && options.store.isDraftProvider(options.providerId);
		if (fresh && Object.keys(options.store.getProvider(options.providerId) ?? {}).length === 0) this.startSetup();
		// A built-in opens with a quiet catalog check: the runtime usually answers
		// from its freshness window alone, and anything newer lands in place.
		if (this.builtin) void this.catalogController.refresh(false);
	}

	/**
	 * Every new provider starts the same way: the API picker, then baseUrl, then
	 * apiKey, then the endpoint's model list, so one pass ends on models to import.
	 */
	private startSetup(): void {
		for (const pane of this.stack) pane.dispose?.();
		const auth = new AuthenticationPane(this.host, this.options.runtime);
		this.focusPane = "right";
		const picker = createProviderApiPane(this.host, API_TYPES[0], () =>
			auth.beginSetup((outcome) => this.fetchAfterSetup(outcome)),
		);
		this.stack = [auth, picker];
	}

	/**
	 * A key entered with Enter carries on into the request. Esc on apiKey only
	 * lands on Fetch models, one Enter away: a cancel key should not send one.
	 */
	private fetchAfterSetup(outcome: SetupOutcome): void {
		if (this.disposed || !this.select("fetch")) return;
		this.resetRightStack();
		const row = this.selectedRow();
		if (outcome === "entered" && row?.actionVerb) this.runAction(row);
		else this.focusRight();
	}

	// ------------------------------------------------------------------
	// Component / Focusable
	// ------------------------------------------------------------------

	get focused(): boolean {
		return this._focused;
	}

	set focused(value: boolean) {
		this._focused = value;
		this.topPane()?.setFocused(value && this.focusPane === "right");
	}

	invalidate(): void {
		this.cache = undefined;
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.catalogController.dispose();
		for (const pane of this.stack) pane.dispose?.();
		this.stack = [];
		// A draft not worth writing (an untouched built-in, or a new provider holding only
		// an API type or name) was never saved; leaving the editor drops it.
		const { store, providerId } = this.options;
		if (!hasProviderSettings(providerId, store.getProvider(providerId))) store.discardProviderDraft(providerId);
	}

	/** Body height both columns scroll inside; it follows the terminal height, never the content. */
	private bodyRows(): number {
		return frameBodyRows(this.tui);
	}

	render(width: number): string[] {
		const rows = this.bodyRows();
		if (this.cache && this.cache.width === width && this.cache.rows === rows) return this.cache.lines;
		const store = this.options.store;
		const lines = renderEditorFrame(
			{
				theme: this.theme,
				keybindings: this.keybindings,
				providerId: this.options.providerId,
				bodyRows: rows,
				leftItems: this.leftItems,
				leftIndex: this.leftIndex,
				focusPane: this.focusPane,
				selectedRow: this.selectedRow(),
				stack: this.stack,
				save: {
					writing: store.writableCount > 0,
					saved: this.edits.edited && store.pendingCount === 0,
					saveFailed: store.saveFailed,
				},
			},
			width,
		);
		this.cache = { width, rows, lines };
		return lines;
	}

	handleInput(data: string): void {
		if (this.focusPane === "right") {
			const pane = this.topPane();
			if (pane && !pane.isEditing?.() && this.keybindings.matches(data, "app.provider.switchPaneLeft")) {
				pane.setFocused(false);
				this.focusPane = "left";
				this.refresh();
				return;
			}
			pane?.handleInput(data);
			return;
		}
		const kb = this.keybindings;
		if (kb.matches(data, "tui.select.up")) {
			this.moveLeft(-1);
			return;
		}
		if (kb.matches(data, "tui.select.down")) {
			this.moveLeft(1);
			return;
		}
		if (kb.matches(data, "app.provider.switchPaneRight")) {
			this.activateLeftItem("inspect");
			return;
		}
		if (kb.matches(data, "tui.select.confirm")) {
			this.activateLeftItem("activate");
			return;
		}
		if (kb.matches(data, "app.provider.removeEntry")) {
			const row = this.selectedRow();
			if (row?.removeVerb) this.runRemove(row);
			return;
		}
		if (kb.matches(data, "tui.select.cancel")) this.done("back");
	}

	/**
	 * Rebuild from the store view after a save merged external changes.
	 * `selectKey` names the row to keep selected, e.g. a renamed model's new key.
	 */
	syncFromStore(selectKey = this.selectedRow()?.key): void {
		if (this.disposed || this.edits.renaming) return;
		this.rebuildLeftItems();
		if (!this.select(selectKey)) {
			// The selected row vanished (its model was removed or reset elsewhere): land nearby, rebuild the right column.
			this.leftIndex = selectableIndex(this.leftItems, Math.min(this.leftIndex, this.leftItems.length - 1));
			this.resetRightStack();
		}
		this.refresh();
	}

	// ------------------------------------------------------------------
	// Left column
	// ------------------------------------------------------------------

	private rebuildLeftItems(): void {
		this.leftItems = buildLeftItems({
			providerId: this.options.providerId,
			builtin: this.builtin,
			store: this.options.store,
			catalog: this.catalog,
			draft: this.draft,
			fetchStatus: () => this.fetchStatus,
			isCurrentModel: (modelId) => this.host.isCurrentModel(modelId),
			removal: this.removal,
		});
	}

	private createPane(row: LeftRow | undefined): EditorPane {
		switch (row?.kind) {
			case "authentication":
				return new AuthenticationPane(this.host, this.options.runtime);
			case "fetch":
				return new FetchModelsPane(this.host);
			case "model":
				return new ModelFieldsPane(
					this.host,
					this.edits.model(row.modelId, (oldId, newId) => {
						// Follow the rename only when the selection still sits on the model.
						const follow = this.selectedRow()?.key === modelKey(oldId);
						this.syncFromStore(follow ? modelKey(newId) : undefined);
					}),
				);
			case "override":
				return new ModelFieldsPane(this.host, this.edits.override(row.modelId));
			case "builtinModels":
				return new BuiltinModelsPane(this.host);
			case "draft":
				return new ModelFieldsPane(this.host, row.draft);
			case "addModel":
				return new InfoPane(
					this.host,
					[
						"Press Enter to create a model.",
						"The draft is saved once its id is set.",
						"Esc on the draft discards it.",
					],
					() => this.runAction(row),
				);
			case "removeProvider":
				return new InfoPane(this.host, [...this.removal.info], () => this.runAction(row));
			default:
				return new InfoPane(this.host, []);
		}
	}

	private runAction(row: LeftRow): void {
		switch (row.kind) {
			case "fetch": {
				const pane = this.topPane();
				if (pane instanceof FetchModelsPane) pane.start();
				this.focusRight();
				return;
			}
			case "addModel":
				this.addModel();
				return;
			case "removeProvider":
				this.removeProvider();
		}
	}

	private runRemove(row: LeftRow): void {
		if (row.kind === "model") this.removeModel(row.modelId);
		else if (row.kind === "override") this.resetOverride(row.modelId);
	}

	private selectedRow(): LeftRow | undefined {
		const item = this.leftItems[this.leftIndex];
		return isRow(item) ? item : undefined;
	}

	/** Select the row with `key`; false when no row has it. */
	private select(key: string | undefined): boolean {
		const index = findRow(this.leftItems, key);
		if (index >= 0) this.leftIndex = index;
		return index >= 0;
	}

	private moveLeft(delta: number): void {
		const next = movedRowIndex(this.leftItems, this.leftIndex, delta);
		if (next === this.leftIndex) return;
		this.leftIndex = next;
		// Moving the left selection replaces the right column (cancels fetch/edit state).
		this.resetRightStack();
		this.refresh();
	}

	/**
	 * Enter runs the row's action; → only focuses its pane. Action rows therefore
	 * never fire from a focus move, matching their InfoPane's "Press Enter".
	 */
	private activateLeftItem(via: "activate" | "inspect"): void {
		const row = this.selectedRow();
		if (via === "activate" && row?.actionVerb) this.runAction(row);
		else if (row) this.focusRight();
	}

	private focusRight(): void {
		this.focusPane = "right";
		this.topPane()?.setFocused(this._focused);
		this.refresh();
	}

	private addModel(): void {
		if (!this.draft) {
			this.draft = this.edits.draft();
			this.rebuildLeftItems();
		}
		this.select("draft");
		this.resetRightStack();
		this.focusRight();
		const pane = this.topPane();
		if (pane instanceof ModelFieldsPane && !this.draft.read().id) pane.startEditingId();
	}

	/** Delete a models.json model behind a confirm; the session's model is refused. */
	private removeModel(modelId: string): void {
		if (this.host.isCurrentModel(modelId)) {
			this.host.notify("The current model cannot be deleted; switch models with /model first.", "error");
			return;
		}
		this.host.confirm(`Delete model "${modelId}" from ${this.options.providerId}?`, "Delete model", () => {
			this.edits.removeModel(modelId);
			this.landAfterRemoval();
		});
	}

	/** Drop a catalog model's whole modelOverrides entry behind a confirm. */
	private resetOverride(modelId: string): void {
		this.host.confirm(
			`Remove every override of "${modelId}"? The built-in values return.`,
			"Reset to built-in",
			() => {
				this.edits.override(modelId).reset();
				this.landAfterRemoval();
			},
		);
	}

	/** A model row just went away: rebuild, land on the row that took its place, and return to navigation. */
	private landAfterRemoval(): void {
		this.rebuildLeftItems();
		this.leftIndex = removalRowIndex(this.leftItems, this.leftIndex);
		this.focusPane = "left";
		this.resetRightStack();
		this.refresh();
	}

	private removeProvider(): void {
		const { store, providerId, currentModel: current } = this.options;
		// Resetting a built-in provider keeps its catalog models; only models.json-defined ones disappear.
		const currentLost =
			current?.provider === providerId && (!this.builtin || store.getModel(providerId, current.id) !== undefined);
		if (currentLost) {
			this.host.notify(
				`The current model is defined here, so the provider cannot be ${this.removal.verb}; switch models with /model first.`,
				"error",
			);
			return;
		}
		if (this.builtin && Object.keys(store.getProvider(providerId) ?? {}).length === 0) {
			this.host.notify(`${providerId} has no customizations to reset.`, "info");
			return;
		}
		this.host.confirm(this.removal.confirm(providerId), this.removal.label, () => {
			this.edits.removeProvider();
			this.done("deleted");
		});
	}

	// ------------------------------------------------------------------
	// Right column (pane stack)
	// ------------------------------------------------------------------

	private topPane(): EditorPane | undefined {
		return this.stack[this.stack.length - 1];
	}

	private pushPane(pane: EditorPane): void {
		this.topPane()?.setFocused(false);
		this.focusPane = "right";
		this.stack.push(pane);
		pane.setFocused(this._focused && this.focusPane === "right");
		this.refresh();
	}

	private popPane(): void {
		if (this.stack.length <= 1) {
			// Esc on the base pane moves focus back to the left column.
			this.topPane()?.setFocused(false);
			this.focusPane = "left";
			this.refresh();
			return;
		}
		const pane = this.stack.pop();
		pane?.setFocused(false);
		pane?.dispose?.();
		if (this.returnLeftAt === this.stack.length) {
			this.returnLeftAt = undefined;
			this.focusPane = "left";
		}
		this.topPane()?.setFocused(this._focused && this.focusPane === "right");
		this.refresh();
	}

	private resetRightStack(): void {
		for (const pane of this.stack) pane.dispose?.();
		this.returnLeftAt = undefined;
		this.stack = [this.createPane(this.selectedRow())];
		this.topPane()?.setFocused(this._focused && this.focusPane === "right");
	}

	// ------------------------------------------------------------------
	// EditorHost implementation
	// ------------------------------------------------------------------

	private createHost(): EditorHost {
		const store = this.options.store;
		const providerId = this.options.providerId;
		return {
			theme: this.theme,
			keybindings: this.keybindings,
			store,
			edits: this.edits,
			providerId,
			pushPane: (pane) => this.pushPane(pane),
			popPane: () => this.popPane(),
			refresh: () => this.refresh(),
			notify: (message, type) => this.options.notify(message, type),
			effectiveApi: (model) => {
				return effectiveModelSettings(providerId, store.getProvider(providerId), model, (id) =>
					this.catalog.models(id),
				).api;
			},
			effectiveBaseUrl: (model) => {
				return effectiveModelSettings(providerId, store.getProvider(providerId), model, (id) =>
					this.catalog.models(id),
				).baseUrl;
			},
			catalogIndex: () => this.catalog.index(),
			catalogModels: () => this.catalog.models(providerId),
			refreshCatalog: () => this.catalogController.refresh(true),
			catalogStatus: () => this.catalogController.status(),
			commitModelDraft: () => this.commitModelDraft(),
			discardModelDraft: () => this.discardModelDraft(),
			isCurrentModel: (modelId) =>
				this.options.currentModel?.provider === providerId && this.options.currentModel.id === modelId,
			setFetchStatus: (status) => {
				this.fetchStatus = status;
				this.refresh();
			},
			runFetch: (signal) => fetchProviderModels(this.options, signal),
			importModels: async (models, signal) => {
				const error = await importProviderModels({ ...this.options, edits: this.edits }, models, signal);
				if (!this.disposed) this.syncFromStore();
				return error;
			},
			openOverride: (modelId) => this.pushPane(new ModelFieldsPane(this.host, this.edits.override(modelId))),
			confirm: (message, actionLabel, action) => {
				if (this.focusPane === "left") this.returnLeftAt = this.stack.length;
				this.pushPane(new ConfirmPane(this.host, message, actionLabel, action));
			},
			removeModel: (modelId) => this.removeModel(modelId),
		};
	}

	/** Drop the in-memory draft: the selection returns to + Add Model with focus on the left. */
	private discardModelDraft(): void {
		if (!this.draft) return;
		this.draft = undefined;
		this.rebuildLeftItems();
		this.select("addModel");
		this.focusPane = "left";
		this.resetRightStack();
		this.refresh();
	}

	private commitModelDraft(): string | undefined {
		const draft = this.draft;
		if (!draft) return "No model draft.";
		const error = this.edits.commitDraft(draft);
		if (error) return error;
		const id = draft.read().id!.trim();
		this.draft = undefined;
		this.rebuildLeftItems();
		this.select(modelKey(id));
		this.resetRightStack();
		this.refresh();
		return undefined;
	}

	private refresh(): void {
		this.invalidate();
		this.tui.requestRender();
	}
}
