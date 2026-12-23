import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import {
	Box,
	type Component,
	Container,
	getCapabilities,
	Image,
	MouseRegion,
	Spacer,
	Text,
	type TUI,
	type TuiMouseEvent,
} from "@earendil-works/pi-tui";
import type {
	ToolDefinition,
	ToolExecutionShell,
	ToolRenderContext,
	ToolRenderers,
	ToolRowGap,
} from "../../../core/extensions/types.ts";

/** What this component needs from a tool: how to draw it, without executing it. */
export type { ToolRenderers };

import { formatToolCallWithArgs, getTextOutput as getRenderedTextOutput } from "../../../core/tools/render-utils.ts";
import { ensurePngTranscoder } from "../../../utils/image-convert.ts";
import { theme } from "../theme/theme.ts";
import { keyHint, keyText } from "./keybinding-hints.ts";

const FALLBACK_PREVIEW_LINES = 10;
const DEFAULT_TOOL_ROW_GAP: ToolRowGap = { afterTool: 1, afterMultilineTool: 1, afterOther: 1 };

/** A renderer's cleanup cannot keep its row, or the rows disposed after it, alive. */
function runCleanup(cleanup: () => void): void {
	try {
		cleanup();
	} catch {
		// Renderer failures already fall back silently; cleanup follows the same rule.
	}
}

export interface ToolExecutionOptions {
	showImages?: boolean;
	imageWidthCells?: number;
	outputPad?: number;
}

export class ToolExecutionComponent extends Container {
	private gap: Spacer;
	private leadingGap = 1;
	private selfRenderOffset = 1;
	private contentBox: Box;
	private contentText: Text;
	private contentTextRegion: MouseRegion;
	private selfRenderContainer: Container;
	private selfRenderHeight = 0;
	// Self-rendered output for the content lines it was built from, so an unchanged tool returns the same array.
	private selfLines?: { source: readonly string[]; gap: number; lines: readonly string[] };
	private callRendererComponent?: Component;
	private resultRendererComponent?: Component;
	private rendererState: any = {};
	private imageComponents: Image[] = [];
	/** Inputs of imageComponents, so updateDisplay can reuse images and keep their converted PNG data. */
	private imageSources: Array<{ data: string; mimeType: string; widthCells: number }> = [];
	private imageSpacers: Spacer[] = [];
	private toolName: string;
	private toolCallId: string;
	private args: any;
	private expanded = false;
	private showImages: boolean;
	private imageWidthCells: number;
	private outputPad: number;
	private isPartial = true;
	private toolDefinition?: ToolRenderers;
	private ui: TUI;
	private cwd: string;
	private executionStarted = false;
	private argsComplete = false;
	/** `updateArgs()` ran since the last display update; the next render applies it. */
	private argsPending = false;
	private result?: {
		content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
		isError: boolean;
		details?: any;
		durationMs?: number;
	};
	private hideComponent = false;
	private disposed = false;
	private readonly disposers: Array<() => void> = [];

	constructor(
		toolName: string,
		toolCallId: string,
		args: any,
		options: ToolExecutionOptions = {},
		toolDefinition: ToolRenderers | ToolDefinition<any, any, any> | undefined,
		ui: TUI,
		cwd: string,
	) {
		super();
		this.toolName = toolName;
		this.toolCallId = toolCallId;
		this.args = args;
		this.toolDefinition = toolDefinition;
		this.showImages = options.showImages ?? true;
		this.imageWidthCells = options.imageWidthCells ?? 60;
		this.outputPad = options.outputPad ?? 1;
		this.ui = ui;
		this.cwd = cwd;

		this.gap = new Spacer(this.leadingGap);
		this.addChild(this.gap);

		// Always create all shell variants. contentBox is used for default renderer-based composition.
		// selfRenderContainer is used when the tool renders its own framing.
		// contentText is reserved for generic fallback rendering when no tool definition exists.
		this.contentBox = new Box(1, 1, (text: string) => theme.bg("toolPendingBg", text));
		this.contentText = new Text("", 1, 1, (text: string) => theme.bg("toolPendingBg", text));
		this.contentTextRegion = this.createResultRegion(this.contentText);
		this.selfRenderContainer = new Container();

		if (this.hasRendererDefinition()) {
			this.addChild(this.getRenderShell() === "self" ? this.selfRenderContainer : this.contentBox);
		} else {
			this.addChild(this.contentTextRegion);
		}

		this.updateDisplay();
	}

