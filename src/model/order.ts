/** `list` with the item whose key is `id` moved before the one keyed `beforeId`
 * (`null`: to the end); the same list when either is missing or nothing moves. */
export function moveBefore<T>(list: readonly T[], key: (item: T) => string, id: string, beforeId: string | null): readonly T[] {
  const from = list.findIndex((x) => key(x) === id);
  if (from < 0 || id === beforeId) return list;
  const rest = list.filter((_, i) => i !== from);
  const to = beforeId === null ? rest.length : rest.findIndex((x) => key(x) === beforeId);
  if (to < 0) return list;
  const moved = [...rest.slice(0, to), list[from], ...rest.slice(to)];
  return moved.every((x, i) => x === list[i]) ? list : moved;
}
