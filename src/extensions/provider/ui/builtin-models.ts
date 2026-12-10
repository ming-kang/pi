/**
 * Built-in models pane: a searchable list of a built-in provider's effective
 * catalog (bundled models plus any refreshed remote overlay — the same list
 * /model shows). Enter opens the model's override page; overridden and
 * overlay-only models are marked so the interesting rows stand out among
 * hundreds of catalog entries. The refresh key force-pulls the network
 * catalog in place; the list re-reads the live catalog on every render.
 */

import "../keybindings.ts";
import type { Api, Model } from "@earendil-works/pi-ai";
import { fuzzyFilter } from "@earendil-works/pi-tui";
import { keyHint, rawKeyHint } from "../../../modes/interactive/components/keybinding-hints.ts";
import { builtinModelIds } from "../catalog.ts";
import { candidateNote } from "./builtin-data.ts";
import { FilterListPane } from "./controls.ts";
import type { BuiltinModelsHost } from "./pane.ts";
import { renderPlainLine, truncateMiddle } from "./value-row.ts";

export class BuiltinModelsPane extends FilterListPane<Model<Api>> {
	constructor(host: BuiltinModelsHost) {
		// Bundled ids never change during the pane's life; overlay-only models are the rest.
		const bundled = new Set(builtinModelIds(host.providerId));
		super(host, {
			items: (query) => {
				const models = host.catalogModels();
				const trimmed = query.trim();
				return trimmed ? fuzzyFilter([...models], trimmed, (model) => `${model.id} ${model.name}`) : models;
			},
			renderItem: (model, { active, focused, width }) => {
				const overridden = host.store.getProvider(host.providerId)?.modelOverrides ?? {};
				const tags = [
					Object.hasOwn(overridden, model.id) ? "overridden" : "",
					bundled.has(model.id) ? "" : "new",
				].filter(Boolean);
				const note = [tags.length > 0 ? `· ${tags.join(" · ")}` : "", candidateNote(model, model.api)]
					.filter(Boolean)
					.join(" ");
				const text = model.name && model.name !== model.id ? `${model.id} · ${model.name}` : model.id;
				return renderPlainLine(host.theme, truncateMiddle(text, Math.max(8, width - 3 - note.length)), {
					active,
					paneFocused: focused,
					note: note || undefined,
					width,
				});
			},
			emptyMessage: "No built-in models match.",
			footer: (entries) => {
				const lines = [`${entries.length} of ${host.catalogModels().length} built-in models`];
				const status = host.catalogStatus();
				if (status) lines.push(status);
				return lines;
			},
			confirmVerb: "open",
			searchVerb: "search",
			onKey: (data) => {
				if (!host.keybindings.matches(data, "app.provider.refreshCatalog")) return false;
				void host.refreshCatalog();
				return true;
			},
			onConfirm: (model) => host.openOverride(model.id),
		});
	}

	hints(): string {
		return [
			rawKeyHint("type", "search"),
			rawKeyHint("↑↓", "navigate"),
			keyHint("tui.select.confirm", "open"),
			keyHint("app.provider.refreshCatalog", "refresh"),
			keyHint("tui.select.cancel", "back"),
		].join("  ");
	}
}
