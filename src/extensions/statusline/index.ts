/**
 * Fixed two-line footer, installed only in the interactive TUI.
 * Rendering and active-branch accounting are owned by this extension.
 */
import type { TUI } from "@earendil-works/pi-tui";
import type { ExtensionAPI } from "../../core/extensions/types.ts";
import { renderStatusline } from "./render.ts";
import { TpsTracker } from "./tps.ts";
import { BranchUsage, ContextUsageCache } from "./usage.ts";

export default function statusline(pi: ExtensionAPI): void {
	const tps = new TpsTracker();
	const branchUsage = new BranchUsage();
	const contextUsage = new ContextUsageCache();
	let activeTui: TUI | undefined;

	pi.on("session_start", (event, ctx) => {
		if (ctx.mode !== "tui") return;
		tps.onSessionStart(ctx.sessionManager.getSessionId(), event.reason);
		branchUsage.invalidate();
		contextUsage.invalidate();
		ctx.ui.setFooter((tui, theme, footerData) => {
			activeTui = tui;
			const unsubscribeBranch = footerData.onBranchChange(() => tui.requestRender());
			return {
				dispose() {
					unsubscribeBranch();
					if (activeTui === tui) activeTui = undefined;
				},
				// The host invalidates routinely; renders revalidate the caches by session
				// identity instead, and genuine boundaries invalidate them explicitly.
				invalidate() {},
				render(width: number): string[] {
					const model = ctx.model;
					return renderStatusline(
						{
							model,
							thinkingLevel: ctx.thinkingLevel ?? "off",
							cwd: ctx.cwd,
							home: process.env.USERPROFILE || process.env.HOME || "",
							gitBranch: footerData.getGitBranch(),
							contextUsage: contextUsage.read(ctx.sessionManager, model, ctx.getContextUsage),
							usage: branchUsage.read(ctx.sessionManager),
							tps: tps.read(ctx.sessionManager, model, ctx.modelRuntime),
							usesSubscription: model ? ctx.modelRuntime.isUsingSubscription(model.provider) : false,
							statuses: footerData.getExtensionStatuses(),
						},
						theme,
						width,
					);
				},
			};
		});
	});

	pi.on("message_start", (event, ctx) => {
		if (ctx.mode !== "tui") return;
		// A routed request can change the physical limits `getContextUsage()` reports
		// before any session entry moves, so this boundary always re-reads.
		contextUsage.invalidate();
		tps.onMessageStart(event.message.role, event.message.role === "assistant" ? event.message : undefined);
	});

	pi.on("message_update", (event, ctx) => {
		if (ctx.mode !== "tui") return;
		if (tps.onMessageUpdate(event.message.role, event.assistantMessageEvent)) {
			activeTui?.requestRender();
		}
	});

	pi.on("message_end", (event, ctx) => {
		if (ctx.mode !== "tui") return;
		contextUsage.invalidate();
		branchUsage.invalidate();
		if (tps.onMessageEnd(event.message)) {
			activeTui?.requestRender();
		}
	});

	pi.on("agent_end", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		contextUsage.invalidate();
		tps.onAgentEnd();
	});

	pi.on("model_select", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		contextUsage.invalidate();
		activeTui?.requestRender();
	});

	pi.on("session_compact", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		contextUsage.invalidate();
		branchUsage.invalidate();
	});

	pi.on("session_tree", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		tps.onSessionTree();
		contextUsage.invalidate();
		branchUsage.invalidate();
		activeTui?.requestRender();
	});

	pi.on("session_shutdown", (event, ctx) => {
		if (ctx.mode !== "tui") return;
		tps.onSessionShutdown(ctx.sessionManager.getSessionId(), event.reason);
		contextUsage.invalidate();
		branchUsage.invalidate();
		activeTui = undefined;
		ctx.ui.setFooter(undefined);
	});
}
