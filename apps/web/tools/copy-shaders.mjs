// Copies the design's WebGL shaders (design/shaders/*.glsl, owned by the design) into
// public/shaders so <ShaderCanvas src="/shaders/<name>.glsl"> can fetch them as-is.
// Runs before `dev` and `build`. Never moves or edits the originals.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const from = resolve(here, "../../../design/shaders");
const to = resolve(here, "../public/shaders");

if (!existsSync(from)) {
  console.warn(`[copy-shaders] ${from} not found; keeping existing public/shaders`);
  process.exit(0);
}
mkdirSync(to, { recursive: true });
const files = readdirSync(from).filter((f) => f.endsWith(".glsl"));
for (const f of files) copyFileSync(join(from, f), join(to, f));
console.log(`[copy-shaders] ${files.length} shaders -> public/shaders`);
