import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const infra = dirname(fileURLToPath(import.meta.url));
const root = resolve(infra, "..");
const web = join(root, "apps/web");
const fonts = join(web, "node_modules/@fontsource-variable/manrope/files");
const output = join(root, ".local/campaign/2027");
await mkdir(output, { recursive: true });
const inputs = {
  "index.html": join(infra, "campaign/index.html"),
  "style.css": join(infra, "campaign/style.css"),
  "app.js": join(infra, "campaign/app.js"),
  "logo.png": join(web, "public/logo.png"),
  "Manrope.LICENSE": join(web, "public/Manrope.LICENSE"),
  "Manrope.woff2": join(fonts, "manrope-latin-wght-normal.woff2"),
  "ManropeCyr.woff2": join(fonts, "manrope-cyrillic-wght-normal.woff2"),
};
for (const [file, input] of Object.entries(inputs)) {
  await copyFile(input, join(output, file));
}
console.log("Prepared .local/campaign/2027");
