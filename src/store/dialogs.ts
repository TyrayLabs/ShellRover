// The dialog open over the app, at most one. (The questions a session asks
// while it connects are the session's own: `LiveSession.prompt`.)
import { signal } from "nsh";

export type AppDialog =
  | { kind: "palette" }
  | { kind: "quickConnect" }
  /** `id`: the host edited; `null` for a new one. */
  | { kind: "host"; id: string | null }
  | { kind: "snippet"; id: string | null }
  | { kind: "renameTab"; sessionId: string }
  | { kind: "log"; sessionId: string }
  /** Changing who owns a remote file. */
  | { kind: "owner"; sessionId: string; path: string }
  /** The newer version found (`updateState`). */
  | { kind: "update" };

export const dialog = signal<AppDialog | null>(null);

export const openDialog = (d: AppDialog) => dialog.set(d);
export const closeDialog = () => dialog.set(null);

export const openNewHost = () => openDialog({ kind: "host", id: null });
export const openEditHost = (id: string) => openDialog({ kind: "host", id });
