/** Pure frame layout for the provider editor; the screen owns state and render caching. */

import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { KeybindingsManager } from "../../../core/keybindings.ts";
import { DynamicBorder } from "../../../modes/interactive/components/dynamic-border.ts";
import { keyHint, rawKeyHint } from "../../../modes/interactive/components/keybinding-hints.ts";
import type { Theme } from "../../../modes/interactive/theme/theme.ts";
import { isRow, type LeftItem, type LeftRow } from "./editor-rows.ts";
import type { EditorPane } from "./pane.ts";
import { CURSOR, truncateMiddle, windowLines } from "./value-row.ts";

const LEFT_WIDTH_MIN = 16;
const LEFT_WIDTH_MAX = 32;
const DOUBLE_PANE_MIN_WIDTH = 72;
const MIN_WIDTH = 32;

export interface EditorFrameView {
	theme: Theme;
	keybindings: KeybindingsManager;
	providerId: string;
	bodyRows: number;
	leftItems: readonly LeftItem[];
	leftIndex: number;
	focusPane: "left" | "right";
	selectedRow: LeftRow | undefined;
	stack: readonly EditorPane[];
	save: { writing: boolean; saved: boolean; saveFailed: boolean };
}

function padTo(line: string, width: number): string {
	const missing = width - visibleWidth(line);
	return missing > 0 ? line + " ".repeat(missing) : line;
}

export function renderEditorFrame(view: EditorFrameView, width: number): string[] {
	const { theme } = view;
	const border = new DynamicBorder((text) => theme.fg("border", text)).render(width)[0]!;
	if (width < MIN_WIDTH) {
		return [
			border,
			truncateToWidth(theme.fg("warning", ` /provider needs at least ${MIN_WIDTH} columns`), width),
			border,
		];
	}
	const title = renderTitle(view, width);
	let body: string[];
	if (width < DOUBLE_PANE_MIN_WIDTH) {
		body = view.focusPane === "left" ? renderLeft(view, width) : renderRight(view, width);
	} else {
		const leftWidth = computeLeftWidth(view, width);
		const rightWidth = width - leftWidth - 3;
		const separator = theme.fg("border", " │ ");
		const leftLines = renderLeft(view, leftWidth);
		const rightLines = renderRight(view, rightWidth);
		body = [];
		for (let row = 0; row < view.bodyRows; row++) {
			const left = padTo(truncateToWidth(leftLines[row] ?? "", leftWidth), leftWidth);
			const right = truncateToWidth(rightLines[row] ?? "", rightWidth);
			body.push(left + separator + right);
		}
	}

	const footerLines = renderFooter(view, width);
	return [border, title, border, ...body, border, ...footerLines, border];
}

function renderLeft(view: EditorFrameView, width: number): string[] {
	const { theme } = view;
	const focused = view.focusPane === "left";
	const rows: string[] = [];
	const renderRow = (index: number): string => {
		const item = view.leftItems[index];
		return isRow(item)
			? renderLeftItem(view, item, index === view.leftIndex, focused, width)
			: theme.fg("dim", item!.section);
	};
	if (view.leftItems.length <= view.bodyRows) {
		for (let index = 0; index < view.leftItems.length; index++) rows.push(renderRow(index));
	} else {
		// One row carries the (n/N) position indicator, like the /model selector.
		const slots = view.bodyRows - 1;
		const start = Math.max(0, Math.min(view.leftIndex - Math.floor(slots / 2), view.leftItems.length - slots));
		for (let index = start; index < start + slots; index++) rows.push(renderRow(index));
		const selectable = view.leftItems.filter(isRow);
		const current = view.leftItems[view.leftIndex];
		const position = isRow(current) ? selectable.indexOf(current) : -1;
		rows.push(theme.fg("dim", `  (${position + 1}/${selectable.length})`));
	}
	while (rows.length < view.bodyRows) rows.push("");
	return rows;
}

function renderLeftItem(view: EditorFrameView, row: LeftRow, active: boolean, focused: boolean, width: number): string {
	const { theme } = view;
	// Single-accent focus rule: the marker and accent exist only in the
	// focused column; an unfocused column keeps its content plain.
	const lit = active && focused;
	const marker = lit ? theme.fg("accent", `${CURSOR} `) : "  ";
	const style = (text: string, dim = false) => theme.fg(lit ? "accent" : dim ? "dim" : "text", text);
	const { text: label, note, dim } = row.label();
	let text = label;
	if (row.middleTruncate) {
		const budget = Math.max(8, width - 2 - (note ? visibleWidth(note) + 1 : 0));
		text = truncateMiddle(text, budget);
	}
	const noteText = note ? theme.fg("dim", ` ${note}`) : "";
	return truncateToWidth(marker + style(text, dim) + noteText, width);
}