	private getShell(): ToolExecutionShell | undefined {
		// An explicit self shell belongs to the tool and must not be wrapped by a presentation extension.
		if (this.toolDefinition?.renderShell === "self") return undefined;
		return this.toolDefinition?.shell;
	}

	private getCallRenderer(): ToolDefinition<any, any>["renderCall"] | undefined {
		return this.toolDefinition?.renderCall;
	}

	private getResultRenderer(): ToolDefinition<any, any>["renderResult"] | undefined {
		return this.toolDefinition?.renderResult;
	}

	private hasRendererDefinition(): boolean {
		return this.toolDefinition !== undefined;
	}

	private getRenderShell(): "default" | "self" {
		if (this.toolDefinition?.renderShell === "self") return "self";
		return this.getShell() ? "self" : "default";
	}

	/** Blank lines above this row; the chat sets it from what precedes the row. */
	setLeadingGap(lines: number): void {
		this.leadingGap = Math.max(0, Math.floor(lines));
		this.gap.setLines(this.leadingGap);
	}

	/** Layout metadata for the transcript; native rows retain upstream's single blank line. */
	getToolRowGap(): ToolRowGap {
		return this.getShell()?.gap ?? DEFAULT_TOOL_ROW_GAP;
	}

	private getRenderContext(lastComponent: Component | undefined): ToolRenderContext {
		return {
			args: this.args,
			toolCallId: this.toolCallId,
			invalidate: () => {
				if (this.disposed) return;
				this.invalidate();
				this.ui.requestRender();
			},
			onDispose: (cleanup) => {
				if (this.disposed) runCleanup(cleanup);
				else this.disposers.push(cleanup);
			},
			lastComponent,
			state: this.rendererState,
			cwd: this.cwd,
			executionStarted: this.executionStarted,
			argsComplete: this.argsComplete,
			isPartial: this.isPartial,
			expanded: this.expanded,
			showImages: this.showImages,
			isError: this.result?.isError ?? false,
			durationMs: this.isPartial ? undefined : this.result?.durationMs,
			outputPad: this.outputPad,
			result: this.result
				? {
						content: this.result.content as AgentToolResult<unknown>["content"],
						details: this.result.details,
					}
				: undefined,
			keyText,
			keyHint,
		};
	}

	private frame(component: Component, kind: "header" | "body", lastComponent: Component | undefined): Component {
		const shell = this.getShell();
		return shell ? shell.frame(component, kind, this.getRenderContext(lastComponent)) : component;
	}

	private createCallFallback(): Component {
		const shell = this.getShell();
		try {
			if (shell?.renderCall) return shell.renderCall(this.args, theme, this.getRenderContext(undefined));
		} catch {
			// A failed presentation still shows the call as text.
		}
		return new Text(formatToolCallWithArgs(this.toolName, this.args, theme, this.expanded), 0, 0);
	}

