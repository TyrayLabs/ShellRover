// The passwords and passphrases saved in the Windows Credential Manager
// (08 设置 › 连接与安全 › 凭据保护): which there are, and forgetting them.
// The credential store cannot be listed, so the list is worked out from the
// hosts: each password host, and each private key they use.
import { signal } from "nsh";
import { Credentials } from "shellrover-native";
import { hostPasswordAccount, keyPassphraseAccount } from "../services/credentials";
import { hosts } from "./hosts";

export type SavedCredential = {
  account: string;
  /** What it is for, as the user knows it. */
  label: string;
  kind: "password" | "passphrase";
};

export const savedCredentials = signal<SavedCredential[] | null>(null);

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Looks up which of the possible credentials are saved. */
export async function loadSavedCredentials() {
  const candidates: SavedCredential[] = [];
  const keys = new Set<string>();
  for (const h of hosts()) {
    if (h.auth.kind === "password") candidates.push({ account: hostPasswordAccount(h.id), label: `${h.name} 的登录密码`, kind: "password" });
    if (h.auth.kind === "key" && !keys.has(h.auth.keyPath.toLowerCase())) {
      keys.add(h.auth.keyPath.toLowerCase());
      candidates.push({ account: keyPassphraseAccount(h.auth.keyPath), label: `私钥 ${fileName(h.auth.keyPath)} 的密码`, kind: "passphrase" });
    }
  }
  const saved = await Promise.all(candidates.map((c) => Credentials.get(c.account).then((v) => (v ? c : null)).catch(() => null)));
  savedCredentials.set(saved.filter((c): c is SavedCredential => c !== null));
}

export async function forgetCredential(account: string) {
  await Credentials.remove(account);
  savedCredentials.set((savedCredentials() ?? []).filter((c) => c.account !== account));
}

export async function forgetAllCredentials() {
  for (const c of savedCredentials() ?? []) await Credentials.remove(c.account).catch(() => {});
  savedCredentials.set([]);
}
