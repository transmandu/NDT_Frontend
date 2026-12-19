// Formatea solo los archivos que tu rama cambia respecto a main. El resto del
// repo todavia no sigue el preset y se normaliza a medida que se edite.
import { execFileSync } from "node:child_process";

const EXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|css|md|yml|yaml)$/;

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" });
}

let base = "origin/main";
try {
  git(["rev-parse", "--verify", "--quiet", base]);
} catch {
  base = "main";
}

let files;
try {
  const merged = [
    git(["diff", "--name-only", "--diff-filter=d", `${base}...HEAD`]),
    git(["diff", "--name-only", "--diff-filter=d"]),
    git(["diff", "--name-only", "--diff-filter=d", "--cached"]),
    git(["ls-files", "--others", "--exclude-standard"]),
  ].join("\n");

  files = [
    ...new Set(
      merged
        .split("\n")
        .map((f) => f.trim())
        .filter((f) => f && EXT.test(f)),
    ),
  ];
} catch (error) {
  console.error(`No se pudo comparar contra ${base}:`, error.message);
  process.exit(1);
}

if (files.length === 0) {
  console.log(
    "No hay archivos formateables cambiados respecto a " + base + ".",
  );
  process.exit(0);
}

console.log(`Formateando ${files.length} archivo(s):`);
for (const f of files) console.log("  " + f);

execFileSync(
  "node",
  ["node_modules/prettier/bin/prettier.cjs", "--write", ...files],
  { stdio: "inherit" },
);