function renderRight(view: EditorFrameView, width: number): string[] {
	const pane = view.stack.at(-1);
	const paneLines = pane ? windowLines(view.theme, pane.render(width), view.bodyRows - 1, pane.scrollWindow?.()) : [];
	return [renderPaneTitle(view, width), ...paneLines];
}

function renderPaneTitle(view: EditorFrameView, width: number): string {
	const row = view.selectedRow;
	const base = row ? (row.title?.() ?? row.label().text) : "";
	// Pushed pages with a heading stay named under the sub-panes above them: "Built-in models / GPT-5 / cost".
	const pushed = view.stack.slice(1);
	const headings = pushed.map((pane) => pane.heading);
	const top = pushed.at(-1);
	const title = [base, ...headings, top?.heading ? undefined : top?.crumb].filter(Boolean).join(" / ");
	return truncateToWidth(view.theme.fg("text", view.theme.bold(title)), width);
}

/** Content-driven left width: fits the longest visible label, clamped to 16–32 and 40% of the terminal. */
function computeLeftWidth(view: EditorFrameView, width: number): number {
	let longest = 12;
	for (const item of view.leftItems) {
		if (!isRow(item)) continue;
		const { text, note } = item.label();
		const label = text + (note ? ` ${note}` : "");
		longest = Math.max(longest, visibleWidth(label));
	}
	const fit = Math.max(LEFT_WIDTH_MIN, Math.min(LEFT_WIDTH_MAX, longest + 2));
	return Math.min(fit, Math.max(LEFT_WIDTH_MIN, Math.floor(width * 0.4)));
}

function renderTitle(view: EditorFrameView, width: number): string {
	const { theme } = view;
	const title = theme.fg("accent", theme.bold(` Providers / ${view.providerId}`));
	// Edits save as they are made, so the title says where the last one stands.
	const status = view.save.writing
		? view.save.saveFailed
			? "Save failed"
			: "Saving…"
		: view.save.saved
			? "Saved"
			: "";
	if (!status) return truncateToWidth(title, width);
	const styledStatus = theme.fg(status === "Save failed" ? "error" : "dim", status);
	const statusWidth = visibleWidth(status);
	if (statusWidth + 1 >= width) return truncateToWidth(styledStatus, width);
	const left = truncateToWidth(title, width - statusWidth - 1);
	return padTo(left, width - statusWidth) + styledStatus;
}

/** Default arrow bindings read as ← / →, like Pi core's ↑↓; a rebound key shows its own name. */
function arrowHint(
	view: EditorFrameView,
	binding: "app.provider.switchPaneLeft" | "app.provider.switchPaneRight",
	label: string,
): string {
	const keys = view.keybindings.getKeys(binding);
	const glyph = binding === "app.provider.switchPaneLeft" ? "←" : "→";
	const arrow = binding === "app.provider.switchPaneLeft" ? "left" : "right";
	return keys.length === 1 && keys[0] === arrow ? rawKeyHint(glyph, label) : keyHint(binding, label);
}

function renderFooter(view: EditorFrameView, width: number): string[] {
	if (view.focusPane === "right") {
		const pane = view.stack.at(-1);
		const paneHints = pane?.hints() ?? "";
		// ← moves the text cursor while a field is open, so the way-back hint waits until it closes.
		if (pane?.isEditing?.()) return [truncateToWidth(paneHints, width)];
		if (width < DOUBLE_PANE_MIN_WIDTH) {
			// Esc already returns to navigation here; only add the arrow hint when it fits whole.
			const hint = arrowHint(view, "app.provider.switchPaneLeft", "nav");
			const combined = [paneHints, hint].filter(Boolean).join("  ");
			return [truncateToWidth(visibleWidth(combined) <= width ? combined : paneHints, width)];
		}
		// The editor owns the way-back hint so every wide-layout pane footer is consistent.
		const hints = [paneHints, arrowHint(view, "app.provider.switchPaneLeft", "back to list")]
			.filter(Boolean)
			.join("  ");
		return [truncateToWidth(hints, width)];
	}
	const row = view.selectedRow;
	const hints = [
		rawKeyHint("↑↓", "navigate"),
		// What Enter does to the selected row, so the footer never lies about action rows.
		keyHint("tui.select.confirm", row?.actionVerb ?? "open"),
		// → only differs from Enter on an action row, where it shows the explanation without running it.
		row?.actionVerb ? arrowHint(view, "app.provider.switchPaneRight", "details") : "",
		row?.removeVerb ? keyHint("app.provider.removeEntry", row.removeVerb) : "",
		keyHint("tui.select.cancel", "back"),
	]
		.filter(Boolean)
		.join("  ");
	return [truncateToWidth(hints, width)];
}
