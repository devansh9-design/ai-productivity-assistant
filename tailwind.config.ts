import type { Config } from "tailwindcss";
import colors from "tailwindcss/colors";
import defaultTheme from "tailwindcss/defaultTheme";
import plugin from "tailwindcss/plugin";

/**
 * Light and dark themes from one set of class names. Every colour the app
 * uses is a CSS variable: light mode keeps Tailwind's own values, and the
 * `.dark` class on <html> swaps in dark ones, so "bg-white text-slate-900"
 * becomes a dark card with light text without a `dark:` variant on each class.
 *
 * - slate (and white, the card surface) uses DARK_NEUTRAL: a navy scale in the
 *   style of the Tokyo Night editor theme, light shades becoming dark ones.
 * - Accent colours keep their solid 400-600 shades (buttons, dots, bars),
 *   turn their tints (50-300) into subtle blends over the dark surface, and
 *   mirror their text shades (700-950) to light ones.
 * Solid 700/800 accent backgrounds used only for hover are fixed up in
 * globals.css.
 */
const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"] as const;
type Shade = (typeof SHADES)[number];
/**
 * Dark values for each slate shade, by role: 50 is the page, white (below) the
 * cards, 100 hovers and tracks, 200-300 borders, 400-600 icons and muted to
 * secondary text, 700-950 body text up to headings.
 */
const DARK_NEUTRAL: Record<Shade, string> = {
  50: "#16161e", 100: "#24283b", 200: "#292e42", 300: "#3b4261", 400: "#565f89", 500: "#737aa2",
  600: "#a9b1d6", 700: "#c0caf5", 800: "#cfd5f7", 900: "#dfe3fb", 950: "#eef0fd",
};
/** Dark card surface (Tailwind "white"). */
const DARK_SURFACE = "#1a1b26";
const ACCENT_MIRROR: Record<Shade, Shade> = { 50: "950", 100: "900", 200: "800", 300: "700", 400: "400", 500: "500", 600: "600", 700: "300", 800: "200", 900: "100", 950: "50" };
const ACCENTS = ["indigo", "rose", "emerald", "amber", "blue", "violet", "sky", "yellow"] as const;
const THEMED = ["slate", ...ACCENTS] as const;

function channels(hex: string): number[] {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16));
}

/** "#4f46e5" -> "79 70 229", the form Tailwind's <alpha-value> needs. */
function rgb(hex: string): string {
  return channels(hex).join(" ");
}

/** `amount` of `hex` over `base`, as an "r g b" triplet. */
function mix(hex: string, base: string, amount: number): string {
  const top = channels(hex);
  return channels(base).map((value, index) => Math.round(value + (top[index] - value) * amount)).join(" ");
}

/**
 * Dark-theme tints (alert, badge and block backgrounds and their borders):
 * a little of the accent over the dark card surface, instead of the accent's
 * own very dark shades, which read as heavy coloured slabs.
 */
const DARK_TINTS: Partial<Record<Shade, { from: Shade; amount: number }>> = {
  50: { from: "500", amount: 0.12 },
  100: { from: "500", amount: 0.2 },
  200: { from: "500", amount: 0.35 },
  300: { from: "400", amount: 0.55 },
};

const palette = (name: (typeof THEMED)[number]) => colors[name] as Record<Shade, string>;

const themedColors = Object.fromEntries(THEMED.map((name) => [
  name,
  Object.fromEntries(SHADES.map((shade) => [shade, `rgb(var(--${name}-${shade}) / <alpha-value>)`])),
]));

type Scale = Record<Shade, string>;
/** An accent swapped for another Tailwind hue by name, or for a hand-made scale. */
type Hues = Partial<Record<(typeof ACCENTS)[number], keyof typeof colors | Scale>>;

function accentScale(name: (typeof ACCENTS)[number], hues: Hues): Scale {
  const hue = hues[name] ?? name;
  return typeof hue === "string" ? (colors[hue] as Scale) : hue;
}

/** CSS variables for a dark theme built on `neutral` and `surface`, with some accents swapped. */
function darkVariables(neutral: Scale, surface: string, hues: Hues = {}) {
  const vars: Record<string, string> = { "--white": rgb(surface) };
  for (const name of THEMED) {
    const source = name === "slate" ? null : accentScale(name, hues);
    for (const shade of SHADES) {
      const tint = DARK_TINTS[shade];
      vars[`--${name}-${shade}`] = !source
        ? rgb(neutral[shade])
        : tint
          ? mix(source[tint.from], surface, tint.amount)
          : rgb(source[ACCENT_MIRROR[shade]]);
    }
  }
  return vars;
}

