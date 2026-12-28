/**
 * Copia el worker y los recursos estáticos de pdfjs-dist a public/pdfjs/ para
 * que el visor público sirva todo desde el propio origen (sin CDN externo, que
 * además delataría tokens/referrers a terceros o fallaría sin internet).
 *
 * Corre en postinstall, predev y prebuild; public/pdfjs está en .gitignore.
 */
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const pdfjsRoot = dirname(require.resolve("pdfjs-dist/package.json"));
const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const dest = join(projectRoot, "public", "pdfjs");

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });

cpSync(
  join(pdfjsRoot, "build", "pdf.worker.min.mjs"),
  join(dest, "pdf.worker.min.mjs"),
);
for (const dir of ["standard_fonts", "cmaps", "wasm", "iccs"]) {
  cpSync(join(pdfjsRoot, dir), join(dest, dir), { recursive: true });
}
