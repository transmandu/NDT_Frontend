import fs from "node:fs";
import path from "node:path";
import { createFrameCodec } from "../src/engine/codec";
import { FrameStream } from "../src/engine/frameStream";
import type { DeviceProfile } from "../src/engine/validateProfile";
import {
  DEFAULT_DEVICE_PROFILE,
  DEFAULT_PROFILES_DIR,
  loadAllProfiles,
  profileKey,
} from "../src/profiles";

const PACKAGE_ROOT = path.resolve(DEFAULT_PROFILES_DIR, "..");

interface FixtureReplay {
  decodedFrames: number;
  invalidFrames: number;
  prefixes: string[];
}

function replayFixture(profile: DeviceProfile): FixtureReplay | null {
  const fixture = profile.simulation?.fixture;
  if (!fixture) return null;

  const fixturePath = path.isAbsolute(fixture)
    ? fixture
    : path.resolve(PACKAGE_ROOT, fixture);
  if (!fs.existsSync(fixturePath)) {
    throw new Error(
      `Fixture no encontrado para ${profileKey(profile)}: ${fixturePath}`,
    );
  }

  const stream = new FrameStream(createFrameCodec(profile));
  const { frames, invalidFrames } = stream.push(fs.readFileSync(fixturePath));
  if (frames.length === 0) {
    throw new Error(
      `Fixture sin tramas válidas para ${profileKey(profile)}: ${fixturePath}`,
    );
  }
  if (invalidFrames.length > 0) {
    throw new Error(
      `Fixture con ${invalidFrames.length} trama(s) inválida(s) para ${profileKey(profile)}: ` +
        invalidFrames.map((f) => `${f.reason} (${f.rawHex})`).join("; "),
    );
  }

  for (const frame of frames) {
    if (!profile.metrology.frame_profiles[frame.prefixHex]) {
      throw new Error(
        `Trama del fixture con prefijo "${frame.prefixHex}" sin perfil de factor en ${profileKey(profile)}.`,
      );
    }
  }

  return {
    decodedFrames: frames.length,
    invalidFrames: invalidFrames.length,
    prefixes: [...new Set(frames.map((frame) => frame.prefixHex))],
  };
}

function cell(value: string): string {
  return value.replace(/\|/g, "\\|");
}

const ACTA_DOCS: Record<string, string> = {
  "VAL-FACTOR-2026-11-29-01": "docs/scale-factor-validation.md",
};

function actaReference(validationId: string, provisional: boolean): string {
  const doc = ACTA_DOCS[validationId] ?? `docs/${validationId}.md`;
  if (fs.existsSync(path.join(PACKAGE_ROOT, doc))) {
    const relative = path.posix.basename(doc);
    return `[${cell(doc)}](${encodeURIComponent(relative)})`;
  }
  return provisional
    ? "sin acta firmada (provisional)"
    : "sin documento de acta";
}

function buildTable(loaded: ReturnType<typeof loadAllProfiles>): string {
  const header = [
    "| Perfil | Prefijo (hex) | Factor | Unidad | Validación | Acta | Provisional | Adaptador |",
    "|---|---|---:|---|---|---|---|---|",
  ];
  const rows: string[] = [];
  for (const { profile } of loaded) {
    const entries = Object.entries(profile.metrology.frame_profiles).sort(
      ([a], [b]) => a.localeCompare(b),
    );
    for (const [prefix, entry] of entries) {
      const provisional = entry.scale_factor_provisional;
      rows.push(
        `| ${cell(profileKey(profile))} | \`${prefix}\` | ${entry.scale_factor} | ${cell(profile.metrology.unit)} | \`${cell(entry.scale_factor_validation_id)}\` | ${actaReference(entry.scale_factor_validation_id, provisional)} | ${provisional ? "sí" : "no"} | \`${profile.target.adapter}\` |`,
      );
    }
  }
  return [...header, ...rows].join("\n");
}

function buildReport(
  loaded: ReturnType<typeof loadAllProfiles>,
  replays: Map<string, FixtureReplay>,
): string {
  const lines: string[] = [
    "# Registro de protocolos seriales",
    "",
    "Tabla generada por `npm run profile:validate -- --report` desde los archivos",
    "versionados en `profiles/`. **No editar a mano**: cada factor declarado debe",
    "estar respaldado por un acta de validación documentada.",
    "",
    `Perfil activo por defecto: \`${DEFAULT_DEVICE_PROFILE}\`.`,
    "",
    "## Tramas registradas",
    "",
    buildTable(loaded),
    "",
    "## Reproducción de fixtures",
    "",
    "| Perfil | Fixture | Tramas decodificadas | Tramas inválidas | Prefijos observados |",
    "|---|---|---:|---:|---|",
  ];

  for (const { profile } of loaded) {
    const replay = replays.get(profileKey(profile));
    if (!replay) continue;
    lines.push(
      `| \`${profileKey(profile)}\` | \`${profile.simulation?.fixture}\` | ${replay.decodedFrames} | ${replay.invalidFrames} | ${replay.prefixes.map((p) => `\`${p}\``).join(", ")} |`,
    );
  }

  lines.push(
    "",
    "## Reglas de validación",
    "",
    "- Todo factor declara `scale_factor_validation_id` (mínimo 6 caracteres).",
    "- Un ID `PROVISIONAL-*` fuerza `scale_factor_provisional: true`; el frontend exige confirmación del operador.",
    "- Los prefijos no se solapan ni se repiten y todos comienzan con `start_byte`.",
    "- `terminator_byte` no puede igualar `start_byte` y coincide con `serial.terminator_hex`.",
    "- El fixture de simulación debe decodificar sin tramas inválidas y con prefijos registrados.",
    "",
    "Para registrar un equipo nuevo seguí [`docs/serial-profiles.md`](serial-profiles.md).",
    "",
  );
  return lines.join("\n");
}

function main(): void {
  const args = process.argv.slice(2);
  const writeReport = args.includes("--report");
  const loaded = loadAllProfiles();
  const replays = new Map<string, FixtureReplay>();

  for (const entry of loaded) {
    const replay = replayFixture(entry.profile);
    if (replay) replays.set(profileKey(entry.profile), replay);
  }

  console.log(
    `Perfiles válidos: ${loaded.length} · Activo por defecto: ${DEFAULT_DEVICE_PROFILE}`,
  );
  console.log("");
  console.log(buildTable(loaded));
  console.log("");

  for (const { profile, hash } of loaded) {
    const replay = replays.get(profileKey(profile));
    console.log(
      `  ${profileKey(profile)} · sha256=${hash.slice(0, 12)} · ${profile.codec.type} · ` +
        `fixture=${replay ? `${replay.decodedFrames} tramas OK` : "sin fixture"}`,
    );
  }

  if (writeReport) {
    const reportPath = path.join(PACKAGE_ROOT, "docs", "protocol-registry.md");
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, buildReport(loaded, replays), "utf8");
    console.log(`\nRegistro actualizado: ${reportPath}`);
  }
}

try {
  main();
} catch (err) {
  console.error(
    `Validación de perfiles falló: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(1);
}
