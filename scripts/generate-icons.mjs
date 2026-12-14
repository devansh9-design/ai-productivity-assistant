/**
 * Draws the app icons in public/icons from the sidebar's brand mark (Lucide's
 * CalendarCheck, white on indigo-600). Run once after changing the mark:
 *   node scripts/generate-icons.mjs
 * Uses sharp, which Next.js already installs.
 */
import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const BRAND = "#4f46e5";
const GLYPH = `<path d="M8 2v3"/><path d="M16 2v3"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="m9 15 2 2 4-4"/>`;

/** `inset`: share of the icon the glyph fills; `radius`: corner rounding as a share of the size (0 for full-bleed icons the OS masks). */
function svg(size, { inset, radius }) {
  const glyph = size * inset;
  const offset = (size - glyph) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${size * radius}" fill="${BRAND}"/>
  <g transform="translate(${offset} ${offset}) scale(${glyph / 24})" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPH}</g>
</svg>`;
}

const ICONS = [
  ["icon-192.png", 192, { inset: 0.56, radius: 0.22 }],
  ["icon-512.png", 512, { inset: 0.56, radius: 0.22 }],
  // Android crops maskable icons to a shape: keep the glyph inside the middle 80%.
  ["icon-maskable-512.png", 512, { inset: 0.5, radius: 0 }],
  // iOS rounds the corners itself.
  ["apple-touch-icon.png", 180, { inset: 0.56, radius: 0 }],
  ["favicon-32.png", 32, { inset: 0.66, radius: 0.22 }],
];

await mkdir("public/icons", { recursive: true });
for (const [name, size, options] of ICONS) {
  await sharp(Buffer.from(svg(size, options))).png().toFile(`public/icons/${name}`);
  console.log(`public/icons/${name}`);
}
