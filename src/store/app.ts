// The page shown.
import { computed, signal } from "nsh";
import { sessions } from "./sessions";

/** `processes` is the workspace with its process tab in front. */
export type PageId = "hosts" | "workspace" | "processes" | "keys" | "known-hosts" | "history" | "settings";

const current = signal<PageId>("hosts");

/**
 * The page shown: the workspace's need an open session, and are the hosts without one.
 * Computed, so what follows it hears a change of page, not each change of a session (its latency, every second).
 */
export const page = computed((): PageId => {
  const p = current();
  return (p === "workspace" || p === "processes") && sessions().length === 0 ? "hosts" : p;
});

export function go(p: PageId) {
  current.set(p);
}
