import { join } from "node:path";
import {
	isTaskTerminal,
	TASKS_TOOL_NAME,
	TaskLookupError,
	type TaskSnapshot,
	type TasksContext,
} from "../../core/tasks/types.ts";
import { isPathInsideDir, listSavedAgentDirs, readTranscript, type TranscriptSnapshot } from "./artifacts.ts";

const RESUME_ID_PATTERN = /^[A-Za-z0-9-]+$/;
const AGENT_ID_PREFIX = "agent-";
const AMBIGUOUS_MATCH_LIMIT = 10;
const STOPPING_WAIT_TIMEOUT_MS = 5000;

export interface ResolvedResume {
	sourceId: string;
	transcriptPath: string;
	/** The validated preflight read, reused to fork so the source is read and parsed once. */
	snapshot: TranscriptSnapshot;
}

export interface ResolveResumeOptions {
	input: string;
	tasks: TasksContext;
	sessionArtifactDir: string | undefined;
	hasParentSession: boolean;
	signal?: AbortSignal;
	stoppingTimeoutMs?: number;
}

/** Validate and trim a resume ID/prefix synchronously before doing any async work. */
export function normalizeResumeInput(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed || !RESUME_ID_PATTERN.test(trimmed)) {
		throw new Error(`Invalid Agent resume ID "${raw}". Pass a full Agent ID or alphanumeric prefix.`);
	}
	const suffix = trimmed.startsWith(AGENT_ID_PREFIX) ? trimmed.slice(AGENT_ID_PREFIX.length) : trimmed;
	if (!suffix) {
		throw new Error(`Invalid Agent resume ID "${raw}". Provide an Agent ID or prefix after "${AGENT_ID_PREFIX}".`);
	}
	return trimmed;
}

/** Exact task lookup without TaskRuntime.get()'s prefix fallback. */
export function findExactTask(tasks: TasksContext, id: string): TaskSnapshot | undefined {
	try {
		const task = tasks.get(id);
		return task.id === id ? task : undefined;
	} catch {
		return undefined;
	}
}

/** Return every runtime task matching `input` (including off-branch records and ambiguous prefixes). */
function lookupRuntimeMatches(tasks: TasksContext, input: string): TaskSnapshot[] {
	try {
		return [tasks.get(input)];
	} catch (error) {
		return error instanceof TaskLookupError ? error.matches : [];
	}
}

function matchesAgentPrefix(id: string, input: string): boolean {
	return id.startsWith(input) || id.slice(AGENT_ID_PREFIX.length).startsWith(input);
}

async function waitForTaskSettled(
	tasks: TasksContext,
	id: string,
	signal: AbortSignal | undefined,
	timeoutMs: number,
): Promise<void> {
	const isSettled = () => {
		const task = findExactTask(tasks, id);
		return !task || isTaskTerminal(task.status);
	};
	if (isSettled()) return;
	if (tasks.closed) throw new Error("Task service is closed.");
	signal?.throwIfAborted();
	await new Promise<void>((resolve, reject) => {
		let finished = false;
		const done = (error?: unknown) => {
			if (finished) return;
			finished = true;
			clearTimeout(timer);
			unsubscribe();
			signal?.removeEventListener("abort", onAbort);
			if (error) reject(error);
			else resolve();
		};
		const onAbort = () => done(signal?.reason ?? new Error("Agent resume cancelled."));
		const timer = setTimeout(
			() => done(new Error(`Agent "${id}" is still stopping; wait a moment and try resuming again.`)),
			timeoutMs,
		);
		// Subscribe before rechecking state so a settlement right after entry cannot be missed.
		const unsubscribe = tasks.subscribe((event) => {
			if (event.kind !== "lifecycle" || (event.taskId && event.taskId !== id)) return;
			if (isSettled()) done();
			else if (tasks.closed) done(new Error("Task service is closed."));
		});
		signal?.addEventListener("abort", onAbort, { once: true });
		if (isSettled()) done();
		else if (tasks.closed) done(new Error("Task service is closed."));
		else if (signal?.aborted) onAbort();
	});
}

