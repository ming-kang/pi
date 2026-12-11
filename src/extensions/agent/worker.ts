import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Model } from "@earendil-works/pi-ai/compat";
import type { ModelRuntime } from "../../core/model-runtime.ts";
import type { TaskCompletion, TaskControl, TaskTerminalStatus } from "../../core/tasks/types.ts";
import { clipText } from "./activity.ts";
import { removeTranscript } from "./artifacts.ts";
import { AgentProgress } from "./progress.ts";
import { finalReport } from "./report.ts";
import type { ResolvedResume } from "./resume.ts";
import type { AgentToolDetails } from "./types.ts";
import { createWorkerSession, type WorkerSession } from "./worker-session.ts";

const WORKER_TOOLS = ["read", "bash", "edit", "write"];

export interface AgentRequest {
	prompt: string;
	cwd: string;
	model: Model<any>;
	thinking: ThinkingLevel;
	modelRuntime: ModelRuntime;
	projectTrusted: boolean;
	/** The launching session's artifacts directory; without one (unsaved session) nothing is kept. */
	sessionArtifactDir?: string;
	/** The launching session file, recorded as the transcript's parent. */
	parentSession?: string;
	/** Source Agent transcript to fork when continuing an earlier Agent run. */
	resume?: ResolvedResume;
}

function workerPrompt(base: string | undefined): string {
	return [
		base,
		"You are an Agent completing one delegated task in an isolated session. The first user message is the initial briefing from your caller; any subsequent user message is a follow-up instruction from the same caller continuing this session. You cannot see the caller's conversation or ask it questions. If the briefing is ambiguous, choose a reasonable interpretation within scope and report it; stop only when ambiguity blocks meaningful progress.",
		"Use the assigned working directory and stay within the requested scope. Complete the task fully without expanding it. If the briefing asks only for investigation, do not modify files. Use read for known paths and bash for discovery, search, and shell commands. Prefer editing existing files; create new files only when the task requires them, and never create documentation or report files unless explicitly requested. Do not delegate or start background work. Run required commands in the foreground and wait for them.",
		"Your final message is the only output returned to the caller. Answer the latest instruction concisely without repeating unchanged findings from earlier turns unless asked. Lead with the outcome, then include essential findings, files changed if any, verification actually run and its result, and blockers or remaining risks. Cite workspace-relative paths with line numbers when useful. Respect any length limit in the briefing and omit process narration.",
	]
		.filter((part): part is string => Boolean(part?.trim()))
		.join("\n\n");
}

/** Run one delegated task in an isolated session and settle it with a self-contained report. */
export async function runWorker(
	control: TaskControl<AgentToolDetails>,
	request: AgentRequest,
): Promise<TaskCompletion<AgentToolDetails>> {
	const { signal } = control;
	const progress = new AgentProgress(control, request.cwd);
	let worker: WorkerSession | undefined;
	let unsubscribe: (() => void) | undefined;
	const abort = () => {
		void worker?.session.abort().catch(() => {});
	};
	signal.addEventListener("abort", abort, { once: true });
	let status: TaskTerminalStatus;
	let error: string | undefined;
	try {
		worker = await createWorkerSession({
			taskId: control.id,
			cwd: request.cwd,
			model: request.model,
			thinkingLevel: request.thinking,
			modelRuntime: request.modelRuntime,
			projectTrusted: request.projectTrusted,
			systemPrompt: workerPrompt,
			tools: WORKER_TOOLS,
			sessionArtifactDir: request.sessionArtifactDir,
			parentSession: request.parentSession,
			resumeFrom: request.resume?.transcriptPath,
			resumeSnapshot: request.resume?.snapshot,
			signal,
		});
		unsubscribe = worker.session.subscribe((event) => {
			// Cancellation during prompt preflight can precede the run's own abort controller.
			if (event.type === "agent_start" && signal.aborted) abort();
			else progress.handle(event);
		});
		progress.publish();
		control.accept();
		signal.throwIfAborted();
		await worker.session.prompt(request.prompt, { expandPromptTemplates: false });
		({ status, error } = progress.outcome());
	} catch (caught) {
		status = signal.aborted ? "cancelled" : "failed";
		error =
			status === "cancelled"
				? "Agent cancelled."
				: clipText(caught instanceof Error ? caught.message : String(caught), 4096);
	} finally {
		signal.removeEventListener("abort", abort);
		unsubscribe?.();
		worker?.dispose();
	}
	if (worker?.forked && !progress.hasNewTurn) await removeTranscript(worker.artifacts);
	const report = await finalReport(control, progress.reportText(), error, worker?.artifacts);
	return progress.complete(status, error, report, worker?.artifacts);
}
