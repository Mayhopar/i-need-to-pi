// Reads a subscription's limits from its own provider, as Paradev does. Neither address is documented: anything
// unexpected in an answer counts as no answer.

import type { Account, Limit } from "./own.ts";

type Read = Pick<Account, "email" | "plan" | "limits">;
type Json = Readonly<Record<string, unknown>>;

const TIMEOUT_MS = 10_000;
const CLAUDE = "https://api.anthropic.com";
const CODEX = "https://chatgpt.com";

const object = (value: unknown): Json => (typeof value === "object" && value !== null ? (value as Json) : {});
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
const percent = (value: number) => Math.max(0, Math.round(value));

/** Whether a key meant for `baseUrl` (none: the provider's usual address) may go to the provider itself. */
export function goesHome(type: Account["type"], baseUrl: string | undefined): boolean {
	return baseUrl === undefined || new URL(baseUrl).origin === (type === "anthropic" ? CLAUDE : CODEX);
}

/** The limits behind `token`; throws with the answer's status alone, never the token. */
export async function readUsage(type: Account["type"], token: string, signal?: AbortSignal): Promise<Read> {
	const get = async (url: string, headers: Record<string, string>) => {
		const timeout = AbortSignal.timeout(TIMEOUT_MS);
		const answer = await fetch(url, {
			headers: { ...headers, Authorization: `Bearer ${token}` },
			redirect: "error",
			signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
		});
		if (!answer.ok) throw new Error(`limits: ${new URL(url).host} answered ${answer.status}`);
		return object(await answer.json());
	};
	if (type === "openai-codex") {
		const account = accountOf(token);
		return codexLimits(
			await get(`${CODEX}/backend-api/wham/usage`, account === null ? {} : { "chatgpt-account-id": account }),
		);
	}
	const beta = { "anthropic-beta": "oauth-2025-04-20" };
	const [usage, profile] = await Promise.all([
		get(`${CLAUDE}/api/oauth/usage`, beta),
		// Only for the account's name: the limits do without.
		get(`${CLAUDE}/api/oauth/profile`, beta).catch(() => ({})),
	]);
	return claudeLimits(usage, profile);
}

/** The ChatGPT account a Codex token is for, as the token itself says. */
function accountOf(token: string): string | null {
	try {
		const claims = object(JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()));
		return text(object(claims["https://api.openai.com/auth"])["chatgpt_account_id"]);
	} catch {
		return null;
	}
}

export function claudeLimits(usage: Json, profile: Json): Read {
	const limits: Limit[] = [];
	const add = (label: string, used: unknown, resets: unknown) => {
		if (typeof used !== "number" || limits.some((limit) => limit.label === label)) return;
		const at = typeof resets === "string" ? Date.parse(resets) : Number.NaN;
		limits.push({ label, used: percent(used), resetsAt: Number.isNaN(at) ? null : at });
	};
	for (const [key, label] of [
		["five_hour", "Session (5h)"],
		["seven_day", "Weekly"],
		["seven_day_sonnet", "Weekly · Sonnet"],
	] as const) {
		const window = object(usage[key]);
		add(label, window["utilization"], window["resets_at"]);
	}
	for (const each of list(usage["limits"])) {
		const limit = object(each);
		const model = text(object(object(limit["scope"])["model"])["display_name"]);
		if (limit["kind"] === "weekly_scoped" && model !== null)
			add(`Weekly · ${model}`, limit["percent"], limit["resets_at"]);
	}
	const account = object(profile["account"]);
	const plan = account["has_claude_max"] === true ? "Max" : account["has_claude_pro"] === true ? "Pro" : null;
	return { email: text(account["email"]) ?? text(account["email_address"]), plan, limits };
}

export function codexLimits(usage: Json, now = Date.now()): Read {
	const limits: Limit[] = [];
	const add = (value: unknown, name: string | null) => {
		const window = object(value);
		const used = window["used_percent"];
		if (typeof used !== "number") return;
		const at = window["reset_at"];
		const after = window["reset_after_seconds"];
		const span = spanOf(window["limit_window_seconds"]);
		limits.push({
			label: name === null ? span : `${span} · ${name}`,
			used: percent(used),
			resetsAt: typeof at === "number" ? at * 1000 : typeof after === "number" ? now + after * 1000 : null,
		});
	};
	const main = object(usage["rate_limit"]);
	add(main["primary_window"], null);
	add(main["secondary_window"], null);
	for (const each of list(usage["additional_rate_limits"])) {
		const extra = object(each);
		add(object(extra["rate_limit"])["primary_window"], text(extra["limit_name"]) ?? "other");
	}
	return { email: text(usage["email"]), plan: text(usage["plan_type"]), limits };
}

function spanOf(seconds: unknown): string {
	if (typeof seconds !== "number") return "Limit";
	const hours = Math.round(seconds / 3600);
	if (hours === 168) return "Weekly";
	if (hours <= 5) return `Session (${hours}h)`;
	return hours % 24 === 0 ? `${hours / 24}d` : `${hours}h`;
}
