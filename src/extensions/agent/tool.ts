import { Type } from "typebox";
import type { AgentToolResult, ToolDefinition } from "../../core/extensions/types.ts";
import { defineTool } from "../../core/extensions/types.ts";
import { TASKS_TOOL_NAME, type TaskFact, type TaskSnapshot } from "../../core/tasks/types.ts";
import { clipText } from "./activity.ts";
import { agentRenderers } from "./render.ts";
import { normalizeResumeInput, resolveResume } from "./resume.ts";
import { resolveAgentConfiguration } from "./settings.ts";
import { AGENT_CONCURRENCY, AGENT_PROMPT_BYTES, type AgentToolDetails } from "./types.ts";
import { runWorker } from "./worker.ts";

const agentSchema = Type.Object(
	{
		prompt: Type.String({
			minLength: 1,
			description:
				"For a fresh Agent, a complete, self-contained task briefing: goal, relevant context and paths, constraints, whether to edit or only investigate, and expected verification and report. With resume, a concise follow-up instruction building on that Agent's prior conversation. The Agent cannot see this conversation.",
		}),
		resume: Type.Optional(
			Type.String({
				minLength: 1,
				description:
					"Optional Agent ID (or unique prefix, with or without 'agent-') of a finished or cancelled Agent from this session to continue from its saved conversation context.",
			}),
		),
		description: Type.Optional(
			Type.String({ description: "Short (3–5 word) task label for the transcript and Tasks panel" }),
		),
		background: Type.Optional(
			Type.Boolean({
				description:
					"Only when you have independent work to do while it runs: return a task ID now; the report wakes you when it finishes",
			}),
		),
	},
	{ additionalProperties: false },
);

/** The model-facing handoff: who moved the Agent, whether it waits for a slot, and how to follow it. */
function handoffResult(task: TaskSnapshot, byUser: boolean): AgentToolResult<AgentToolDetails> {
	const moved = byUser
		? `The user moved this Agent to the background while it was running: ${task.id}. It continues unchanged.`
		: `Agent running in background: ${task.id}.`;
	const queued = task.status === "queued" ? " It is queued until an Agent slot frees." : "";
	return {
		content: [
			{
				type: "text",
				text: `${moved}${queued} When it finishes, its report wakes you automatically, even after your turn ends. Do not wait for it or poll it: continue independent work, or end your turn and tell the user it is running. Use ${TASKS_TOOL_NAME} kill only to stop it.`,
			},
		],
		details: { version: 2, state: "background", taskId: task.id, byUser },
	};
}

export function createAgentTool(
	options: { concurrency?: number } = {},
): ToolDefinition<typeof agentSchema, AgentToolDetails> {
	const limit = options.concurrency ?? AGENT_CONCURRENCY;
	return defineTool({
		name: "Agent",
		label: "Agent",
		description:
			"Run one self-contained task in a fresh Agent session, or pass resume with a finished or cancelled Agent ID from this session to continue from its prior context, and get back only its final report. Use Agent when separate context or parallel execution clearly helps; handle known-path reads and small edits directly. The Agent cannot see this conversation, but shares your working directory and applicable project instructions, with read, bash, edit, and write. Foreground returns the report; background returns a task ID, and the report notifies you when it finishes.",
		promptSnippet: "Delegate a self-contained task (or resume a settled Agent) and receive only its final report",
		promptGuidelines: [
			"Use Agent primarily for independent research, verification, or well-specified, self-contained implementation when separate context or parallel execution clearly helps. Keep design and substantial coding in the main session; handle known-path reads and small edits directly. “Multiple angles” or “be thorough” alone does not justify an Agent.",
			"Give a fresh Agent a self-contained briefing: the goal and why it matters, prior findings or ruled-out options, relevant paths and constraints, whether to investigate or edit, and expected verification. For open investigations, hand over the question rather than a fragile step-by-step procedure; state any report-length limit.",
			"Prefer resume with a finished or cancelled Agent's ID when following up in the same code area or redirecting after tasks kill, so it builds on its prior context instead of re-exploring. Start a fresh Agent for unrelated tasks or when earlier context is polluted. Never quote internal Agent IDs to the user unless asked.",
			"Keep ownership of synthesis when using Agent—never delegate understanding. For edits, supply your conclusions, target behavior, relevant files, and acceptance checks rather than “based on your findings, fix it.” Verify actual edits and test evidence before calling the work done.",
			"Run parallel Agents only on independent work; concurrent writers must not touch the same files or shared state. Do not duplicate delegated work.",
			"Use background only when you have independent work to do while the Agent runs. Never wait for or poll a background Agent: once you run out of independent work, end your turn, and its report wakes you automatically.",
			"An Agent report is not automatically presented to the user. Relay the important outcome, verification result, and remaining risks concisely.",
		],
		parameters: agentSchema,
		constrainedSampling: { type: "json_schema", strict: "prefer" },
		executionMode: "parallel",
		async execute(toolCallId, params, signal, onUpdate, ctx) {
			if (!params.prompt.trim() || Buffer.byteLength(params.prompt) > AGENT_PROMPT_BYTES)
				throw new Error("Agent prompt must contain text and fit within 16 KiB.");
			// Capture ctx-bound values before awaiting: session switches invalidate ctx, and background work outlives it.
			const tasks = ctx.tasks;
			const cwd = ctx.cwd;
			const modelRuntime = ctx.modelRuntime;
			const projectTrusted = ctx.isProjectTrusted();
			const sessionArtifactDir = ctx.sessionManager.getArtifactDir();
			const parentSession = ctx.sessionManager.getSessionFile();
			const hasParentSession = Boolean(ctx.sessionManager.getHeader()?.parentSession);
			const resumeInput = params.resume !== undefined ? normalizeResumeInput(params.resume) : undefined;
			if (resumeInput !== undefined && !sessionArtifactDir) {
				throw new Error(
					"Cannot resume an Agent in an unsaved session (--no-session). Start a fresh Agent instead.",
				);
			}
			const { model, thinking } = resolveAgentConfiguration(ctx);
			const auth = await modelRuntime.getAuth(model, { signal });
			if (!auth) throw new Error(`No authentication for Agent model ${model.provider}/${model.id}`);
			const resume =
				resumeInput !== undefined
					? await resolveResume({
							input: resumeInput,
							tasks,
							sessionArtifactDir,
							hasParentSession,
							signal,
						})
					: undefined;
			const facts: TaskFact[] = [
				["Model", `${model.provider}/${model.id}`],
				["Thinking", thinking],
				["Directory", cwd],
				...(resume ? ([["Resumed from", resume.sourceId]] as const) : []),
			];
			const outcome = await tasks.execute<AgentToolDetails>({
				kind: "agent",
				label: "Agent",
				title: clipText((params.description?.trim() || params.prompt).replace(/\s+/gu, " ").trim(), 160),
				output: "report",
				input: { label: "Prompt", text: params.prompt, truncated: false },
				facts,
				concurrency: { key: "agent", limit },
				toolCallId,
				background: params.background,
				signal,
				onUpdate,
				run: (control) =>
					runWorker(control, {
						prompt: params.prompt,
						cwd,
						model,
						thinking,
						modelRuntime,
						projectTrusted,
						sessionArtifactDir,
						parentSession,
						resume,
					}),
			});
			if (outcome.kind === "result") return outcome.result;
			return handoffResult(outcome.task, outcome.reason === "detached");
		},
		...agentRenderers,
	});
}
