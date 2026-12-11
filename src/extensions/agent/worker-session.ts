import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { uuidv7 } from "@earendil-works/pi-ai";
import type { Model } from "@earendil-works/pi-ai/compat";
import { getAgentDir } from "../../config.ts";
import type { AgentSession } from "../../core/agent-session.ts";
import type { ModelRuntime } from "../../core/model-runtime.ts";
import { DefaultResourceLoader } from "../../core/resource-loader.ts";
import { createAgentSession } from "../../core/sdk.ts";
import { assertValidSessionId, SessionManager } from "../../core/session-manager.ts";
import { SettingsManager } from "../../core/settings-manager.ts";
import { raceWithAbortSignal } from "../../utils/abort.ts";
import {
	type AgentArtifacts,
	forkTranscript,
	prepareArtifacts,
	readTranscript,
	removeEmptyArtifactDir,
	removeTranscript,
	type TranscriptSnapshot,
} from "./artifacts.ts";

/**
 * Reused session IDs currently leased by running resumed workers. A source Agent must settle and
 * dispose before it can be resumed, so cold starts never collide with this set; leasing only reused
 * IDs keeps sequential same-model resumes on one cache key while concurrent forks split safely.
 */
const activeResumedSessionIds = new Set<string>();

function isValidSessionId(id: string): boolean {
	try {
		assertValidSessionId(id);
		return true;
	} catch {
		return false;
	}
}

function tryLeaseSessionId(id: string): (() => void) | undefined {
	if (!isValidSessionId(id) || activeResumedSessionIds.has(id)) return undefined;
	activeResumedSessionIds.add(id);
	let released = false;
	return () => {
		if (released) return;
		released = true;
		activeResumedSessionIds.delete(id);
	};
}

export interface WorkerSessionOptions {
	taskId: string;
	cwd: string;
	model: Model<any>;
	thinkingLevel: ThinkingLevel;
	modelRuntime: ModelRuntime;
	/** The parent's trust decision; project settings apply only when it is true. */
	projectTrusted: boolean;
	/** Builds the system prompt from the base prompt Pi would otherwise use. */
	systemPrompt: (base: string | undefined) => string;
	tools: string[];
	/** The launching session's artifacts directory; without one (unsaved session) nothing is kept. */
	sessionArtifactDir?: string;
	/** The launching session file, recorded as the transcript's parent for fresh runs. */
	parentSession?: string;
	/** Source Agent transcript path to fork when resuming a settled Agent. */
	resumeFrom?: string;
	/** Validated snapshot from resume preflight; when present the source is not read again. */
	resumeSnapshot?: TranscriptSnapshot;
	signal?: AbortSignal;
}

export interface WorkerSession {
	session: AgentSession;
	artifacts?: AgentArtifacts;
	/** True when this session forked a source transcript onto disk before its first new turn. */
	forked: boolean;
	/** Dispose the child session and always release any reused sessionId lease. */
	dispose(): void;
}

/**
 * A self-contained child session for one Agent worker: no extensions, skills, prompt templates
 * or themes, a detached settings snapshot without cache warming, a transcript that is in memory unless
 * a saved session is active, and no background tasks. Artifacts are prepared only after resource
 * loading passes, and setup cancellation or failure rolls back session, lease, and forked transcript.
 */
export async function createWorkerSession(options: WorkerSessionOptions): Promise<WorkerSession> {
	const { signal } = options;
	signal?.throwIfAborted();
	const agentDir = getAgentDir();
	const prepare = async () => {
		const source = SettingsManager.create(options.cwd, agentDir, { projectTrusted: options.projectTrusted });
		const resourceLoader = new DefaultResourceLoader({
			cwd: options.cwd,
			agentDir,
			settingsManager: source,
			noExtensions: true,
			noSkills: true,
			noPromptTemplates: true,
			noThemes: true,
			systemPromptOverride: options.systemPrompt,
		});
		await resourceLoader.reload();
		// Resource discovery can reload its source; execution owns a detached snapshot, never that source.
		const settingsManager = SettingsManager.inMemory(
			{ ...source.getGlobalSettings(), cacheWarming: "off" },
			{ projectTrusted: options.projectTrusted },
		);
		settingsManager.applyOverrides(source.getProjectSettings());
		return { resourceLoader, settingsManager };
	};
	const { resourceLoader, settingsManager } = await raceWithAbortSignal(prepare(), signal);
	signal?.throwIfAborted();

	const artifacts = await prepareArtifacts(options.sessionArtifactDir, options.taskId, options.parentSession);
	let releaseLease: (() => void) | undefined;
	let session: AgentSession | undefined;
	let forked = false;
	try {
		let sessionManager: SessionManager;
		if (options.resumeFrom) {
			if (!artifacts) {
				throw new Error("Cannot resume Agent: failed to prepare session artifacts directory.");
			}
			const source = options.resumeSnapshot ?? (await readTranscript(options.resumeFrom, { signal }));
			signal?.throwIfAborted();
			const sameModel =
				source.lastModel?.provider === options.model.provider && source.lastModel?.modelId === options.model.id;
			releaseLease = sameModel ? tryLeaseSessionId(source.header.id) : undefined;
			const sessionId = releaseLease ? source.header.id : uuidv7();
			await forkTranscript(options.resumeFrom, artifacts.transcriptPath, options.cwd, sessionId, source);
			forked = true;
			sessionManager = SessionManager.open(artifacts.transcriptPath, undefined, options.cwd);
		} else {
			sessionManager = artifacts
				? SessionManager.createAt(artifacts.transcriptPath, options.cwd, {
						parentSession: artifacts.parentSession,
					})
				: SessionManager.inMemory(options.cwd);
		}
		// Adopt the created session before checking cancellation; never race away its cleanup handle.
		const created = await createAgentSession({
			cwd: options.cwd,
			agentDir,
			modelRuntime: options.modelRuntime,
			model: options.model,
			thinkingLevel: options.thinkingLevel,
			backgroundAllowed: false,
			resourceLoader,
			settingsManager,
			sessionManager,
			tools: options.tools,
		});
		session = created.session;
		if (signal?.aborted) {
			throw signal.reason ?? new Error("Session creation cancelled.");
		}
	} catch (error) {
		try {
			session?.dispose();
		} catch {
			// Preserve the original setup/cancellation error and still release the lease.
		} finally {
			releaseLease?.();
		}
		if (options.resumeFrom) await removeTranscript(artifacts);
		await removeEmptyArtifactDir(artifacts);
		throw error;
	}

	const ownedSession = session;
	return {
		session: ownedSession,
		artifacts,
		forked,
		dispose() {
			try {
				ownedSession.dispose();
			} catch {
				// Best-effort worker cleanup; never discard a settled report or leak the lease.
			} finally {
				releaseLease?.();
			}
		},
	};
}
