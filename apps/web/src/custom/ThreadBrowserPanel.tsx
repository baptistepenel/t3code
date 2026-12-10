// Fork only. The thread details block for the browser: the thread's tabs, the profile each one
// browses with, and the accounts signed in to that profile (read by apps/desktop/src/custom/browserAccounts.ts).
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  DEFAULT_BROWSER_PROFILE_ID,
  INCOGNITO_BROWSER_PROFILE_ID,
  resolveBrowserProfiles,
  type EnvironmentId,
  type ThreadId,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { GlobeIcon, HatGlassesIcon, UserRoundIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { useClientSettings } from "../hooks/useSettings";
import { useThreadPreviewState } from "../previewStateStore";
import { ThreadDetailsSection } from "../components/chat/ThreadDetailsSection";
import { THREAD_DETAILS_PANEL_ICON_CLASS } from "../components/chat/threadDetailsPanelStyles";

export interface BrowserAccount {
  readonly service: string;
  readonly domain: string;
  readonly name: string | null;
}

interface CustomBrowserBridge {
  readonly accounts: (input: {
    environmentId: string;
    profileId?: string;
  }) => Promise<readonly BrowserAccount[]>;
}

declare global {
  interface Window {
    customBrowser?: CustomBrowserBridge;
  }
}

interface TabRow {
  readonly tabId: string;
  readonly title: string;
  readonly host: string;
  readonly favicon: string | null;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function useProfileAccounts(
  environmentId: EnvironmentId,
  profileIds: readonly string[],
  refreshKey: string | null,
): Readonly<Record<string, readonly BrowserAccount[]>> {
  const [accounts, setAccounts] = useState<Readonly<Record<string, readonly BrowserAccount[]>>>({});
  const profilesKey = profileIds.join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the profile's cookies from the desktop main process, again after each navigation since a page may sign in or out
  useEffect(() => {
    const bridge = window.customBrowser;
    if (!bridge) return;
    let active = true;
    // A navigation can sign in or out, so each one reads the cookies again.
    if (refreshKey === null) return;
    const ids = profilesKey ? profilesKey.split("\n") : [];
    void Promise.all(
      ids.map(async (profileId) => {
        const list = await bridge.accounts({ environmentId, profileId }).catch(() => []);
        return [profileId, list] as const;
      }),
    ).then((entries) => {
      if (active) setAccounts(Object.fromEntries(entries));
    });
    return () => {
      active = false;
    };
  }, [environmentId, profilesKey, refreshKey]);
  return accounts;
}

export function ThreadBrowserPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const preview = useThreadPreviewState(scopeThreadRef(props.environmentId, props.threadId));
  const profiles = resolveBrowserProfiles(
    useClientSettings((settings) => settings.browserProfiles),
  );

  const byProfile = new Map<string, TabRow[]>();
  const urls: string[] = [];
  for (const session of Object.values(preview.sessions)) {
    if (preview.suppressedTabIds.has(session.tabId)) continue;
    const status = session.navStatus;
    const url = status._tag === "Idle" ? "" : status.url;
    urls.push(url);
    const profileId = session.profileId ?? DEFAULT_BROWSER_PROFILE_ID;
    const rows = byProfile.get(profileId) ?? [];
    rows.push({
      tabId: session.tabId,
      title: status._tag === "Idle" ? gt`New tab` : status.title || hostOf(url),
      host: url ? hostOf(url) : "",
      favicon: preview.desktopByTabId[session.tabId]?.favicon?.dataUrl ?? null,
    });
    byProfile.set(profileId, rows);
  }
  const profileIds = [...byProfile.keys()];
  const accounts = useProfileAccounts(props.environmentId, profileIds, urls.join("\n"));

  if (profileIds.length === 0) return null;

  return (
    <ThreadDetailsSection
      headingId="thread-details-browser-heading"
      title={gt({ context: "thread details section: the thread's browser tabs" })`Browser`}
    >
      <div className="flex flex-col gap-2">
        {profileIds.map((profileId) => {
          const profile = profiles.find((candidate) => candidate.id === profileId);
          const incognito = profileId === INCOGNITO_BROWSER_PROFILE_ID;
          const signedIn = accounts[profileId] ?? [];
          return (
            <div key={profileId} className="flex flex-col gap-1">
              <div className="flex min-w-0 items-center gap-2 px-2.5 text-xs">
                {incognito ? (
                  <HatGlassesIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
                ) : (
                  <UserRoundIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
                )}
                <span className="truncate font-medium text-foreground/85">
                  {profile?.name ?? profileId}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {gt({ context: "browser profile kind" })`profile`}
                </span>
              </div>
              <ul className="m-0 flex list-none flex-col p-0">
                {(byProfile.get(profileId) ?? []).map((tab) => (
                  <li key={tab.tabId} className="flex min-w-0 items-center gap-2.5 px-2.5 py-1">
                    {tab.favicon ? (
                      <img src={tab.favicon} alt="" className="size-4 shrink-0 rounded-sm" />
                    ) : (
                      <GlobeIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
                    )}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm leading-4 text-foreground/85">
                        {tab.title}
                      </span>
                      {tab.host ? (
                        <span className="truncate text-2xs leading-4 text-muted-foreground">
                          {tab.host}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
              {signedIn.length > 0 ? (
                <div className="flex flex-wrap gap-1 px-2.5">
                  <span className="sr-only">{gt`Signed in to:`}</span>
                  {signedIn.map((account) => (
                    <span
                      key={account.domain}
                      className="inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-2xs"
                    >
                      <span className="size-1.5 shrink-0 rounded-full bg-success" aria-hidden />
                      <span className="font-medium">{account.service}</span>
                      {account.name ? (
                        <span className="truncate text-muted-foreground">@{account.name}</span>
                      ) : null}
                    </span>
                  ))}
                </div>
              ) : window.customBrowser && !incognito ? (
                <span className="px-2.5 text-2xs text-muted-foreground">
                  {gt`No known account signed in.`}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </ThreadDetailsSection>
  );
}
