// Fork only. Lists the accounts signed in to a browser profile, read from the session cookies of
// that profile's partition, so the thread details can show which identity the agent browses as.
// @effect-diagnostics nodeBuiltinImport:off globalDate:off - A plain Electron module outside the Effect runtime.
import * as NodeCrypto from "node:crypto";

import * as Electron from "electron";

import { resolvePartitionScope } from "../ipc/methods/preview.ts";

export interface BrowserAccount {
  readonly service: string;
  readonly domain: string;
  /** Only some sites keep the account name in a cookie. */
  readonly name: string | null;
}

interface ServiceRule {
  readonly service: string;
  readonly domain: string;
  readonly cookies: readonly string[];
  readonly nameCookie?: string;
}

// A cookie each site sets only while signed in.
const SERVICES: readonly ServiceRule[] = [
  { service: "TikTok", domain: "tiktok.com", cookies: ["sessionid", "sid_tt"] },
  { service: "Instagram", domain: "instagram.com", cookies: ["sessionid"] },
  { service: "GitHub", domain: "github.com", cookies: ["user_session"], nameCookie: "dotcom_user" },
  { service: "Google", domain: "google.com", cookies: ["SID", "__Secure-1PSID"] },
  { service: "YouTube", domain: "youtube.com", cookies: ["LOGIN_INFO"] },
  { service: "X", domain: "x.com", cookies: ["auth_token"] },
  { service: "LinkedIn", domain: "linkedin.com", cookies: ["li_at"] },
  { service: "Facebook", domain: "facebook.com", cookies: ["c_user"] },
  { service: "Pinterest", domain: "pinterest.com", cookies: ["_pinterest_sess"] },
  { service: "Reddit", domain: "reddit.com", cookies: ["reddit_session", "token_v2"] },
  { service: "Figma", domain: "figma.com", cookies: ["figma.authn"] },
  { service: "Notion", domain: "notion.so", cookies: ["token_v2"] },
  { service: "Slack", domain: "slack.com", cookies: ["d"] },
  { service: "Vercel", domain: "vercel.com", cookies: ["authorization"] },
];

// Mirrors BrowserSession.getPartition, which names a partition after a digest of its scope.
function encodeScope(scope: string): string {
  return scope
    .replace(/\\/g, "\\\\")
    .replace(
      /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g,
      (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
}

export function partitionFor(environmentId: string, profileId: string | undefined): string {
  const { scope, persistent, namespace } = resolvePartitionScope(environmentId, profileId);
  const digest = NodeCrypto.createHash("sha256").update(encodeScope(scope), "utf8").digest("hex");
  const prefix = persistent ? "persist:t3code-preview-" : "t3code-preview-ephemeral-";
  return `${prefix}${namespace === "profile" ? "profile-" : ""}${digest.slice(0, 20)}`;
}

function onDomain(cookieDomain: string | undefined, domain: string): boolean {
  const host = (cookieDomain ?? "").replace(/^\./, "");
  return host === domain || host.endsWith(`.${domain}`);
}

export function detectAccounts(
  cookies: ReadonlyArray<Pick<Electron.Cookie, "name" | "value" | "domain">>,
): readonly BrowserAccount[] {
  const accounts: BrowserAccount[] = [];
  for (const rule of SERVICES) {
    const mine = cookies.filter((cookie) => onDomain(cookie.domain, rule.domain));
    if (!mine.some((cookie) => rule.cookies.includes(cookie.name) && cookie.value)) continue;
    const name = rule.nameCookie
      ? (mine.find((cookie) => cookie.name === rule.nameCookie)?.value ?? null)
      : null;
    accounts.push({ service: rule.service, domain: rule.domain, name: name || null });
  }
  return accounts;
}

async function accountsFor(input: unknown): Promise<readonly BrowserAccount[]> {
  const { environmentId, profileId } = (input ?? {}) as {
    environmentId?: unknown;
    profileId?: unknown;
  };
  if (typeof environmentId !== "string" || environmentId.length === 0) return [];
  const profile = typeof profileId === "string" && profileId.length > 0 ? profileId : undefined;
  const cookies = await Electron.session
    .fromPartition(partitionFor(environmentId, profile))
    .cookies.get({});
  const now = Date.now() / 1000;
  return detectAccounts(
    cookies.filter((cookie) => cookie.expirationDate === undefined || cookie.expirationDate > now),
  );
}

export function registerCustomBrowserAccounts(): void {
  Electron.ipcMain.handle("custom-browser:accounts", (_event, input: unknown) =>
    accountsFor(input).catch(() => []),
  );
}
