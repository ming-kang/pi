import { type ClientIdentity, PI_ATTRIBUTION } from "@earendil-works/pi-ai";
import type { GoogleAiUltraClient } from "@earendil-works/pi-ai/providers/google-ai-ultra";
import { VERSION } from "../config.ts";

/**
 * The distribution cannot reuse upstream pi's Google-approved OAuth client. Operators of an approved client can
 * opt in through the environment; both parts are required because installed-app secrets are public by design.
 */
export function getGoogleAiUltraClient(env: NodeJS.ProcessEnv = process.env): GoogleAiUltraClient | undefined {
	const clientId = env.PI_GOOGLE_AI_ULTRA_CLIENT_ID;
	const clientSecret = env.PI_GOOGLE_AI_ULTRA_CLIENT_SECRET;
	if (!clientId && !clientSecret) return undefined;
	if (!clientId || !clientSecret) {
		throw new Error("PI_GOOGLE_AI_ULTRA_CLIENT_ID and PI_GOOGLE_AI_ULTRA_CLIENT_SECRET must be set together");
	}
	return { clientId, clientSecret };
}

/**
 * How pi's requests identify it to providers: a detailed `User-Agent` with pi's version, and attribution to pi as a
 * CLI agent.
 */
export function getClientIdentity(): ClientIdentity {
	return {
		userAgent: "detailed",
		version: VERSION,
		attribution: PI_ATTRIBUTION,
	};
}
