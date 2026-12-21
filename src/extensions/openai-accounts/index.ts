import type { ExtensionAPI, ExtensionContext } from "../../core/extensions/types.ts";
import { Accounts } from "./accounts.ts";
import { showAccounts } from "./panel.ts";

export default function openaiAccounts(pi: ExtensionAPI): void {
	let state: Accounts | undefined;

	pi.on("model_runtime", async (event) => {
		const accounts = new Accounts(event);
		await accounts.initialize();
		state = accounts;
	});

	function updateStatus(ctx: ExtensionContext): void {
		if (ctx.mode !== "tui") return;
		const active =
			state && !state.unavailable && state.accounts.length > 1 && ctx.model?.provider === "openai"
				? state.active
				: undefined;
		ctx.ui.setStatus("openai-accounts", active ? `ChatGPT · ${active.name}` : undefined);
	}

	pi.on("session_start", (_event, ctx) => {
		if (!state || ctx.mode !== "tui") return;
		state.onChange = (notice) => {
			updateStatus(ctx);
			if (notice) ctx.ui.notify(notice, "warning");
		};
		updateStatus(ctx);
	});
	pi.on("model_select", (_event, ctx) => updateStatus(ctx));
	pi.on("session_shutdown", async (event, ctx) => {
		if (!state) return;
		state.onChange = undefined;
		if (ctx.mode === "tui") ctx.ui.setStatus("openai-accounts", undefined);
		if (event.reason === "reload") await ctx.modelRuntime.setOAuthPolicy("openai", undefined);
	});

	pi.registerCommand("openai-accounts", {
		description: "Manage ChatGPT accounts and subscription limit switching",
		async handler(_args, ctx) {
			if (!state || ctx.mode !== "tui")
				return ctx.ui.notify("OpenAI accounts require an interactive Pi session.", "warning");
			await showAccounts(ctx.ui, state);
		},
	});
}
