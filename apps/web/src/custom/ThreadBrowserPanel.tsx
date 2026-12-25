// Fork only. The thread details block for the browser: the thread's tabs, the profile each one
// browses with, and the accounts signed in to that profile (read by apps/desktop/src/custom/browserAccounts.ts).
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  DEFAULT_BROWSER_PROFILE_ID,
  INCOGNITO_BROWSER_PROFILE_ID,
  resolveBrowserProfiles,
} from "@t3tools/contracts/browserProfile";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import { ChevronsUpDownIcon, HatGlassesIcon, UserRoundIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { closePreviewSession } from "../components/preview/closePreviewSession";
import { openPreviewSession } from "../components/preview/openPreviewSession";
import { ThreadDetailsControl } from "../components/chat/ThreadDetailsControl";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../components/ui/menu";
import { toastManager } from "../components/ui/toast";
import { useClientSettings } from "../hooks/useSettings";
import { useRightPanelStore } from "../rightPanelStore";
import { previewEnvironment } from "../state/preview";
import { useAtomCommand } from "../state/use-atom-command";
import { SocialIcon } from "./SocialIcon";
import { useThreadPreviewState } from "../previewStateStore";
import { ThreadDetailsSection } from "../components/chat/ThreadDetailsSection";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS,
} from "../components/chat/threadDetailsPanelStyles";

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

/** The profile the thread's browser tab uses, switchable, and the social accounts signed in to it. */
export function ThreadBrowserPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const threadRef = scopeThreadRef(props.environmentId, props.threadId);
  const preview = useThreadPreviewState(threadRef);
  const profiles = resolveBrowserProfiles(
    useClientSettings((settings) => settings.browserProfiles),
  );
  const open = useAtomCommand(previewEnvironment.open);
  const closePreview = useAtomCommand(previewEnvironment.close, "preview close");
  const [switching, setSwitching] = useState(false);

  const tabs = Object.values(preview.sessions).filter(
    (session) => !preview.suppressedTabIds.has(session.tabId),
  );
  const active =
    (preview.activeTabId ? preview.sessions[preview.activeTabId] : undefined) ?? tabs[0] ?? null;
  const profileId = active?.profileId ?? DEFAULT_BROWSER_PROFILE_ID;
  const url = active && active.navStatus._tag !== "Idle" ? active.navStatus.url : null;
  const accounts = useProfileAccounts(props.environmentId, active ? [profileId] : [], url);

  if (!active) return null;

  const profile = profiles.find((candidate) => candidate.id === profileId);
  const ProfileIcon = profileId === INCOGNITO_BROWSER_PROFILE_ID ? HatGlassesIcon : UserRoundIcon;

  // A tab keeps its profile for life, so switching reopens its page in the other profile.
  const switchProfile = async (nextProfileId: string) => {
    if (nextProfileId === profileId || switching) return;
    setSwitching(true);
    const result = await openPreviewSession({
      openPreview: open,
      threadRef,
      ...(url ? { url } : {}),
      ...(active.viewport ? { viewport: active.viewport } : {}),
      ...(active.runtime ? { runtime: active.runtime } : {}),
      profileId: nextProfileId,
    });
    if (result._tag === "Success") {
      useRightPanelStore.getState().openBrowser(threadRef, result.value.tabId);
      await closePreviewSession({ closePreview, snapshot: active, tabId: active.tabId, threadRef });
    } else if (!isAtomCommandInterrupted(result)) {
      toastManager.add({ type: "error", title: gt`Unable to switch the browser profile` });
    }
    setSwitching(false);
  };

  return (
    <ThreadDetailsSection
      headingId="thread-details-browser-heading"
      title={gt({
        context: "thread details section: the browser profile the thread uses",
      })`Browser`}
    >
      <div className="flex flex-col">
        <Menu>
          <MenuTrigger
            disabled={switching}
            render={<ThreadDetailsControl size="sm" variant="ghost" part="row" />}
            aria-label={gt`Browser profile: ${{ name: profile?.name ?? profileId }}`}
          >
            <ProfileIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
            <span className="min-w-0 flex-1 truncate text-start">{profile?.name ?? profileId}</span>
            <ChevronsUpDownIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
          </MenuTrigger>
          <MenuPopup align="start">
            <MenuRadioGroup value={profileId} onValueChange={(value) => void switchProfile(value)}>
              {profiles.map((candidate) => (
                <MenuRadioItem key={candidate.id} value={candidate.id} closeOnClick>
                  {candidate.name}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuPopup>
        </Menu>
        {(accounts[profileId] ?? []).map((account) => (
          <div
            key={account.domain}
            className={`${THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS} flex items-center`}
          >
            <SocialIcon service={account.service} className="size-4 shrink-0 text-foreground" />
            <span className="min-w-0 flex-1 truncate text-foreground/80">{account.service}</span>
            <span className="min-w-0 truncate text-muted-foreground">
              {account.name ? `@${account.name}` : gt`Signed in`}
            </span>
          </div>
        ))}
      </div>
    </ThreadDetailsSection>
  );
}
