// The app's accent from the system's (Windows' 强调色), made readable on the
// theme's surfaces: darkened on the light theme, lightened on the dark one,
// until text and marks in it stand out.

type Rgb = [number, number, number];

/** `#rgb`, `#rrggbb`, `#rrggbbaa` or `rgb(a)(r, g, b…)` as channels 0–255; `null` for anything else. */
export function parseColor(color: string): Rgb | null {
  const c = color.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(c);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16)) as Rgb;
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(c);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as Rgb;
  m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(c);
  if (m) return [1, 2, 3].map((i) => Math.max(0, Math.min(255, Math.round(Number(m![i]))))) as Rgb;
  return null;
}

const hex = (rgb: Rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;

/** WCAG's relative luminance. */
function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG's contrast ratio of two colors (1 to 21). */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text in the accent reads on the surface at this ratio at least (WCAG AA). */
const MIN_CONTRAST = 4.5;

export type AccentTokens = { accent: string; onAccent: string };

/** The accent tokens from the system's accent `system` on the theme `dark` or light, over `surface`; `null` when `system` is no color. */
export function accentTokens(system: string, dark: boolean, surface: string): AccentTokens | null {
  const from = parseColor(system);
  const ground = parseColor(surface);
  if (!from || !ground) return null;
  // Toward black on the light theme, toward white on the dark one, a step at a time.
  const toward: Rgb = dark ? [255, 255, 255] : [0, 0, 0];
  let accent = from;
  for (let t = 0.05; contrast(accent, ground) < MIN_CONTRAST && t <= 1; t += 0.05) accent = mix(from, toward, t);
  const onAccent: Rgb = contrast(accent, [255, 255, 255]) >= contrast(accent, [4, 18, 31]) ? [255, 255, 255] : [4, 18, 31];
  return { accent: hex(accent), onAccent: hex(onAccent) };
}
