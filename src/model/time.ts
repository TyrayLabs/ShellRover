// Times as lists show them.

/** "今天 10:02", "昨天 18:40", or the date and time. */
export function dayAndTime(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toTimeString().slice(0, 5);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return `今天 ${time}`;
  if (days === 1) return `昨天 ${time}`;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${time}`;
}
