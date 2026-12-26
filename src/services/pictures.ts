// Pictures the user picked, copied into the config folder.
import { Config } from "shellrover-native";
import { savesNothing } from "./persist";

const ENDINGS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

/** Copies `file` as a new `name-….jpg` and gives its path; `url`, which shows it for now, when this run saves nothing. */
export async function savePicture(name: string, url: string, file: File): Promise<string> {
  if (savesNothing()) return url;
  // A new name each time: a picture under an old one could show from the image cache.
  return Config.savePicture(`${name}-${Date.now()}.${ENDINGS[file.type] ?? "img"}`, new Uint8Array(await file.arrayBuffer()));
}

/** Deletes a picture `savePicture` made; anything else is left alone. */
export async function deletePicture(path: string) {
  if (!savesNothing()) await Config.deletePicture(path);
}
