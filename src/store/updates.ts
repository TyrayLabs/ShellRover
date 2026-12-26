// Updating the app from its GitHub releases: checked at start and once a day,
// or when the user asks; downloaded and installed only when they say so.
import { signal } from "nsh";
import { checkForUpdate, downloadUpdate, installAndRestart } from "nsh/updater";
import { foundIn, isBusy, type UpdateState } from "../model/update";
import { flushAll, savesNothing } from "../services/persist";
import { sessions } from "./sessions";
import { settings } from "./settings";
import { transfers } from "./transfers";

const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

/** What talks to the release source; tests put their own in place. */
export const updater = { checkForUpdate, downloadUpdate, installAndRestart };

export const updateState = signal<UpdateState>({ kind: "idle" });

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/**
 * Looks for a newer version. A `quiet` check (one the user did not ask for)
 * says nothing when it fails. Resolves with whether there is one.
 */
export async function checkUpdates(quiet = false): Promise<boolean> {
  if (isBusy(updateState())) return false;
  const before = updateState();
  updateState.set({ kind: "checking" });
  try {
    const found = await updater.checkForUpdate();
    if (!found) {
      updateState.set({ kind: "latest" });
      return false;
    }
    const { version, notes, url, canInstall } = found;
    updateState.set({ kind: "available", found: { version, notes: notes ?? "", url, canInstall } });
    return true;
  } catch (e) {
    updateState.set(quiet ? before : { kind: "failed", found: null, message: messageOf(e) });
    return false;
  }
}

let download: AbortController | null = null;

/** Downloads the version found, puts it in place and starts it; this run ends when that works. */
export async function installUpdate() {
  const found = foundIn(updateState());
  if (!found?.canInstall || isBusy(updateState())) return;
  const aborter = new AbortController();
  download = aborter;
  updateState.set({ kind: "downloading", found, percent: null });
  try {
    await updater.downloadUpdate(
      ({ received, total }) => {
        if (updateState().kind === "downloading") updateState.set({ kind: "downloading", found, percent: total ? Math.floor((received / total) * 100) : null });
      },
      { signal: aborter.signal },
    );
    updateState.set({ kind: "installing", found });
    await flushAll();
    await updater.installAndRestart();
  } catch (e) {
    updateState.set(aborter.signal.aborted ? { kind: "available", found } : { kind: "failed", found, message: messageOf(e) });
  } finally {
    download = null;
  }
}

export const cancelDownload = () => download?.abort();

/** How many sessions and copies a restart would end now. */
export const interrupted = () => ({
  connected: sessions().filter((s) => s.phase === "connected").length,
  copying: transfers().filter((t) => t.state === "running").length,
});

/** Checks now and once a day while the setting is on; `onFound` hears of each version once. */
export function watchForUpdates(onFound: (version: string) => void) {
  if (savesNothing()) return;
  let told = "";
  const check = async () => {
    // One found already waits for the user: looking again would take it from under its dialog.
    if (!settings().general.checkUpdates || foundIn(updateState()) || !(await checkUpdates(true))) return;
    const version = foundIn(updateState())?.version ?? "";
    if (version && version !== told) onFound((told = version));
  };
  void check();
  setInterval(() => void check(), CHECK_EVERY_MS);
}