/** Resolve, gate, wait if stopping, and read-only preflight a source Agent before creating a new Task. */
export async function resolveResume(options: ResolveResumeOptions): Promise<ResolvedResume> {
	const { tasks, sessionArtifactDir, hasParentSession, signal } = options;
	const input = normalizeResumeInput(options.input);
	if (!sessionArtifactDir) {
		throw new Error("Cannot resume an Agent in an unsaved session (--no-session). Start a fresh Agent instead.");
	}

	const runtimeMatches = lookupRuntimeMatches(tasks, input);
	const explicitNonAgents = runtimeMatches.filter(
		(task) => task.kind !== "agent" && (task.id === input || input.startsWith(`${task.kind}-`)),
	);
	if (explicitNonAgents.length === 1) {
		const task = explicitNonAgents[0]!;
		throw new Error(`Task "${task.id}" is a ${task.label} task, not an Agent; only Agent tasks can be resumed.`);
	}
	if (explicitNonAgents.length > 1) {
		const label = explicitNonAgents[0]!.label;
		throw new Error(`"${input}" matches ${label} tasks, not an Agent; only Agent tasks can be resumed.`);
	}

	const runtimeAgents = runtimeMatches.filter((task) => task.kind === "agent");
	const savedDirs = await listSavedAgentDirs(sessionArtifactDir);
	const savedById = new Map(savedDirs.map((dir) => [dir.id, dir]));

	const exactId = input.startsWith(AGENT_ID_PREFIX) ? input : `${AGENT_ID_PREFIX}${input}`;
	let sourceId: string;
	if (runtimeAgents.some((task) => task.id === exactId) || savedById.has(exactId)) {
		sourceId = exactId;
	} else {
		const pool = new Set<string>();
		for (const dir of savedDirs) {
			if (dir.hasTranscript) pool.add(dir.id);
		}
		for (const task of runtimeAgents) {
			if (!isTaskTerminal(task.status) || savedById.get(task.id)?.hasTranscript) pool.add(task.id);
		}
		const matches = [...pool].filter((id) => matchesAgentPrefix(id, input)).sort();
		if (matches.length === 0) {
			const forkNote = hasParentSession
				? " Sessions created via /fork or /clone do not inherit Agent artifacts from the parent session."
				: "";
			throw new Error(`No Agent task matching "${input}" in this session.${forkNote}`);
		}
		if (matches.length > 1) {
			const shown = matches.slice(0, AMBIGUOUS_MATCH_LIMIT).join(", ");
			const extra =
				matches.length > AMBIGUOUS_MATCH_LIMIT ? ` (+${matches.length - AMBIGUOUS_MATCH_LIMIT} more)` : "";
			throw new Error(
				`Ambiguous Agent ID "${input}" matches ${matches.length} Agents: ${shown}${extra}. Provide a longer prefix or full ID.`,
			);
		}
		sourceId = matches[0]!;
	}

	const live = findExactTask(tasks, sourceId);
	if (live) {
		if (live.status === "queued" || live.status === "running") {
			throw new Error(
				`Agent "${sourceId}" is still ${live.status}; wait for it to finish or stop it with ${TASKS_TOOL_NAME} kill before resuming.`,
			);
		}
		if (live.status === "stopping") {
			await waitForTaskSettled(tasks, sourceId, signal, options.stoppingTimeoutMs ?? STOPPING_WAIT_TIMEOUT_MS);
		}
	}

	const transcriptPath = join(sessionArtifactDir, "agents", sourceId, "transcript.jsonl");
	if (!isPathInsideDir(transcriptPath, sessionArtifactDir)) {
		throw new Error(`Invalid Agent ID "${sourceId}".`);
	}
	let snapshot: TranscriptSnapshot;
	try {
		snapshot = await readTranscript(transcriptPath, { signal });
	} catch (error) {
		if (signal?.aborted) throw signal.reason ?? error;
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			throw new Error(
				`Agent "${sourceId}" has no saved transcript and cannot be resumed. Start a fresh Agent instead.`,
			);
		}
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(`Agent "${sourceId}" transcript cannot be resumed: ${detail}`);
	}

	return { sourceId, transcriptPath, snapshot };
}
