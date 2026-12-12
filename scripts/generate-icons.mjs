// Génère les icônes PNG de la PWA à partir des SVG de public/icons.
// Usage : npm run icons
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import sharp from "sharp";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
const icon = await readFile(path.join(dir, "icon.svg"));
const maskable = await readFile(path.join(dir, "icon-maskable.svg"));

const outputs = [
  { src: icon, size: 192, file: "icon-192.png" },
  { src: icon, size: 512, file: "icon-512.png" },
  { src: maskable, size: 512, file: "icon-maskable-512.png" },
  { src: maskable, size: 192, file: "icon-maskable-192.png" },
  { src: icon, size: 180, file: "apple-touch-icon.png" },
];

for (const { src, size, file } of outputs) {
  await sharp(src, { density: 300 }).resize(size, size).flatten({ background: "#2F5D46" }).png().toFile(path.join(dir, file));
  console.log(`✔ ${file} (${size}×${size})`);
}
