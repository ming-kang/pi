import {
	type Api,
	type AssistantMessageEvent,
	type AssistantMessageEventStream,
	type CredentialInfo,
	type CredentialStore,
	createModels,
	type Model,
	type Models,
} from "@earendil-works/pi-ai";

export interface OAuthRequest {
	model: Model<Api>;
	slot: string;
	signal?: AbortSignal;
	/** Resolve this slot's credentials and prepare a fresh native provider request. */
	attempt(slot: string): Promise<AssistantMessageEventStream>;
}

export interface OAuthPolicy {
	/** The ordinary provider credential is "default". Undefined leaves normal auth untouched. */
	readonly slot?: string;
	stream?(request: OAuthRequest): AsyncIterable<AssistantMessageEvent>;
	onDefaultChange?(type: CredentialInfo["type"] | undefined): Promise<void>;
}

const SLOT_ID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/u;

export function credentialKey(provider: string, slot: string): string {
	if (slot === "default") return provider;
	if (!SLOT_ID.test(slot)) throw new Error("Invalid credential slot");
	return `${provider}@${slot}`;
}

export function credentialSlot(key: string): { provider: string; slot: string } {
	const index = key.lastIndexOf("@");
	const slot = key.slice(index + 1);
	return index > 0 && SLOT_ID.test(slot)
		? { provider: key.slice(0, index), slot }
		: { provider: key, slot: "default" };
}

/** A per-operation auth view. The provider and its models keep their identities. Only the
 * store keys change, and they cannot change between the optimistic read and a locked refresh. */
export function bindOAuthSlots(
	models: Models,
	store: CredentialStore,
	slots: ReadonlyMap<string, string>,
	providerId?: string,
): Models {
	if (!slots.size) return models;
	const key = (id: string) => credentialKey(id, slots.get(id) ?? "default");
	const scoped = createModels({
		credentials: {
			read: (id, options) => store.read(key(id), options),
			modify: (id, update, options) => store.modify(key(id), update, options),
			delete: (id, options) => store.delete(key(id), options),
			list: (options) => store.list(options),
		},
	});
	for (const provider of providerId ? [models.getProvider(providerId)] : models.getProviders()) {
		if (!provider) continue;
		// A deleted or replaced OAuth slot must never fall through to a billable API key.
		scoped.setProvider(slots.has(provider.id) ? { ...provider, auth: { oauth: provider.auth.oauth } } : provider);
	}
	return scoped;
}
