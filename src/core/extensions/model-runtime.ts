import type { ModelRuntime } from "../model-runtime.ts";
import type { SettingsManager } from "../settings-manager.ts";
import type { LoadExtensionsResult, ModelRuntimeEvent } from "./types.ts";

const initialized = new WeakMap<LoadExtensionsResult, ModelRuntime>();

/** The CLI resolves models before creating a session; SDK callers can skip that phase entirely. */
export async function initializeModelRuntime(
	result: LoadExtensionsResult,
	modelRuntime: ModelRuntime,
	settings: SettingsManager,
): Promise<void> {
	if (initialized.get(result) === modelRuntime) return;
	const event: ModelRuntimeEvent = {
		type: "model_runtime",
		modelRuntime,
		getDeviceId: () => settings.getOrCreateDeviceId(),
		getExtensionSettings: (namespace) => settings.getExtensionSettings(namespace),
		setExtensionSettings: (namespace, value) => settings.setExtensionSettings(namespace, value),
	};
	for (const extension of result.extensions) {
		for (const handler of extension.handlers.get(event.type) ?? []) {
			try {
				await handler(event);
			} catch (error) {
				result.errors.push({ path: extension.path, error: error instanceof Error ? error.message : String(error) });
			}
		}
	}
	initialized.set(result, modelRuntime);
}
