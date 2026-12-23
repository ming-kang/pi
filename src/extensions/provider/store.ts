/**
 * Op-based models.json editing store.
 *
 * Three states are tracked: `baseline` (last known disk content), pending
 * field-level ops, and `view` (baseline + ops, what the UI renders). Every
 * confirmed edit queues an op and schedules a save. A save re-reads the file
 * under a cross-process lock and applies the pending ops onto that freshest
 * content — unrelated external edits are preserved, a same-field race
 * resolves last-writer-wins, and ops targeting externally removed models
 * simply miss. The candidate is validated via ModelConfig on a temp file,
 * backed up once per session, and atomically renamed into place. Failed
 * saves keep the ops pending; closing offers retry or explicit discard.
 * Whole-snapshot blind overwrites are never performed.
 *
 * Saves edit the file's text in place (see jsonc-edit.ts), so comments,
 * trailing commas, key order, and formatting outside the changed fields
 * survive; a new file is written as two-space JSON.
 */

import { randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import lockfile from "proper-lockfile";
import { ModelConfig, type ModelsJsonProvider } from "../../core/model-config.ts";
import { withFileMutationQueue } from "../../core/tools/file-mutation-queue.ts";
import { stripJsonComments } from "../../utils/json.ts";
import { normalizePath } from "../../utils/paths.ts";
import { stripBom } from "../../utils/text.ts";
import { type ChatModelEntry, hasProviderSettings, isChatEntry } from "./configuration.ts";
import { formatError } from "./constants.ts";
import { DELETE, isPlainObject, jsonEquals, setPath } from "./json-fields.ts";
import { editJsonText } from "./jsonc-edit.ts";

export { DELETE, type DeleteMarker, jsonEquals } from "./json-fields.ts";

export interface ModelsJsonDocument {
	providers: Record<string, ModelsJsonProvider>;
	[key: string]: unknown;
}

interface OpBase {
	seq: number;
}
export interface SetFieldOp extends OpBase {
	kind: "set";
	providerId: string;
	/** Undefined for provider-level fields. */
	modelId?: string;
	/** Path within the provider/model object, e.g. ["compat", "allowEmptySignature"]. */
	path: readonly string[];
	value: unknown;
	createProvider: boolean;
}
export interface AddModelOp extends OpBase {
	kind: "addModel";
	providerId: string;
	model: ChatModelEntry;
	createProvider: boolean;
}
export interface RemoveModelOp extends OpBase {
	kind: "removeModel";
	providerId: string;
	modelId: string;
}
export interface RenameModelOp extends OpBase {
	kind: "renameModel";
	providerId: string;
	oldId: string;
	newId: string;
}
export interface RemoveProviderOp extends OpBase {
	kind: "removeProvider";
	providerId: string;
}
export type Op = SetFieldOp | AddModelOp | RemoveModelOp | RenameModelOp | RemoveProviderOp;

export type SaveResult =
	| { kind: "clean" }
	| { kind: "saved"; applied: number }
	| { kind: "invalid"; error: string }
	| { kind: "error"; error: string };

export type StoreLoad = { ok: true; store: ModelsJsonStore } | { ok: false; error: string };

interface DiskRead {
	exists: boolean;
	doc: ModelsJsonDocument;
	rawText?: string;
}

function cloneValue(value: unknown): unknown {
	return value === DELETE ? value : structuredClone(value);
}

async function readDocument(path: string): Promise<DiskRead> {
	let rawText: string;
	try {
		rawText = await readFile(path, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { exists: false, doc: { providers: {} } };
		throw error;
	}
	const parsed: unknown = JSON.parse(stripJsonComments(stripBom(rawText)));
	if (!isPlainObject(parsed)) throw new Error("models.json root must be a JSON object.");
	const doc = parsed as ModelsJsonDocument;
	if (!isPlainObject(doc.providers)) throw new Error('models.json "providers" must be an object.');
	return { exists: true, doc, rawText };
}

export class ModelsJsonStore {
	readonly path: string;
	private baseline: ModelsJsonDocument;
	private ops: Op[] = [];
	private view: ModelsJsonDocument;
	/** The view lags baseline+ops until the next read rebuilds it (see ensureView). */
	private viewDirty = false;
	private seq = 0;
	private backedUp = false;
	private batching = 0;
	private saveChain: Promise<void> = Promise.resolve();
	private readonly drafts = new Set<string>();
	private lastSaveResult: SaveResult = { kind: "clean" };
	/** Called after each save settles (success, conflict, or failure). */
	onSaveResult: ((result: SaveResult) => void) | undefined;

	private constructor(path: string, baseline: ModelsJsonDocument) {
		this.path = path;
		this.baseline = baseline;
		this.view = structuredClone(baseline);
	}

	static async load(path: string): Promise<StoreLoad> {
		let normalized = normalizePath(path);
		let disk: DiskRead;
		try {
			normalized = await realpath(normalized).catch((error: NodeJS.ErrnoException) => {
				if (error.code === "ENOENT") return normalized;
				throw error;
			});
			disk = await readDocument(normalized);
		} catch (error) {
			return { ok: false, error: `Failed to parse models.json: ${formatError(error)}\n\nFile: ${normalized}` };
		}
		if (disk.exists) {
			// Surface schema errors as a read-only state; never auto-overwrite an invalid file.
			const check = await ModelConfig.load(normalized);
			const validationError = check.getError();
			if (validationError) return { ok: false, error: validationError };
		}
		return { ok: true, store: new ModelsJsonStore(normalized, disk.doc) };
	}

	// ---------------------------------------------------------------------
	// View access (read-only for the UI; mutations go through the methods)
	// ---------------------------------------------------------------------

	getDoc(): ModelsJsonDocument {
		this.ensureView();
		return this.view;
	}

	getProviderIds(): string[] {
		this.ensureView();
		// Only materialized providers: a pending removeProvider has already dropped
		// the id from the view, and set/addModel ops materialize their provider in
		// ensureView, so re-deriving from ops would wrongly resurrect removals.
		return Object.keys(this.view.providers);
	}

	getProvider(providerId: string): ModelsJsonProvider | undefined {
		this.ensureView();
		return Object.hasOwn(this.view.providers, providerId) ? this.view.providers[providerId] : undefined;
	}

	/** Materialize a draft provider in the view without queueing an op (never written while empty). */
	ensureProviderView(providerId: string): void {
		this.ensureView();
		if (Object.hasOwn(this.view.providers, providerId)) return;
		this.drafts.add(providerId);
		this.viewDirty = true;
	}

	/** Provider present in the view but not yet on disk. */
	isDraftProvider(providerId: string): boolean {
		this.ensureView();
		return !Object.hasOwn(this.baseline.providers, providerId) && Object.hasOwn(this.view.providers, providerId);
	}

	getModels(providerId: string): ChatModelEntry[] {
		const provider = this.getProvider(providerId);
		return Array.isArray(provider?.models) ? provider.models.filter(isChatEntry) : [];
	}

	getModel(providerId: string, modelId: string): ChatModelEntry | undefined {
		return this.getModels(providerId).find((model) => model.id === modelId);
	}

	get pendingCount(): number {
		return this.ops.length;
	}

	/** Pending edits that the next save writes; a new provider's edits wait until it has a setting. */
	get writableCount(): number {
		return this.ops.filter((op) => this.isWritable(op, this.baseline)).length;
	}

	private isWritable(op: Op, saved: ModelsJsonDocument): boolean {
		const provider = this.getProvider(op.providerId);
		return (
			Object.hasOwn(saved.providers, op.providerId) ||
			!provider ||
			Object.keys(provider).length === 0 ||
			hasProviderSettings(op.providerId, provider)
		);
	}

	/** The latest save failed; pending edits remain available for retry. */
	get saveFailed(): boolean {
		return this.lastSaveResult.kind === "error" || this.lastSaveResult.kind === "invalid";
	}

	getPendingError(providerId?: string): string | undefined {
		const pending = this.ops.filter((op) => providerId === undefined || op.providerId === providerId);
		if (pending.length === 0) return undefined;
		if (this.lastSaveResult.kind === "error" || this.lastSaveResult.kind === "invalid")
			return this.lastSaveResult.error;
		return `${pending.length} change(s) are not saved; retry or discard before continuing.`;
	}

	retrySave(): void {
		if (this.ops.length > 0) this.scheduleSave();
	}

	/** Used only after flush, when the user explicitly discards unsaved edits. */
	discardPending(): void {
		this.ops = [];
		this.drafts.clear();
		this.viewDirty = true;
	}

	// ---------------------------------------------------------------------
	// Mutations (queue an op, refresh the view, schedule a save)
	// ---------------------------------------------------------------------

	private enqueue(op: Op): void {
		this.ops.push(op);
		// Rebuilding baseline+ops here would make a batch of N ops quadratic;
		// the next read (or the save's isWritable check) rebuilds once instead.
		this.viewDirty = true;
		this.scheduleSave();
	}

	private nextSeq(): number {
		return ++this.seq;
	}

	setProviderField(providerId: string, path: readonly string[], value: unknown): void {
		if (path.length === 0) return;
		this.enqueue({
			kind: "set",
			seq: this.nextSeq(),
			providerId,
			path,
			value: cloneValue(value),
			createProvider: !Object.hasOwn(this.baseline.providers, providerId),
		});
	}

	setModelField(providerId: string, modelId: string, path: readonly string[], value: unknown): void {
		if (path.length === 0) return;
		this.enqueue({
			kind: "set",
			seq: this.nextSeq(),
			providerId,
			modelId,
			path,
			value: cloneValue(value),
			createProvider: !Object.hasOwn(this.baseline.providers, providerId),
		});
	}

	addModel(providerId: string, model: ChatModelEntry): void {
		this.enqueue({
			kind: "addModel",
			seq: this.nextSeq(),
			providerId,
			model: structuredClone(model),
			createProvider: !Object.hasOwn(this.baseline.providers, providerId),
		});
	}

	removeModel(providerId: string, modelId: string): void {
		this.enqueue({
			kind: "removeModel",
			seq: this.nextSeq(),
			providerId,
			modelId,
		});
	}

	async renameModel(providerId: string, oldId: string, newId: string): Promise<string | undefined> {
		await this.flush();
		const pendingError = this.getPendingError(providerId);
		if (pendingError) return pendingError;
		const before = this.getModel(providerId, oldId);
		if (!before) return "The model no longer exists.";
		const seq = this.nextSeq();
		this.enqueue({
			kind: "renameModel",
			seq,
			providerId,
			oldId,
			newId,
		});
		await this.flush();
		if (this.ops.some((op) => op.seq === seq)) {
			// The save failed; drop the rename rather than surprising the user later.
			this.ops = this.ops.filter((op) => op.seq !== seq);
			this.viewDirty = true;
			return this.getPendingError(providerId) ?? "Failed to save models.json.";
		}
		// A settled rename can still have missed when the model moved on disk; never
		// adopt an unrelated model that already uses the destination id.
		const renamed = this.getModel(providerId, newId);
		return renamed && jsonEquals(renamed, { ...before, id: newId })
			? undefined
			: "The model changed on disk; reopen it before renaming.";
	}

	removeProvider(providerId: string): void {
		this.enqueue({
			kind: "removeProvider",
			seq: this.nextSeq(),
			providerId,
		});
	}

	/** Queue several ops but schedule a single save (batch import, built-in data apply). */
	batch(mutate: () => void): void {
		this.batching++;
		try {
			mutate();
		} finally {
			this.batching--;
		}
		if (this.ops.length > 0) this.scheduleSave();
	}

	/** Drop all pending ops targeting a draft provider (used when leaving its editor untouched). */
	discardProviderDraft(providerId: string): void {
		this.drafts.delete(providerId);
		if (Object.hasOwn(this.baseline.providers, providerId)) return;
		this.ops = this.ops.filter((op) => op.providerId !== providerId);
		this.viewDirty = true;
	}

	// ---------------------------------------------------------------------
	// View computation
	// ---------------------------------------------------------------------

	/** Rebuild the lazily-dirtied view; every view reader goes through here first. */
	private ensureView(): void {
		if (!this.viewDirty) return;
		const view = structuredClone(this.baseline);
		for (const id of this.drafts) ensureProvider(view, id);
		for (const op of this.ops) applyOp(view, op);
		this.view = view;
		this.viewDirty = false;
	}

	// ---------------------------------------------------------------------
	// Saving
	// ---------------------------------------------------------------------

	private scheduleSave(): void {
		if (this.batching > 0) return;
		this.saveChain = this.saveChain
			.catch(() => {})
			.then(async () => {
				const result = await this.save();
				this.lastSaveResult = result;
				if (result.kind !== "clean") this.onSaveResult?.(result);
			});
	}

	/** Wait for all scheduled saves; the settled result of the last save, if any. */
	async flush(): Promise<void> {
		let pending: Promise<void>;
		do {
			pending = this.saveChain;
			await pending;
		} while (pending !== this.saveChain);
	}

	private async save(): Promise<SaveResult> {
		if (this.ops.length === 0) return { kind: "clean" };
		try {
			return await withFileMutationQueue(this.path, async () => {
				await mkdir(dirname(this.path), { recursive: true });
				let compromised: Error | undefined;
				const release = await lockfile.lock(this.path, {
					realpath: false,
					stale: 30_000,
					retries: { retries: 20, factor: 1.2, minTimeout: 50, maxTimeout: 250 },
					onCompromised: (error) => {
						compromised = error;
					},
				});
				let result: SaveResult;
				try {
					result = await this.saveLocked(() => {
						if (compromised) throw compromised;
					});
				} catch (error) {
					result = { kind: "error", error: `Failed to save models.json: ${formatError(error)}` };
				}
				try {
					await release();
				} catch (error) {
					if (!compromised && result.kind !== "error" && result.kind !== "invalid") {
						result = { kind: "error", error: `Could not release the models.json lock: ${formatError(error)}` };
					}
				}
				return result;
			});
		} catch (error) {
			return { kind: "error", error: `Failed to access models.json for saving: ${formatError(error)}` };
		}
	}

	private async saveLocked(assertLock: () => void): Promise<SaveResult> {
		const tempPath = join(dirname(this.path), `.models.${randomUUID()}.tmp`);
		try {
			assertLock();
			let disk: DiskRead;
			try {
				disk = await readDocument(this.path);
			} catch (error) {
				// Never clobber a file we cannot parse.
				return { kind: "error", error: `models.json changed on disk and is unreadable: ${formatError(error)}` };
			}
			const working = structuredClone(disk.doc);
			const batch = this.ops.filter((op) => this.isWritable(op, disk.doc));
			// Apply blindly onto the freshest disk content: unrelated external
			// edits are preserved, a same-field race resolves last-writer-wins,
			// and ops targeting externally removed models simply miss.
			for (const op of batch) applyOp(working, op);
			pruneEmptyNewProviders(working, disk.doc);
			const settle = () => {
				const settled = new Set(batch.map((op) => op.seq));
				this.ops = this.ops.filter((op) => !settled.has(op.seq));
				this.viewDirty = true;
			};
			if (jsonEquals(working, disk.doc)) {
				// Ops cancelled each other out or already matched disk; nothing to write.
				this.baseline = disk.doc;
				settle();
				return { kind: "saved", applied: batch.length };
			}
			const candidate =
				disk.rawText === undefined
					? `${JSON.stringify(working, null, 2)}\n`
					: editJsonText(disk.rawText, disk.doc, working);
			await writeFile(tempPath, candidate, { encoding: "utf8", mode: 0o600 });
			const check = await ModelConfig.load(tempPath);
			const validationError = check.getError();
			if (validationError) {
				return { kind: "invalid", error: validationError };
			}
			const latest = await readDocument(this.path);
			if (latest.exists !== disk.exists || latest.rawText !== disk.rawText) {
				throw new Error("models.json changed while saving; the edits were kept for retry.");
			}
			if (!this.backedUp && disk.exists && disk.rawText !== undefined) {
				// Write the backup to a temp file and rename it into place so a failure
				// cannot truncate or remove the last known good backup; clean up the
				// temp on any error. Only the first save of a session backs up.
				const backupPath = `${this.path}.bak`;
				const backupTemp = `${this.path}.${randomUUID()}.bak.tmp`;
				try {
					await writeFile(backupTemp, disk.rawText, { encoding: "utf8", mode: 0o600 });
					await rename(backupTemp, backupPath);
				} catch (error) {
					await rm(backupTemp, { force: true }).catch(() => {});
					throw error;
				}
				this.backedUp = true;
			}
			assertLock();
			await rename(tempPath, this.path);
			this.baseline = working;
			settle();
			return { kind: "saved", applied: batch.length };
		} finally {
			await rm(tempPath, { force: true }).catch(() => {});
		}
	}
}

// -------------------------------------------------------------------------
// Op application
// -------------------------------------------------------------------------

function ensureProvider(doc: ModelsJsonDocument, providerId: string): Record<string, unknown> {
	const existing = Object.hasOwn(doc.providers, providerId) ? doc.providers[providerId] : undefined;
	if (existing) return existing;
	const created: Record<string, unknown> = {};
	Object.defineProperty(doc.providers, providerId, {
		value: created,
		writable: true,
		enumerable: true,
		configurable: true,
	});
	return created;
}

function isChatModel(entry: Record<string, unknown>, modelId: string | undefined): boolean {
	return isChatEntry(entry) && entry.id === modelId;
}

function applyOp(doc: ModelsJsonDocument, op: Op): void {
	switch (op.kind) {
		case "set": {
			const provider = ensureProvider(doc, op.providerId);
			if (op.modelId === undefined) {
				setPath(provider, op.path, op.value);
				return;
			}
			const models = Array.isArray(provider.models) ? (provider.models as Record<string, unknown>[]) : [];
			const model = models.find((entry) => isChatModel(entry, op.modelId));
			if (model) setPath(model, op.path, op.value);
			return;
		}
		case "addModel": {
			const provider = ensureProvider(doc, op.providerId);
			const models = Array.isArray(provider.models) ? (provider.models as Record<string, unknown>[]) : [];
			const index = models.findIndex((entry) => isChatModel(entry, op.model.id));
			const clone = structuredClone(op.model) as Record<string, unknown>;
			if (index >= 0) models[index] = clone;
			else models.push(clone);
			provider.models = models;
			return;
		}
		case "removeModel": {
			const provider = doc.providers[op.providerId] as Record<string, unknown> | undefined;
			const models = Array.isArray(provider?.models) ? (provider.models as Record<string, unknown>[]) : undefined;
			if (!provider || !models) return;
			provider.models = models.filter((entry) => !isChatModel(entry, op.modelId));
			return;
		}
		case "renameModel": {
			const provider = doc.providers[op.providerId] as Record<string, unknown> | undefined;
			const models = Array.isArray(provider?.models) ? (provider.models as Record<string, unknown>[]) : undefined;
			if (!models) return;
			const model = models.find((entry) => isChatModel(entry, op.oldId));
			if (model && !models.some((entry) => isChatModel(entry, op.newId))) model.id = op.newId;
			return;
		}
		case "removeProvider": {
			delete doc.providers[op.providerId];
			return;
		}
	}
}

/** Remove providers the ops materialized but which ended up with no keys (self-cancelled drafts). */
function pruneEmptyNewProviders(working: ModelsJsonDocument, disk: ModelsJsonDocument): void {
	for (const [providerId, provider] of Object.entries(working.providers)) {
		if (Object.hasOwn(disk.providers, providerId)) continue;
		if (isPlainObject(provider) && Object.keys(provider).length === 0) delete working.providers[providerId];
	}
}