/** CSS variables for a light theme: `neutral` for slate, `surface` for cards, accents used as they are. */
function lightVariables(neutral: Scale, surface: string, hues: Hues = {}) {
  const vars: Record<string, string> = { "--white": rgb(surface) };
  for (const name of THEMED) {
    const source = name === "slate" ? neutral : accentScale(name, hues);
    for (const shade of SHADES) vars[`--${name}-${shade}`] = rgb(source[shade]);
  }
  return vars;
}

/*
 * Anime themes (lib/theme.ts). Each neutral scale follows DARK_NEUTRAL's roles
 * (50 page, 100 hovers, 200-300 borders, 400-600 icons and muted text, 700-950
 * text); light themes run the other way round, like Tailwind's slate. Indigo
 * (buttons, links, selection) becomes each theme's accent, with its 600 shade
 * dark enough for white text. The coloured sidebars of the light themes get a
 * dark palette of their own. Glow and other effects are in globals.css.
 */
const SOLO_NEUTRAL: Scale = {
  50: "#05070f", 100: "#111a30", 200: "#16223d", 300: "#22335a", 400: "#4a5f8c", 500: "#7088b8",
  600: "#9fb3d9", 700: "#c4d4f2", 800: "#d6e2f8", 900: "#e6eefc", 950: "#f3f7fe",
};
const SOLO_SURFACE = "#0a1020";
const SOLO_HUES: Hues = { indigo: "blue", violet: "purple" };

/** Orange accent for Dragon Ball Z, Haikyuu!! and Naruto; 600 is the button shade. */
const ORANGE: Scale = {
  50: "#fff7ed", 100: "#ffedd5", 200: "#fed7aa", 300: "#fdba74", 400: "#fb923c", 500: "#f26b1d",
  600: "#c2410c", 700: "#9a3412", 800: "#7c2d12", 900: "#5c210d", 950: "#431407",
};

const DRAGON_BALL_NEUTRAL: Scale = {
  50: "#fff6e8", 100: "#fbe9cf", 200: "#f1d6b0", 300: "#e2bf8f", 400: "#b8976a", 500: "#7f6342",
  600: "#5f4a33", 700: "#3f3550", 800: "#2c2a45", 900: "#1d2340", 950: "#121630",
};
/** Capsule-blue sidebar. */
const DRAGON_BALL_SIDEBAR: Scale = {
  50: "#183f86", 100: "#2a5cb3", 200: "#3566bd", 300: "#4a78c8", 400: "#a9bfe6", 500: "#c3d3ef",
  600: "#dbe5f7", 700: "#eaf0fb", 800: "#f3f7fd", 900: "#ffffff", 950: "#ffffff",
};

const NARUTO_NEUTRAL: Scale = {
  50: "#f4ecdc", 100: "#ecdfc4", 200: "#d9c9a8", 300: "#c9b58e", 400: "#a8977a", 500: "#6f5f45",
  600: "#55493a", 700: "#3a3f52", 800: "#2a2f3d", 900: "#1c2740", 950: "#121a2e",
};
/** Headband-navy sidebar. */
const NARUTO_SIDEBAR: Scale = {
  50: "#16203a", 100: "#26324f", 200: "#2f3d5e", 300: "#3d4d72", 400: "#8d9bbd", 500: "#a9b5d0",
  600: "#c9d3e8", 700: "#dfe5f2", 800: "#eef1f8", 900: "#ffffff", 950: "#ffffff",
};

const HAIKYUU_NEUTRAL: Scale = {
  50: "#fbf7ef", 100: "#f0e8d8", 200: "#e6dcc8", 300: "#d8ccb4", 400: "#a39a88", 500: "#666666",
  600: "#4d4d4d", 700: "#2e2e2e", 800: "#1f1f1f", 900: "#141414", 950: "#0a0a0a",
};
/** Jersey-black sidebar. */
const HAIKYUU_SIDEBAR: Scale = {
  50: "#0f0f0f", 100: "#1f1f1f", 200: "#2a2a2a", 300: "#3a3a3a", 400: "#8a8a8a", 500: "#a3a3a3",
  600: "#c4c4c4", 700: "#e0e0e0", 800: "#eeeeee", 900: "#ffffff", 950: "#ffffff",
};

const DEMON_SLAYER_NEUTRAL: Scale = {
  50: "#121615", 100: "#1c2321", 200: "#232b28", 300: "#2f3a35", 400: "#5b6a63", 500: "#84928b",
  600: "#a9b5af", 700: "#c9d3ce", 800: "#dbe3df", 900: "#e6ece8", 950: "#f2f5f3",
};
const DEMON_SLAYER_SURFACE = "#171c1a";
/** Haori green; its 300 is the light text shade on the dark surface. */
const HAORI_GREEN: Scale = {
  50: "#ecf7f1", 100: "#d2ecdf", 200: "#a6d9c0", 300: "#6fcf9f", 400: "#3fae7c", 500: "#23885f",
  600: "#1c6b4f", 700: "#175a43", 800: "#134836", 900: "#0f392b", 950: "#08201a",
};

