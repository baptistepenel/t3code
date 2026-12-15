// Fork only. Lists the accounts signed in to a browser profile, read from the session cookies of
// that profile's partition, so the thread details can show which identity the agent browses as.
// oxlint-disable effecttsgo/node-builtin-import -- A plain Electron module outside the Effect runtime.
// oxlint-disable effecttsgo/global-date -- A plain Electron module outside the Effect runtime.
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

// Social accounts the agent may act as. A cookie each site sets only while signed in.
const SERVICES: readonly ServiceRule[] = [
  { service: "TikTok", domain: "tiktok.com", cookies: ["sessionid", "sid_tt"] },
  { service: "Instagram", domain: "instagram.com", cookies: ["sessionid"] },
  { service: "X", domain: "x.com", cookies: ["auth_token"] },
  { service: "YouTube", domain: "youtube.com", cookies: ["LOGIN_INFO"] },
  { service: "LinkedIn", domain: "linkedin.com", cookies: ["li_at"] },
  { service: "Facebook", domain: "facebook.com", cookies: ["c_user"] },
  { service: "Pinterest", domain: "pinterest.com", cookies: ["_pinterest_sess"] },
  { service: "Threads", domain: "threads.com", cookies: ["sessionid"] },
];

// Where a site tells its signed-in user their handle, asked with the profile's own cookies.
const HANDLE_LOOKUPS: Readonly<
  Record<
    string,
    {
      readonly url: string;
      readonly headers?: Record<string, string>;
      readonly read: (body: any) => unknown;
    }
  >
> = {
  TikTok: {
    url: "https://www.tiktok.com/passport/web/account/info/?aid=1459",
    read: (body) => body?.data?.username,
  },
  Instagram: {
    url: "https://www.instagram.com/api/v1/accounts/current_user/?edit=true",
    headers: { "x-ig-app-id": "936619743392459" },
    read: (body) => body?.user?.username,
  },
};

const HANDLE_TTL_MS = 10 * 60 * 1000;
const handles = new Map<string, { readonly handle: string | null; readonly at: number }>();

async function lookupHandle(
  browserSession: Electron.Session,
  partition: string,
  service: string,
): Promise<string | null> {
  const lookup = HANDLE_LOOKUPS[service];
  if (!lookup) return null;
  const key = `${partition}\n${service}`;
  const cached = handles.get(key);
  if (cached && Date.now() - cached.at < HANDLE_TTL_MS) return cached.handle;
  let handle: string | null = null;
  try {
    const response = await browserSession.fetch(lookup.url, {
      headers: { Accept: "application/json", ...lookup.headers },
      signal: AbortSignal.timeout(8000),
    });
    const value = response.ok ? lookup.read(await response.json()) : null;
    handle = typeof value === "string" && value.length > 0 ? value : null;
  } catch {
    handle = null;
  }
  handles.set(key, { handle, at: Date.now() });
  return handle;
}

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
  const partition = partitionFor(environmentId, profile);
  const browserSession = Electron.session.fromPartition(partition);
  const cookies = await browserSession.cookies.get({});
  const now = Date.now() / 1000;
  const accounts = detectAccounts(
    cookies.filter((cookie) => cookie.expirationDate === undefined || cookie.expirationDate > now),
  );
  return Promise.all(
    accounts.map(async (account) => ({
      ...account,
      name: account.name ?? (await lookupHandle(browserSession, partition, account.service)),
    })),
  );
}

export function registerCustomBrowserAccounts(): void {
  Electron.ipcMain.handle("custom-browser:accounts", (_event, input: unknown) =>
    accountsFor(input).catch(() => []),
  );
}
