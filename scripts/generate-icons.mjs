/**
 * Draws the app icons from the sidebar's brand mark (Lucide's CalendarCheck,
 * white on indigo-600): the web app's icons in public/icons and, once the
 * Android project exists, its launcher icons and splash screens. Run after
 * changing the mark:
 *   node scripts/generate-icons.mjs
 * Uses sharp, which Next.js already installs.
 */
import sharp from "sharp";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";

const BRAND = "#4f46e5";
const GLYPH = `<path d="M8 2v3"/><path d="M16 2v3"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="m9 15 2 2 4-4"/>`;

/**
 * An icon `width` x `height` (default square). `inset`: the glyph's size as a
 * share of the shorter side. `shape`: "rounded" (corners at 22%), "square"
 * (full bleed, for icons the OS masks), "circle", "none" (transparent, glyph
 * only) or "splash" (white page with a rounded icon in the middle).
 */
function svg(width, { inset, shape, height = width }) {
  const side = Math.min(width, height);
  if (shape === "splash") {
    const icon = side * 0.32;
    const inner = svg(icon, { inset: 0.56, shape: "rounded" });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#ffffff"/>
  <svg x="${(width - icon) / 2}" y="${(height - icon) / 2}" width="${icon}" height="${icon}" viewBox="0 0 ${icon} ${icon}">${inner.replace(/^<svg[^>]*>|<\/svg>$/g, "")}</svg></svg>`;
  }
  const glyph = side * inset;
  const background = {
    rounded: `<rect width="${width}" height="${height}" rx="${side * 0.22}" fill="${BRAND}"/>`,
    square: `<rect width="${width}" height="${height}" fill="${BRAND}"/>`,
    circle: `<circle cx="${width / 2}" cy="${height / 2}" r="${side / 2}" fill="${BRAND}"/>`,
    none: "",
  }[shape];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${background}
  <g transform="translate(${(width - glyph) / 2} ${(height - glyph) / 2}) scale(${glyph / 24})" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPH}</g>
</svg>`;
}

async function draw(path, width, options) {
  await sharp(Buffer.from(svg(width, options))).png().toFile(path);
  console.log(path);
}

await mkdir("public/icons", { recursive: true });
await draw("public/icons/icon-192.png", 192, { inset: 0.56, shape: "rounded" });
await draw("public/icons/icon-512.png", 512, { inset: 0.56, shape: "rounded" });
// Android crops maskable icons to a shape: keep the glyph inside the middle 80%.
await draw("public/icons/icon-maskable-512.png", 512, { inset: 0.5, shape: "square" });
// iOS rounds the corners itself.
await draw("public/icons/apple-touch-icon.png", 180, { inset: 0.56, shape: "square" });
await draw("public/icons/favicon-32.png", 32, { inset: 0.66, shape: "rounded" });

const RES = "android/app/src/main/res";
if (existsSync(RES)) {
  const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [density, scale] of Object.entries(DENSITIES)) {
    const dir = `${RES}/mipmap-${density}`;
    await draw(`${dir}/ic_launcher.png`, 48 * scale, { inset: 0.56, shape: "rounded" });
    await draw(`${dir}/ic_launcher_round.png`, 48 * scale, { inset: 0.52, shape: "circle" });
    // Adaptive icon layer (108dp; the launcher shows the middle 72dp or less) on the brand colour.
    await draw(`${dir}/ic_launcher_foreground.png`, 108 * scale, { inset: 0.36, shape: "none" });
  }
  const SPLASH = { "": [480, 320], "-land-mdpi": [480, 320], "-land-hdpi": [800, 480], "-land-xhdpi": [1280, 720], "-land-xxhdpi": [1600, 960], "-land-xxxhdpi": [1920, 1280],
    "-port-mdpi": [320, 480], "-port-hdpi": [480, 800], "-port-xhdpi": [720, 1280], "-port-xxhdpi": [960, 1600], "-port-xxxhdpi": [1280, 1920] };
  for (const [suffix, [width, height]] of Object.entries(SPLASH)) {
    await draw(`${RES}/drawable${suffix}/splash.png`, width, { height, shape: "splash" });
  }
}
