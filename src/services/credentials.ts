// Where each saved password is filed in the Windows Credential Manager.
import { Credentials } from "shellrover-native";
import { savesNothing } from "./persist";

/** The credential holding host `hostId`'s sign-in password. */
export const hostPasswordAccount = (hostId: string) => `host:${hostId}`;

/** The credential holding the passphrase of the private key at `keyPath`. */
export const keyPassphraseAccount = (keyPath: string) => `key:${keyPath.toLowerCase()}`;

/** Files the password away; a test's window (`dev.ephemeral`) keeps none. */
export function saveHostPassword(hostId: string, password: string) {
  if (savesNothing()) return Promise.resolve();
  return Credentials.save(hostPasswordAccount(hostId), password);
}

export function hostPassword(hostId: string) {
  return Credentials.get(hostPasswordAccount(hostId));
}

export function forgetHostPassword(hostId: string) {
  if (savesNothing()) return Promise.resolve();
  return Credentials.remove(hostPasswordAccount(hostId));
}
