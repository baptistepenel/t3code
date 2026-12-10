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
import { HatGlassesIcon, UserRoundIcon } from "lucide-react";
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

/** The browser profiles the thread's tabs use, each with the social accounts signed in to it. */
export function ThreadBrowserPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const preview = useThreadPreviewState(scopeThreadRef(props.environmentId, props.threadId));
  const profiles = resolveBrowserProfiles(
    useClientSettings((settings) => settings.browserProfiles),
  );

  const profileIds: string[] = [];
  const urls: string[] = [];
  for (const session of Object.values(preview.sessions)) {
    if (preview.suppressedTabIds.has(session.tabId)) continue;
    urls.push(session.navStatus._tag === "Idle" ? "" : session.navStatus.url);
    const profileId = session.profileId ?? DEFAULT_BROWSER_PROFILE_ID;
    if (!profileIds.includes(profileId)) profileIds.push(profileId);
  }
  const accounts = useProfileAccounts(props.environmentId, profileIds, urls.join("\n"));

  if (profileIds.length === 0) return null;

  return (
    <ThreadDetailsSection
      headingId="thread-details-browser-heading"
      title={gt({
        context: "thread details section: the browser profile the thread uses",
      })`Browser`}
    >
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {profileIds.map((profileId) => {
          const profile = profiles.find((candidate) => candidate.id === profileId);
          const Icon = profileId === INCOGNITO_BROWSER_PROFILE_ID ? HatGlassesIcon : UserRoundIcon;
          return (
            <li key={profileId} className="flex flex-col gap-0.5 px-2.5 py-1">
              <span className="flex min-w-0 items-center gap-2.5">
                <Icon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
                <span className="truncate text-sm font-medium text-foreground/85">
                  {profile?.name ?? profileId}
                </span>
              </span>
              {(accounts[profileId] ?? []).map((account) => (
                <span
                  key={account.domain}
                  className="flex min-w-0 items-baseline gap-1.5 ps-6.5 text-xs"
                >
                  <span className="shrink-0 text-muted-foreground">{account.service}</span>
                  <span className="truncate font-medium text-foreground/85">
                    {account.name ? `@${account.name}` : gt`signed in`}
                  </span>
                </span>
              ))}
            </li>
          );
        })}
      </ul>
    </ThreadDetailsSection>
  );
}
