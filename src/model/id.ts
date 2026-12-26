// Ids for the things the user saves: short, random and unique enough for one
// person's config.

export function newId(prefix: string): string {
  const random = Math.floor(Math.random() * 36 ** 6)
    .toString(36)
    .padStart(6, "0");
  return `${prefix}_${Date.now().toString(36)}${random}`;
}
