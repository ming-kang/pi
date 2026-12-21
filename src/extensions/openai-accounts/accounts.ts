import type { AuthInteraction, AuthType } from "@earendil-works/pi-ai";
import { replaceControlCharacters } from "@earendil-works/pi-tui";
import type { OAuthPolicy, OAuthRequest } from "../../core/extensions/distribution-api.ts";
import type { ModelRuntimeEvent } from "../../core/extensions/types.ts";
import { type FailoverPolicy, streamWithFailover } from "./failover.ts";

const NAMESPACE = "openai-accounts";

export interface Account {
	slot: string;
	name: string;
	enabled: boolean;
	limitedAt?: Date;
	loginRequired?: boolean;
}

export function accountName(value: unknown): string {
	return typeof value === "string" ? replaceControlCharacters(value).trim().slice(0, 40) : "";
}

/** Only IDs and preferences live in settings. Never read tokens or infer an identity from them. */
export class Accounts implements OAuthPolicy, FailoverPolicy {
	private readonly host: ModelRuntimeEvent;
	private selected = "default";
	private apiKey = false;
	accounts: Account[] = [];
	autoSwitch = false;
	onChange?: (notice?: string) => void;

	constructor(host: ModelRuntimeEvent) {
		this.host = host;
	}

	async initialize(): Promise<void> {
		const settings = this.host.getExtensionSettings(NAMESPACE);
		const profiles = Array.isArray(settings.accounts) ? settings.accounts : [];
		const stored = await this.host.modelRuntime.listCredentialSlots("openai");
		this.apiKey = stored.some((entry) => entry.slot === "default" && entry.type === "api_key");
		this.autoSwitch = settings.autoSwitch === true;
		const slots = stored.filter((entry) => entry.type === "oauth").map((entry) => entry.slot);
		// A selected account whose credential another process removed must still resolve and
		// fail as login-required, never silently fall back to the default account.
		if (typeof settings.active === "string" && settings.active !== "default" && !slots.includes(settings.active)) {
			slots.push(settings.active);
		}
		this.accounts = slots.map((slot, index) => {
			const profile = profiles.find((entry) => entry?.slot === slot);
			return {
				slot,
				name: accountName(profile?.name) || (slot === "default" ? "Default" : `Account ${index + 1}`),
				// A credential added outside this panel was never authorized as a standby.
				enabled: profile?.enabled === true || (slot === "default" && !this.autoSwitch),
			};
		});
		if (this.accounts.some((entry) => entry.slot === settings.active && entry.enabled))
			this.selected = settings.active as string;
		await this.host.modelRuntime.setOAuthPolicy("openai", this);
	}

	get active(): Account | undefined {
		return this.accounts.find((entry) => entry.slot === this.selected);
	}

	get unavailable(): string | undefined {
		const runtime = this.host.modelRuntime;
		if (!runtime.isNativeProvider("openai"))
			return "Account switching requires the unmodified built-in OpenAI provider.";
		if (this.apiKey || runtime.getProviderAuthStatus("openai").source === "runtime")
			return "An explicit OpenAI API key takes precedence over ChatGPT accounts.";
		return undefined;
	}

	get slot(): string | undefined {
		if (this.apiKey || !this.accounts.some((entry) => entry.slot !== "default")) return undefined;
		return this.selected;
	}

	async onDefaultChange(type: AuthType | undefined): Promise<void> {
		this.apiKey = type === "api_key";
		const previous = this.accounts.find((entry) => entry.slot === "default");
		this.accounts = this.accounts.filter((entry) => entry.slot !== "default");
		if (type === "oauth") {
			this.accounts.unshift({
				slot: "default",
				name: previous?.name ?? "Default",
				enabled: this.selected === "default" || !this.autoSwitch,
			});
		}
		this.onChange?.();
	}

	async save(): Promise<void> {
		await this.host.setExtensionSettings(NAMESPACE, {
			active: this.selected,
			autoSwitch: this.autoSwitch,
			accounts: this.accounts.map(({ slot, name, enabled }) => ({ slot, name, enabled })),
		});
		await this.host.modelRuntime.setOAuthPolicy("openai", this);
		this.onChange?.();
	}

	async select(account: Account): Promise<void> {
		account.enabled = true;
		this.selected = account.slot;
		await this.save();
	}

	async login(slot: string, name: string, interaction: AuthInteraction): Promise<void> {
		if (this.unavailable) throw new Error(this.unavailable);
		await this.host.modelRuntime.login("openai", "oauth", interaction, { slot, getDeviceId: this.host.getDeviceId });
		const existing = this.accounts.find((entry) => entry.slot === slot);
		if (existing) {
			existing.name = name;
			existing.loginRequired = false;
			existing.limitedAt = undefined;
		} else {
			this.accounts.push({ slot, name, enabled: !this.autoSwitch });
		}
		if (!this.active) this.selected = slot;
		await this.save();
	}

	async remove(account: Account): Promise<void> {
		await this.host.modelRuntime.logout("openai", { slot: account.slot });
		this.accounts = this.accounts.filter((entry) => entry.slot !== account.slot);
		if (this.selected === account.slot) this.selected = "default";
		if (this.accounts.length < 2) this.autoSwitch = false;
		await this.save();
	}

	stream(request: OAuthRequest) {
		return streamWithFailover(request, this);
	}

	candidates(): string[] {
		if (!this.autoSwitch) return [];
		return this.accounts.filter((entry) => entry.enabled && !entry.loginRequired).map((entry) => entry.slot);
	}

	limited(slot: string, remaining: ReadonlySet<string>): string | undefined {
		const failed = this.accounts.find((entry) => entry.slot === slot);
		if (!failed) return undefined;
		failed.limitedAt = new Date();
		if (!this.autoSwitch || !remaining.size) return undefined;
		const candidates = this.accounts.filter(
			(entry) => remaining.has(entry.slot) && entry.enabled && !entry.loginRequired,
		);
		// Concurrent failures follow the winner instead of advancing the selection twice.
		if (this.selected !== slot) return candidates.find((entry) => entry.slot === this.selected)?.slot;
		const next = candidates.find((entry) => !entry.limitedAt) ?? candidates[0];
		if (!next) return undefined;
		this.selected = next.slot;
		this.onChange?.(`ChatGPT limit reached: ${failed.name} → ${next.name}`);
		return next.slot;
	}

	loginRequired(slot: string): void {
		const account = this.accounts.find((entry) => entry.slot === slot);
		if (account) account.loginRequired = true;
		this.onChange?.("ChatGPT login required. Reconnect in /openai-accounts.");
	}

	succeeded(slot: string): void {
		const account = this.accounts.find((entry) => entry.slot === slot);
		if (account) {
			account.limitedAt = undefined;
			account.loginRequired = false;
		}
	}
}
