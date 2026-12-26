// The app's theme: tyray-nsh-ui's with JetBrains Mono as its monospaced font
// (the terminal's too), light or dark as the settings say.
import { accentColor, computed, effect, setColorScheme, setTheme } from "nsh";
import { applyTheme, theme as libraryTheme } from "tyray-nsh-ui";
import { accentTokens } from "../model/accent";
import { settings } from "../store/settings";
import "../assets/fonts/JetBrainsMono-latin.woff2";

const theme = {
  ...libraryTheme,
  cssVars: {
    ...libraryTheme.cssVars,
    theme: { ...libraryTheme.cssVars.theme, "font-mono": `"JetBrains Mono", ${libraryTheme.cssVars.theme["font-mono"]}` },
  },
};

applyTheme();
setTheme(theme);

const { light, dark } = theme.cssVars;

/** The library's theme with its primary color taken from Windows' accent, `null` when Windows gives none. */
function accentTheme(accent: string) {
  const [onLight, onDark] = [accentTokens(accent, false, "#ffffff"), accentTokens(accent, true, "#0a0a0a")];
  if (!onLight || !onDark) return null;
  return {
    cssVars: {
      ...theme.cssVars,
      light: { ...light, primary: onLight.accent, "primary-foreground": onLight.onAccent },
      dark: { ...dark, primary: onDark.accent, "primary-foreground": onDark.onAccent },
    },
  };
}

/** Keeps the theme as the settings say. Called once, by the app's root. */
export function followThemeSettings() {
  effect(() => setColorScheme(settings().appearance.theme));
  const accent = computed(() => (settings().appearance.windowsAccent ? accentColor() : null));
  effect(() => {
    const color = accent();
    setTheme((color && accentTheme(color)) || theme);
  });
}
