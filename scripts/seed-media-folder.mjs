// DEV-ONLY: where the photo seed scripts put their files. The API serves this folder at /media.
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { ROOT } from "./migrations.mjs";

if (existsSync(join(ROOT, ".env"))) process.loadEnvFile(join(ROOT, ".env"));
const folder = resolve(ROOT, process.env.MEDIA_DIRECTORY ?? ".data/media", "product-media");

/** Saves one product photo, replacing an earlier one. */
export async function saveSeedPhoto(path, bytes) {
  const file = join(folder, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, bytes);
}
