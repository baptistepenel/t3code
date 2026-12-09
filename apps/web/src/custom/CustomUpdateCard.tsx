// Fork only. Shown when the official T3 Code has a newer nightly than this app: one click builds
// it with the custom changes on top (see apps/desktop/src/custom/customUpdate.ts), after which
// the normal update bubble offers the restart.
import { useGT } from "gt-react";
import { useSyncExternalStore } from "react";

export interface CustomUpdateState {
  readonly phase: "idle" | "available" | "building" | "ready" | "error";
  readonly version: string | null;
  readonly notes: readonly string[];
  readonly step: "sync" | "build" | "package" | "sign" | "publish" | "missing" | null;
}

interface CustomUpdateBridge {
  readonly getState: () => Promise<CustomUpdateState>;
  readonly build: () => Promise<CustomUpdateState>;
  readonly onState: (listener: (state: CustomUpdateState) => void) => () => void;
}

declare global {
  interface Window {
    customUpdate?: CustomUpdateBridge;
  }
}

// One shared copy of the main process state, kept in step through the preload bridge.
let current: CustomUpdateState | null = null;
const listeners = new Set<() => void>();
let stopBridge: (() => void) | null = null;

function setCurrent(next: CustomUpdateState): void {
  const wasReady = current?.phase === "ready";
  current = next;
  // The fork release is on GitHub now: have the regular updater look for it.
  if (next.phase === "ready" && !wasReady) {
    void window.desktopBridge?.checkForUpdate().catch(() => undefined);
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  const bridge = window.customUpdate;
  listeners.add(listener);
  if (bridge && listeners.size === 1) {
    stopBridge = bridge.onState(setCurrent);
    void bridge
      .getState()
      .then(setCurrent)
      .catch(() => undefined);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopBridge?.();
      stopBridge = null;
    }
  };
}

const getSnapshot = () => current;

export function CustomUpdateCard() {
  const gt = useGT();
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  if (!state || state.phase === "idle") return null;

  const stepLabels = {
    sync: gt`Fetching the official code…`,
    build: gt`Building T3 Code…`,
    package: gt`Packaging the app…`,
    sign: gt`Signing the app…`,
    publish: gt`Publishing your version…`,
    missing: gt`The t3code folder was not found in Documents.`,
  } as const;
  const version = state.version ?? "";

  return (
    <div className="w-full shrink-0 px-2 pb-2">
      <div className="flex flex-col gap-1.5 rounded-lg border border-info/40 bg-info/5 px-2.5 py-2 text-xs">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="shrink-0 text-sm font-semibold">
            {state.phase === "ready"
              ? gt`Your version is ready`
              : state.phase === "error"
                ? gt`Build failed`
                : gt`New official release`}
          </span>
          <span className="truncate text-muted-foreground tabular-nums">{version}</span>
        </span>
        {state.phase === "available" && state.notes.length > 0 ? (
          <ul className="flex list-disc flex-col gap-0.5 pl-4 text-muted-foreground">
            {state.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
        {state.phase === "building" ? (
          <span className="text-muted-foreground">
            {stepLabels[state.step ?? "sync"]} {gt`About 5 minutes.`}
          </span>
        ) : null}
        {state.phase === "ready" ? (
          <span className="text-muted-foreground">{gt`Restart from the update bubble to apply it.`}</span>
        ) : null}
        {state.phase === "error" ? (
          <span className="text-muted-foreground">
            {state.step === "missing"
              ? stepLabels.missing
              : gt`Details: ~/.t3-custom-signing/last-build.log`}
          </span>
        ) : null}
        {state.phase === "available" || state.phase === "error" ? (
          <button
            type="button"
            onClick={() => void window.customUpdate?.build()}
            className="cursor-pointer self-start rounded-md bg-foreground px-2 py-1 font-medium text-background transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none"
          >
            {state.phase === "error" ? gt`Try again` : gt`Build my version`}
          </button>
        ) : null}
      </div>
    </div>
  );
}
