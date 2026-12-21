import { randomUUID } from "node:crypto";
import { Container, type SelectItem, SelectList, Spacer, Text } from "@earendil-works/pi-tui";
import type { ExtensionUIContext } from "../../core/extensions/types.ts";
import { DynamicBorder } from "../../modes/interactive/components/dynamic-border.ts";
import { keyHint } from "../../modes/interactive/components/keybinding-hints.ts";
import { LoginDialogComponent } from "../../modes/interactive/components/login-dialog.ts";
import { getSelectListTheme } from "../../modes/interactive/theme/theme.ts";
import { openBrowser } from "../../utils/open-browser.ts";
import { type Account, type Accounts, accountName } from "./accounts.ts";

const USAGE = "https://chatgpt.com/settings/usage";

function status(account: Account, active: boolean): string {
	if (account.loginRequired) return "Login required";
	if (!account.enabled) return "Disabled";
	if (account.limitedAt) return `Limited · last seen ${account.limitedAt.toLocaleTimeString()}`;
	return active ? "Active" : "Standby";
}

function menu(ui: ExtensionUIContext, state: Accounts, selected?: string): Promise<string | undefined> {
	return ui.custom((_, theme, _keys, done) => {
		const items: SelectItem[] = state.accounts.map((account) => {
			const active = account === state.active;
			return {
				value: account.slot,
				label: `${active ? "●" : "○"} ${account.name}`,
				description: status(account, active),
			};
		});
		items.push(
			{ value: "add", label: "+ Add account", description: "Sign in with ChatGPT" },
			{
				value: "auto",
				label: `Auto switch: ${state.autoSwitch ? "On" : "Off"}`,
				description: "Only at a subscription limit",
			},
			{ value: "usage", label: "Open usage page", description: USAGE },
		);
		const frame = new Container();
		const accent = (text: string) => theme.fg("accent", text);
		frame.addChild(new DynamicBorder(accent));
		frame.addChild(new Text(accent(theme.bold("OpenAI accounts")), 1, 0));
		frame.addChild(new Text(theme.fg("muted", "ChatGPT subscriptions · openai"), 1, 0));
		frame.addChild(new Spacer(1));
		const list = new SelectList(items, 10, getSelectListTheme());
		list.setSelectedIndex(
			Math.max(
				0,
				items.findIndex((item) => item.value === selected),
			),
		);
		list.onCancel = () => done(undefined);
		list.onSelect = (item) => done(item.value);
		frame.addChild(list);
		frame.addChild(new Spacer(1));
		frame.addChild(
			new Text(
				[keyHint("tui.select.confirm", "select"), keyHint("tui.select.cancel", "close")].join(
					theme.fg("dim", " · "),
				),
				1,
				0,
			),
		);
		frame.addChild(new DynamicBorder(accent));
		return Object.assign(frame, { handleInput: (data: string) => list.handleInput(data) });
	});
}

async function signIn(ui: ExtensionUIContext, state: Accounts, account?: Account): Promise<void> {
	const name = account?.name ?? accountName(await ui.input("Name this ChatGPT account", "e.g. Personal"));
	if (!name) return;
	if (!account && state.accounts.some((entry) => entry.name === name)) {
		ui.notify("Choose a different account name.", "warning");
		return;
	}
	const slot = account?.slot ?? (state.accounts.length ? randomUUID() : "default");
	await ui.custom<void>(
		(tui, _theme, _keys, done) => {
			const dialog = new LoginDialogComponent(tui, "openai", () => {}, "OpenAI", `Sign in with ChatGPT · ${name}`);
			void state
				.login(slot, name, {
					signal: dialog.signal,
					notify(event) {
						if (event.type === "auth_url")
							dialog.showAuth(event.url, `${event.instructions ?? ""} Use the browser profile for ${name}.`);
						if (event.type === "progress") dialog.showProgress(event.message);
					},
					prompt: (prompt) => dialog.showManualInput(prompt.message),
				})
				.catch((error) => {
					if (!dialog.signal.aborted) {
						const busy = error instanceof Error && error.message.includes("Port 1455 is in use");
						ui.notify(
							busy
								? "Port 1455 is busy. Finish any other ChatGPT sign-in first."
								: "Could not connect the ChatGPT account. Check your login and try again.",
							"error",
						);
					}
				})
				.finally(() => done());
			return dialog;
		},
		{ blocked: { kind: "auth", message: "Sign in with ChatGPT" } },
	);
}

async function manage(ui: ExtensionUIContext, state: Accounts, account: Account): Promise<void> {
	const active = account === state.active;
	const actions: string[] = [];
	if (!active && !account.loginRequired && account.enabled) actions.push("Use this account");
	if (!active) actions.push(account.enabled ? "Disable" : "Enable");
	actions.push("Rename", "Sign in again");
	if (!active || state.accounts.length === 1) actions.push("Remove");
	const choice = await ui.select(`${account.name} · ${status(account, active)}`, actions);
	switch (choice) {
		case "Use this account":
			return state.select(account);
		case "Disable":
		case "Enable":
			account.enabled = choice === "Enable";
			return state.save();
		case "Rename": {
			const name = accountName(await ui.input("Account name", account.name));
			if (!name || name === account.name) return;
			if (state.accounts.some((entry) => entry.name === name))
				return ui.notify("Choose a different account name.", "warning");
			account.name = name;
			return state.save();
		}
		case "Sign in again":
			return signIn(ui, state, account);
		case "Remove":
			if (
				await ui.confirm(`Remove ${account.name}?`, "Delete this account's local OAuth credential and preferences?")
			)
				await state.remove(account);
	}
}

export async function showAccounts(ui: ExtensionUIContext, state: Accounts): Promise<void> {
	let selected: string | undefined;
	while (true) {
		if (state.unavailable) return ui.notify(state.unavailable, "warning");
		selected = await menu(ui, state, selected);
		if (!selected) return;
		if (selected === "usage") openBrowser(USAGE);
		else if (selected === "add") await signIn(ui, state);
		else if (selected === "auto") {
			if (
				!state.autoSwitch &&
				!(await ui.confirm(
					"Enable automatic switching?",
					"When a subscription limit is reached before output, Pi may resend this request and its conversation history to another enabled ChatGPT account. Only enable accounts you authorize.",
				))
			)
				continue;
			state.autoSwitch = !state.autoSwitch;
			await state.save();
		} else {
			const account = state.accounts.find((entry) => entry.slot === selected);
			if (account) await manage(ui, state, account);
		}
	}
}
