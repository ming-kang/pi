import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModelsJsonStore } from "../../src/extensions/provider/store.ts";

/** Write `doc` as models.json in a fresh temp directory and load its store. Cleanup stays with the caller. */
export async function loadTempProviderStore(
	prefix: string,
	doc: unknown,
): Promise<{ store: ModelsJsonStore; directory: string }> {
	const directory = await mkdtemp(join(tmpdir(), prefix));
	const path = join(directory, "models.json");
	await writeFile(path, JSON.stringify(doc));
	const loaded = await ModelsJsonStore.load(path);
	if (!loaded.ok) throw new Error(loaded.error);
	return { store: loaded.store, directory };
}
