// Renders public/icons/icon.svg into the PNG sizes the web app manifest and iOS need.
// Usage: npm run icons
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../public/icons/', import.meta.url));
const svg = await readFile(dir + 'icon.svg');

const sizes = [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['maskable-512.png', 512], // artwork already keeps its detail inside the 80% safe zone
  ['apple-touch-icon.png', 180],
];

for (const [name, size] of sizes) {
  await sharp(svg, { density: 300 }).resize(size, size).png().toFile(dir + name);
  console.log('wrote', name);
}
