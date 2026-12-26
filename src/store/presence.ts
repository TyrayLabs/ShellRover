// What the host lists show about each saved host besides its name: whether
// it is connected, connecting or failed, and which one the tab in front is
// on. It comes from the open sessions.
import { computed } from "nsh";
import type { Status } from "../model/status";
import { activeSession, sessions, statusOf, statusTextOf } from "./sessions";

export type Presence = { status: Status; text?: string };

const IDLE: Presence = { status: "idle" };

/** The host of the tab in front; `null` when none. */
export const activeHostId = computed(() => activeSession()?.hostId ?? null);

export function presenceOf(hostId: string): Presence {
  const session = sessions().find((s) => s.hostId === hostId && s.phase !== "closed");
  if (!session) return IDLE;
  const status = statusOf(session);
  // A host that failed to sign in offers to try again from the list.
  const text = session.failure?.kind === "auth" ? "认证失败 · 点击重试" : statusTextOf(session);
  return { status, text };
}
