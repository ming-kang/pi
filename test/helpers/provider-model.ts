import type { Api, Model } from "@earendil-works/pi-ai";

/** Shared DeepSeek catalog model for provider catalog and editor tests. */
export function providerCatalogModel(overrides: Partial<Model<Api>> = {}): Model<Api> {
	return {
		id: "deepseek-v5",
		name: "DeepSeek V5",
		api: "openai-completions",
		provider: "deepseek",
		baseUrl: "https://api.deepseek.com",
		reasoning: true,
		input: ["text", "image"],
		cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 999000,
		maxTokens: 64000,
		...overrides,
	};
}
