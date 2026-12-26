// Reading the saved config when the app starts.
import { loadHistory } from "./history";
import { loadHosts } from "./hosts";
import { loadKeys } from "./keys";
import { loadSettings } from "./settings";
import { loadSnippets } from "./snippets";

export async function loadAll() {
  await Promise.all([loadHosts(), loadSnippets(), loadSettings(), loadHistory(), loadKeys()]);
}
