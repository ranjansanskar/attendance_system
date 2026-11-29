// Copies the face models Human.js needs from node_modules into public/models/human,
// so the app serves them itself instead of depending on a CDN. Runs after `npm install`.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "@vladmandic", "human", "models");
const to = join(root, "public", "models", "human");
const MODELS = ["blazeface", "facemesh", "faceres", "antispoof", "liveness"];

if (!existsSync(from)) {
  console.warn("copy-face-models: @vladmandic/human not installed yet, skipping");
  process.exit(0);
}
mkdirSync(to, { recursive: true });
for (const m of MODELS) {
  for (const ext of [".json", ".bin"]) copyFileSync(join(from, m + ext), join(to, m + ext));
}
console.log(`copy-face-models: copied ${MODELS.length} models to public/models/human`);
