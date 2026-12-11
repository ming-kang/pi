import { type Dirent, existsSync } from "node:fs";
import { mkdir, readdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import {
	CURRENT_SESSION_VERSION,
	migrateSessionEntries,
	parseSessionEntries,
	type SessionEntry,
	type SessionHeader,
} from "../../core/session-manager.ts";

const TRANSCRIPT_FILE_MODE = 0o600;
const AGENT_DIR_PATTERN = /^agent-[A-Za-z0-9-]+$/;

/** Files one Agent task keeps beside the session that launched it, so they outlive Tasks retention and restore. */
export interface AgentArtifacts {
	dir: string;
	reportPath: string;
	transcriptPath: string;
	/** The launching session file, recorded as the transcript's parent. */
	parentSession?: string;
}

export interface SavedAgentDir {
	id: string;
	hasTranscript: boolean;
}

export interface TranscriptSnapshot {
	header: SessionHeader;
	entries: SessionEntry[];
	lastModel?: { provider: string; modelId: string };
}

export function isPathInsideDir(filePath: string, rootDir: string): boolean {
	const rel = relative(resolve(rootDir), resolve(filePath));
	return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

/** `<session artifacts>/agents/<taskId>/`, created on demand; undefined when the session is not persisted or the directory is unavailable. */
export async function prepareArtifacts(
	sessionArtifactDir: string | undefined,
	taskId: string,
	parentSession: string | undefined,
): Promise<AgentArtifacts | undefined> {
	if (!sessionArtifactDir) return undefined;
	const dir = join(sessionArtifactDir, "agents", taskId);
	try {
		await mkdir(dir, { recursive: true });
	} catch {
		return undefined;
	}
	return { dir, reportPath: join(dir, "report.md"), transcriptPath: join(dir, "transcript.jsonl"), parentSession };
}

/** The transcript path once the child session has written it; a run that failed before its first message has none. */
export function savedTranscript(artifacts: AgentArtifacts | undefined): string | undefined {
	return artifacts && existsSync(artifacts.transcriptPath) ? artifacts.transcriptPath : undefined;
}

export async function listSavedAgentDirs(sessionArtifactDir: string): Promise<SavedAgentDir[]> {
	const agentsDir = join(sessionArtifactDir, "agents");
	let entries: Dirent[];
	try {
		entries = await readdir(agentsDir, { withFileTypes: true });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
	const dirs: SavedAgentDir[] = [];
	for (const entry of entries) {
		if (!entry.isDirectory() || !AGENT_DIR_PATTERN.test(entry.name)) continue;
		dirs.push({
			id: entry.name,
			hasTranscript: existsSync(join(agentsDir, entry.name, "transcript.jsonl")),
		});
	}
	return dirs;
}

/** Read and validate an Agent transcript strictly read-only, migrating legacy entries in memory only. */
export async function readTranscript(
	transcriptPath: string,
	options?: { signal?: AbortSignal },
): Promise<TranscriptSnapshot> {
	options?.signal?.throwIfAborted();
	const content = await readFile(transcriptPath, { encoding: "utf8", signal: options?.signal });
	const raw = parseSessionEntries(content);
	const first = raw[0];
	if (!first || first.type !== "session" || typeof first.id !== "string" || !first.id) {
		throw new Error(`Invalid Agent transcript: missing session header in ${transcriptPath}`);
	}
	const hasConversation = raw.some(
		(entry) => entry.type === "message" && (entry.message.role === "user" || entry.message.role === "assistant"),
	);
	if (!hasConversation) {
		throw new Error(`Invalid Agent transcript: no conversation messages in ${transcriptPath}`);
	}
	migrateSessionEntries(raw);
	const header = raw[0] as SessionHeader;
	const entries = raw.slice(1).filter((entry): entry is SessionEntry => entry.type !== "session");
	let lastModel: { provider: string; modelId: string } | undefined;
	for (let index = entries.length - 1; index >= 0; index--) {
		const entry = entries[index]!;
		if (
			entry.type === "message" &&
			entry.message.role === "assistant" &&
			typeof entry.message.provider === "string" &&
			typeof entry.message.model === "string"
		) {
			lastModel = { provider: entry.message.provider, modelId: entry.message.model };
			break;
		}
	}
	return { header, entries, lastModel };
}

/** Fork a source Agent transcript into a new immutable transcript file without modifying the source. */
export async function forkTranscript(
	sourcePath: string,
	targetPath: string,
	cwd: string,
	sessionId: string,
	snapshot?: TranscriptSnapshot,
): Promise<SessionHeader> {
	const loaded = snapshot ?? (await readTranscript(sourcePath));
	const header: SessionHeader = {
		type: "session",
		version: CURRENT_SESSION_VERSION,
		id: sessionId,
		timestamp: new Date().toISOString(),
		cwd: resolve(cwd),
		parentSession: resolve(sourcePath),
	};
	function* lines(): Generator<string> {
		yield `${JSON.stringify(header)}\n`;
		for (const entry of loaded.entries) yield `${JSON.stringify(entry)}\n`;
	}
	await writeFile(targetPath, lines(), { flag: "wx", mode: TRANSCRIPT_FILE_MODE });
	return header;
}

export async function removeTranscript(artifacts: AgentArtifacts | undefined): Promise<void> {
	if (!artifacts) return;
	await unlink(artifacts.transcriptPath).catch(() => {});
}

export async function removeEmptyArtifactDir(artifacts: AgentArtifacts | undefined): Promise<void> {
	if (!artifacts) return;
	await rmdir(artifacts.dir).catch(() => {});
}