const TITAN_NEUTRAL: Scale = {
  50: "#1c1d19", 100: "#26271f", 200: "#2f3029", 300: "#3a3b33", 400: "#5f5d52", 500: "#9a9582",
  600: "#aaa490", 700: "#c9c2ad", 800: "#d9d2bf", 900: "#e6dfcb", 950: "#f1ead6",
};
const TITAN_SURFACE = "#2a2b24";
/** Wall brick; 600 is the button shade, 300 the light text shade on the olive cards. */
const BRICK: Scale = {
  50: "#fbf1ee", 100: "#f4dcd5", 200: "#e8b9ab", 300: "#d98f7b", 400: "#c2674f", 500: "#a64a35",
  600: "#8c3b2b", 700: "#732f22", 800: "#5c261c", 900: "#451c15", 950: "#2b110c",
};

const HUNTER_NEUTRAL: Scale = {
  50: "#eef5ea", 100: "#e2ecdc", 200: "#d2dfcb", 300: "#bccdb3", 400: "#8a9a83", 500: "#5c6b57",
  600: "#46533f", 700: "#2c3529", 800: "#1f261c", 900: "#141a12", 950: "#0b0f0a",
};
/** Gon green; 600 is the button shade. */
const GON_GREEN: Scale = {
  50: "#ecf8f0", 100: "#d2f0dc", 200: "#a6e0b9", 300: "#6fcb8f", 400: "#3fbf6a", 500: "#2a9a50",
  600: "#1e7a3c", 700: "#186331", 800: "#144f28", 900: "#0f3b1e", 950: "#082312",
};

const DEATH_NOTE_NEUTRAL: Scale = {
  50: "#0b0b0b", 100: "#1c1c1c", 200: "#262626", 300: "#333333", 400: "#5c5a56", 500: "#9a958c",
  600: "#b3ada3", 700: "#cfc9bf", 800: "#ddd8cf", 900: "#ebe7e0", 950: "#f5f2ec",
};
const DEATH_NOTE_SURFACE = "#141414";
/** Red ink; 600 is the button shade, 300 the text shade on black. */
const INK_RED: Scale = {
  50: "#fdeced", 100: "#f9d0d2", 200: "#f2a1a5", 300: "#e86a70", 400: "#d93b43", 500: "#c41f28",
  600: "#b3121b", 700: "#940f17", 800: "#750c12", 900: "#57090e", 950: "#33050a",
};

const themeVariables = plugin(({ addBase }) => {
  addBase({
    ":root": lightVariables(palette("slate"), "#ffffff"),
    ".dark": darkVariables(DARK_NEUTRAL, DARK_SURFACE),
    ".dark.solo-leveling": darkVariables(SOLO_NEUTRAL, SOLO_SURFACE, SOLO_HUES),
    ".dark.demon-slayer": darkVariables(DEMON_SLAYER_NEUTRAL, DEMON_SLAYER_SURFACE, { indigo: HAORI_GREEN }),
    ".dark.attack-on-titan": darkVariables(TITAN_NEUTRAL, TITAN_SURFACE, { indigo: BRICK }),
    ".dark.death-note": darkVariables(DEATH_NOTE_NEUTRAL, DEATH_NOTE_SURFACE, { indigo: INK_RED }),
    ".dragon-ball": lightVariables(DRAGON_BALL_NEUTRAL, "#ffffff", { indigo: ORANGE }),
    ".dragon-ball .theme-sidebar": darkVariables(DRAGON_BALL_SIDEBAR, "#1f4fa3", { indigo: ORANGE }),
    ".naruto": lightVariables(NARUTO_NEUTRAL, "#fffaf0", { indigo: ORANGE }),
    ".naruto .theme-sidebar": darkVariables(NARUTO_SIDEBAR, "#1c2740", { indigo: ORANGE }),
    ".haikyuu": lightVariables(HAIKYUU_NEUTRAL, "#ffffff", { indigo: ORANGE }),
    ".hunter-x-hunter": lightVariables(HUNTER_NEUTRAL, "#ffffff", { indigo: GON_GREEN }),
    ".hunter-x-hunter .theme-sidebar": darkVariables(HAIKYUU_SIDEBAR, "#141414", { indigo: GON_GREEN }),
    ".haikyuu .theme-sidebar": darkVariables(HAIKYUU_SIDEBAR, "#141414", { indigo: ORANGE }),
  });
});

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: { sans: ["var(--font-inter)", ...defaultTheme.fontFamily.sans] },
      colors: { white: "rgb(var(--white) / <alpha-value>)", ...themedColors },
    },
  },
  plugins: [themeVariables],
};

export default config;
