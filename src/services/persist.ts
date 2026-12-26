// Reading and writing the app's JSON config files through the native
// `Config` module. Writes are debounced per file, so a burst of changes (a
// slider dragged) is written once, with its last value.
import { Config } from "shellrover-native";

const SAVE_DELAY_MS = 300;

const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; value: unknown }>();

/** Nothing is read from or written to disk (tests run with `dev.ephemeral` in storage). */
let ephemeral = false;
/**
 * The user's config is read but nothing is written (`dev.readonly`): a test
 * against a real server, with the user's own saved hosts and passwords.
 */
let readOnly = false;

export function setEphemeral(on: boolean) {
  ephemeral = on;
}

export function setReadOnly(on: boolean) {
  readOnly = on;
}

/** Whether this run saves nothing (a test's window): no config, no history, no passwords. */
export const savesNothing = () => ephemeral || readOnly;

/**
 * The parsed contents of the config file `name`, or `fallback` when it does
 * not exist. A file that is not valid JSON is kept as `name.bad.json` and
 * `fallback` is used, so nothing the user had is overwritten unseen.
 */
export async function loadJson<T>(name: string, fallback: T): Promise<T> {
  if (ephemeral) return fallback;
  let text: string | null;
  try {
    text = await Config.read(name);
  } catch (e) {
    console.error(`读取配置 ${name} 失败`, e);
    return fallback;
  }
  if (text === null) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    console.error(`配置 ${name} 不是有效的 JSON，已另存为 .bad.json`, e);
    if (!readOnly) await Config.quarantine(name).catch(() => {});
    return fallback;
  }
}

/** Writes `value` to the config file `name` shortly, replacing any write still waiting. */
export function saveSoon(name: string, value: unknown) {
  if (savesNothing()) return;
  const waiting = pending.get(name);
  if (waiting) clearTimeout(waiting.timer);
  const timer = setTimeout(() => void flush(name), SAVE_DELAY_MS);
  pending.set(name, { timer, value });
}

/** Writes every save still waiting now (before the app quits). */
export async function flushAll() {
  await Promise.all([...pending.keys()].map(flush));
}

async function flush(name: string) {
  const waiting = pending.get(name);
  if (!waiting) return;
  pending.delete(name);
  clearTimeout(waiting.timer);
  try {
    await Config.write(name, JSON.stringify(waiting.value, null, 2));
  } catch (e) {
    console.error(`保存配置 ${name} 失败`, e);
  }
}

/** The folder the config files live in, for showing to the user. */
export function configDir(): string {
  try {
    return Config.dir();
  } catch {
    return "";
  }
}