	private createResultFallback(): Component | undefined {
		const shell = this.getShell();
		try {
			if (shell?.renderResult && this.result) {
				const { content, details } = this.result;
				return shell.renderResult(
					{ content: content as AgentToolResult<unknown>["content"], details },
					{ expanded: this.expanded, isPartial: this.isPartial },
					theme,
					this.getRenderContext(undefined),
				);
			}
		} catch {
			// A failed presentation still shows the output as text.
		}
		const output = this.getTextOutput();
		if (!output) {
			return undefined;
		}

		const lines = output.split("\n");
		const displayLines = this.expanded ? lines : lines.slice(0, FALLBACK_PREVIEW_LINES);
		const remaining = lines.length - displayLines.length;
		let text = displayLines.map((line) => theme.fg("toolOutput", line)).join("\n");
		if (remaining > 0) {
			text += `${theme.fg("muted", `\n... (${remaining} more lines,`)} ${keyHint("app.tools.expand", "to expand")}${theme.fg("muted", ")")}`;
		}
		return new Text(text, 0, 0);
	}

	private hidesCollapsedResult(): boolean {
		return this.getShell()?.shouldHideResult?.(this.getRenderContext(this.resultRendererComponent)) ?? false;
	}

	private createResultRegion(component: Component): MouseRegion {
		return new MouseRegion(component, (event) => {
			if (!this.result || event.type !== "click" || event.button !== "left") return undefined;
			this.setExpanded(!this.expanded);
			return { handled: true };
		});
	}

	/**
	 * Show new partial arguments. Applied at the next render, so a call streaming many argument deltas between two
	 * frames runs its renderer once per frame, not once per delta (#9265).
	 */
	updateArgs(args: any): void {
		this.args = args;
		this.argsPending = true;
		this.ui.requestRender();
	}

	markExecutionStarted(): void {
		if (this.disposed) return;
		this.executionStarted = true;
		this.updateDisplay();
		this.ui.requestRender();
	}

	setArgsComplete(): void {
		this.argsComplete = true;
		this.updateDisplay();
		this.ui.requestRender();
	}

	updateResult(
		result: {
			content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
			details?: any;
			isError: boolean;
			/** Execution time of a final result. */
			durationMs?: number;
		},
		isPartial = false,
	): void {
		this.result = result;
		this.isPartial = isPartial;
		this.updateDisplay();
	}

	setExpanded(expanded: boolean): void {
		this.expanded = expanded;
		this.updateDisplay();
	}

	setOutputPad(outputPad: number): void {
		this.outputPad = outputPad;
		this.updateDisplay();
	}

	setShowImages(show: boolean): void {
		this.showImages = show;
		this.updateDisplay();
	}

	setImageWidthCells(width: number): void {
		this.imageWidthCells = Math.max(1, Math.floor(width));
		this.updateDisplay();
	}

	override invalidate(): void {
		super.invalidate();
		this.updateDisplay();
	}

	override render(width: number): readonly string[] {
		if (this.argsPending) this.updateDisplay();
		if (this.hideComponent) {
			this.selfLines = undefined;
			return [];
		}

		if (this.hasRendererDefinition() && this.getRenderShell() === "self") {
			const contentLines = this.selfRenderContainer.render(width);
			this.selfRenderHeight = contentLines.length;
			const leadingLines = contentLines.length > 0 ? this.gap.render(width) : [];
			this.selfRenderOffset = leadingLines.length;
			if (contentLines.length === 0 && this.imageComponents.length === 0) {
				this.selfLines = undefined;
				return [];
			}
			// The chat can change the leading gap while the content stays the same.
			const gap = leadingLines.length;
			if (
				this.imageComponents.length === 0 &&
				this.selfLines?.source === contentLines &&
				this.selfLines.gap === gap
			) {
				return this.selfLines.lines;
			}

			const lines: string[] = [];
			// Append in a loop: spreading hundreds of thousands of wrapped lines exceeds V8's argument limit.
			for (const line of leadingLines) lines.push(line);
			for (const line of contentLines) lines.push(line);
			for (let i = 0; i < this.imageComponents.length; i++) {
				const spacer = this.imageSpacers[i];
				if (spacer) {
					lines.push(...spacer.render(width));
				}
				const imageComponent = this.imageComponents[i];
				if (imageComponent) {
					lines.push(...imageComponent.render(width));
				}
			}
			// Image lines depend on the image components, not on contentLines, so they are not kept.
			this.selfLines = this.imageComponents.length === 0 ? { source: contentLines, gap, lines } : undefined;
			return lines;
		}

		return super.render(width);
	}

	override handleMouse(event: TuiMouseEvent): ReturnType<Container["handleMouse"]> {
		if (!this.hasRendererDefinition() || this.getRenderShell() !== "self") return super.handleMouse(event);
		if (event.y < this.selfRenderOffset || event.y >= this.selfRenderOffset + this.selfRenderHeight) {
			return undefined;
		}
		return this.selfRenderContainer.handleMouse({
			...event,
			y: event.y - this.selfRenderOffset,
			height: this.selfRenderHeight,
		});
	}

	private updateDisplay(): void {
		this.argsPending = false;
		const bgFn = this.isPartial
			? (text: string) => theme.bg("toolPendingBg", text)
			: this.result?.isError
				? (text: string) => theme.bg("toolErrorBg", text)
				: (text: string) => theme.bg("toolSuccessBg", text);

		let hasContent = false;
		this.hideComponent = false;
		if (this.hasRendererDefinition()) {
			const renderContainer = this.getRenderShell() === "self" ? this.selfRenderContainer : this.contentBox;
			if (renderContainer instanceof Box) {
				renderContainer.setBgFn(bgFn);
				renderContainer.setPaddingX(this.outputPad);
			}
			renderContainer.clear();

			const addCall = (component: Component) => {
				renderContainer.addChild(
					this.createResultRegion(this.frame(component, "header", this.callRendererComponent)),
				);
				hasContent = true;
			};
			const addResult = (component: Component) => {
				renderContainer.addChild(
					this.createResultRegion(this.frame(component, "body", this.resultRendererComponent)),
				);
				hasContent = true;
			};

			const callRenderer = this.getCallRenderer();
			if (!callRenderer) {
				addCall(this.createCallFallback());
			} else {
				try {
					const component = callRenderer(this.args, theme, this.getRenderContext(this.callRendererComponent));
					this.callRendererComponent = component;
					addCall(component);
				} catch {
					this.callRendererComponent = undefined;
					addCall(this.createCallFallback());
				}
			}

			if (this.result && !this.hidesCollapsedResult()) {
				const resultRenderer = this.getResultRenderer();
				if (!resultRenderer) {
					const component = this.createResultFallback();
					if (component) addResult(component);
				} else {
					try {
						const component = resultRenderer(
							{ content: this.result.content as any, details: this.result.details },
							{ expanded: this.expanded, isPartial: this.isPartial },
							theme,
							this.getRenderContext(this.resultRendererComponent),
						);
						this.resultRendererComponent = component;
						addResult(component);
					} catch {
						this.resultRendererComponent = undefined;
						const component = this.createResultFallback();
						if (component) addResult(component);
					}
				}
			}
		} else {
			this.contentText.setCustomBgFn(bgFn);
			this.contentText.setPaddingX(this.outputPad);
			this.contentText.setText(this.formatToolExecution());
			hasContent = true;
		}

		const previousImages = this.imageComponents;
		const previousSources = this.imageSources;
		for (const img of this.imageComponents) {
			this.removeChild(img);
		}
		this.imageComponents = [];
		this.imageSources = [];
		for (const spacer of this.imageSpacers) {
			this.removeChild(spacer);
		}
		this.imageSpacers = [];

		if (this.result) {
			const imageBlocks = this.result.content.filter((c) => c.type === "image");
			const caps = getCapabilities();
			for (const img of imageBlocks) {
				if (caps.images && this.showImages && img.data && img.mimeType) {
					const spacer = new Spacer(1);
					this.addChild(spacer);
					this.imageSpacers.push(spacer);
					const source = { data: img.data, mimeType: img.mimeType, widthCells: this.imageWidthCells };
					const index = this.imageComponents.length;
					const previous = previousSources[index];
					const imageComponent =
						previous?.data === source.data &&
						previous.mimeType === source.mimeType &&
						previous.widthCells === source.widthCells
							? previousImages[index]
							: new Image(
									source.data,
									source.mimeType,
									{ fallbackColor: (s: string) => theme.fg("toolOutput", s) },
									{ maxWidthCells: source.widthCells },
								);
					if (source.mimeType !== "image/png") {
						ensurePngTranscoder(() => {
							if (this.disposed) return;
							this.invalidate();
							this.ui.requestRender();
						});
					}
					this.imageComponents.push(imageComponent);
					this.imageSources.push(source);
					this.addChild(imageComponent);
				}
			}
		}

		if (this.hasRendererDefinition() && !hasContent && this.imageComponents.length === 0) {
			this.hideComponent = true;
		}
	}

	private getTextOutput(): string {
		return getRenderedTextOutput(this.result, this.showImages);
	}

	private formatToolExecution(): string {
		let text = theme.fg("toolTitle", theme.bold(this.toolName));
		const content = JSON.stringify(this.args, null, 2);
		if (content) {
			text += `\n\n${content}`;
		}
		const output = this.getTextOutput();
		if (output) {
			text += `\n${output}`;
		}
		return text;
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		for (const cleanup of this.disposers.splice(0)) runCleanup(cleanup);
	}
}
