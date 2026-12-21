import { randomUUID } from "node:crypto";
import { InMemoryCredentialStore, type OAuthCredential } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthStorage } from "../src/core/auth-storage.ts";
import { ModelRuntime } from "../src/core/model-runtime.ts";

function oauth(access: string, expires = Date.now() + 3_600_000): OAuthCredential {
	return { type: "oauth", access, refresh: `refresh-${access}`, expires };
}

const b = randomUUID();
const c = randomUUID();

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe("OAuth credential slots", () => {
	it("uses native login, availability and logout without exposing extra providers or touching the default", async () => {
		vi.stubEnv("OPENAI_API_KEY", "");
		const credentials = AuthStorage.inMemory();
		const runtime = await ModelRuntime.create({ credentials, modelsPath: null });
		const provider = runtime.getProvider("openai")!;
		vi.spyOn(provider.auth.oauth!, "login").mockImplementation(async (_interaction, options) => {
			expect(options?.getDeviceId?.()).toBe("installation");
			return oauth("B");
		});
		await runtime.login(
			"openai",
			"oauth",
			{ prompt: async () => "", notify: () => {} },
			{ slot: b, getDeviceId: () => "installation" },
		);
		await runtime.setOAuthPolicy("openai", { slot: b });
		expect(runtime.hasConfiguredAuth("openai")).toBe(true);
		expect(runtime.isUsingSubscription("openai")).toBe(true);
		expect(runtime.getProviderAuthStatus("openai")).toEqual({ configured: true, source: "stored" });
		expect((await runtime.checkAuth("openai"))?.type).toBe("oauth");
		expect(await runtime.getAvailableOfType("classifier", "openai")).toHaveLength(0);
		expect((await runtime.getAvailable()).some((model) => model.provider === "openai")).toBe(true);
		expect(runtime.getAvailableSnapshot()).toContainEqual(runtime.getModels("openai")[0]);
		expect(await runtime.listCredentials()).toEqual([]);
		expect(await runtime.listCredentialSlots("openai")).toEqual([{ slot: b, type: "oauth" }]);
		expect(runtime.getProvider(`openai@${b}`)).toBeUndefined();
		expect((await runtime.getAuth("openai"))?.auth.apiKey).toBe("B");
		await credentials.modify("openai", async () => oauth("A"));
		await runtime.logout("openai", { slot: b });
		vi.stubEnv("OPENAI_API_KEY", "sk-ambient");
		expect(await runtime.getAuth("openai")).toBeUndefined();
		await runtime.setOAuthPolicy("openai", undefined);
		expect((await runtime.getAuth("openai"))?.auth.apiKey).toBe("A");
	});

	it("pins renewal and its eventual write across a switch and cancellation", async () => {
		const credentials = new InMemoryCredentialStore();
		await credentials.modify(`openai@${b}`, async () => oauth("B", 0));
		await credentials.modify(`openai@${c}`, async () => oauth("C"));
		const runtime = await ModelRuntime.create({ credentials, modelsPath: null });
		const started = Promise.withResolvers<void>();
		const renewed = Promise.withResolvers<OAuthCredential>();
		vi.spyOn(runtime.getProvider("openai")!.auth.oauth!, "refresh").mockImplementation(async (old) => {
			expect(old.access).toBe("B");
			started.resolve();
			return renewed.promise;
		});
		await runtime.setOAuthPolicy("openai", { slot: b });
		const request = new AbortController();
		const auth = runtime.getAuth("openai", { signal: request.signal });
		await started.promise;
		await runtime.setOAuthPolicy("openai", { slot: c });
		expect((await runtime.getAuth("openai"))?.auth.apiKey).toBe("C");
		request.abort();
		await expect(auth).rejects.toThrow();
		renewed.resolve(oauth("renewed-B"));
		await runtime.settleCredentialWrites();
		expect(await credentials.read(`openai@${b}`)).toMatchObject({ access: "renewed-B" });
		expect(await credentials.read(`openai@${c}`)).toMatchObject({ access: "C" });
		expect(await credentials.read("openai")).toBeUndefined();
	});

	it("starts no renewal for the selected slot once a session replacement retired the runtime", async () => {
		const credentials = AuthStorage.inMemory({ [`openai@${b}`]: oauth("B", 0) });
		const runtime = await ModelRuntime.create({ credentials, modelsPath: null });
		const refresh = vi
			.spyOn(runtime.getProvider("openai")!.auth.oauth!, "refresh")
			.mockResolvedValue(oauth("renewed-B"));
		await runtime.setOAuthPolicy("openai", { slot: b });
		await runtime.dispose();
		await expect(runtime.getAuth(runtime.getModels("openai")[0]!)).rejects.toThrow();
		expect(refresh).not.toHaveBeenCalled();
	});

	it("honors request and runtime keys and never passes a named token to a different endpoint", async () => {
		const credentials = AuthStorage.inMemory({ openai: oauth("A"), [`openai@${b}`]: oauth("B") });
		const runtime = await ModelRuntime.create({ credentials, modelsPath: null });
		const model = runtime.getModels("openai")[0]!;
		await runtime.setOAuthPolicy("openai", { slot: b });
		expect((await runtime.getAuth(model, { apiKey: "sk-request" }))?.auth.apiKey).toBe("sk-request");
		expect((await runtime.getAuth({ ...model, baseUrl: "https://custom.invalid" }))?.auth.apiKey).not.toBe("B");
		await runtime.setRuntimeApiKey("openai", "sk-runtime");
		expect((await runtime.getAuth(model))?.auth.apiKey).toBe("sk-runtime");
		await runtime.removeRuntimeApiKey("openai");
		expect((await runtime.getAuth(model))?.auth.apiKey).toBe("B");
	});
});
