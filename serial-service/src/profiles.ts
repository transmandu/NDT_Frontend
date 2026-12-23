import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  ProfileValidationError,
  validateProfile,
  type DeviceProfile,
} from "./engine/validateProfile";

/**
 * Catálogo versionado de perfiles de dispositivo.
 *
 * __dirname es `src/` con tsx y `dist/` compilado, por lo que `../profiles`
 * resuelve a la carpeta `profiles/` del paquete en ambos casos.
 */
export const DEFAULT_PROFILES_DIR = path.resolve(__dirname, "..", "profiles");
export const DEFAULT_DEVICE_PROFILE = "torque_comparator@1";

export interface LoadedProfile {
  profile: DeviceProfile;
  hash: string;
  filePath: string;
}

export interface LoadProfilesOptions {
  /** Verificar que simulation.fixture exista en el paquete (por defecto true). */
  checkFixture?: boolean;
}

export function parseProfileSelector(selector: string): {
  id: string;
  version: number;
} {
  const trimmed = selector.trim();
  const match = /^([a-z0-9][a-z0-9_-]*)@([1-9]\d*)$/i.exec(trimmed);
  if (!match) {
    throw new ProfileValidationError(
      `DEVICE_PROFILE inválido: "${selector}". Formato esperado: <profile_id>@<version> (ej. "${DEFAULT_DEVICE_PROFILE}").`,
    );
  }
  const version = Number(match[2]);
  if (!Number.isSafeInteger(version)) {
    throw new ProfileValidationError(
      `DEVICE_PROFILE con versión fuera de rango: "${selector}".`,
    );
  }
  return { id: match[1], version };
}

export function profileKey(
  profile: Pick<DeviceProfile, "profile_id" | "profile_version">,
): string {
  return `${profile.profile_id}@${profile.profile_version}`;
}

/**
 * Carga y valida todos los perfiles `*.json` del directorio.
 * Rechaza versiones duplicadas y fixtures inexistentes antes de abrir el puerto.
 */
export function loadAllProfiles(
  profilesDir: string = DEFAULT_PROFILES_DIR,
  options: LoadProfilesOptions = {},
): LoadedProfile[] {
  const checkFixture = options.checkFixture !== false;
  if (!fs.existsSync(profilesDir)) {
    throw new ProfileValidationError(
      `Directorio de perfiles no encontrado: ${profilesDir}`,
    );
  }

  const files = fs
    .readdirSync(profilesDir)
    .filter((name) => name.toLowerCase().endsWith(".json"))
    .sort();

  const seenKeys = new Map<string, string>();
  const packageRoot = path.resolve(profilesDir, "..");
  const loaded: LoadedProfile[] = [];

  for (const fileName of files) {
    const filePath = path.join(profilesDir, fileName);
    const rawContent = fs.readFileSync(filePath, "utf8");
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawContent);
    } catch (err) {
      throw new ProfileValidationError(
        `Perfil ${fileName} no es JSON válido: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const profile = validateProfile(parsed);
    const key = profileKey(profile);
    const previous = seenKeys.get(key);
    if (previous) {
      throw new ProfileValidationError(
        `Perfil duplicado ${key}: declarado en ${previous} y ${fileName}.`,
      );
    }
    seenKeys.set(key, fileName);

    if (checkFixture && profile.simulation?.fixture) {
      const fixturePath = path.isAbsolute(profile.simulation.fixture)
        ? profile.simulation.fixture
        : path.resolve(packageRoot, profile.simulation.fixture);
      if (!fs.existsSync(fixturePath)) {
        throw new ProfileValidationError(
          `Fixture de simulación no encontrado para ${key}: ${fixturePath}.`,
        );
      }
    }

    loaded.push({
      profile,
      hash: crypto.createHash("sha256").update(rawContent).digest("hex"),
      filePath,
    });
  }

  if (loaded.length === 0) {
    throw new ProfileValidationError(
      `No se encontraron perfiles *.json en ${profilesDir}.`,
    );
  }
  return loaded;
}

/** Resuelve el perfil activo indicado por DEVICE_PROFILE (<id>@<version>). */
export function loadActiveProfile(
  selector: string = DEFAULT_DEVICE_PROFILE,
  profilesDir: string = DEFAULT_PROFILES_DIR,
  options: LoadProfilesOptions = {},
): LoadedProfile {
  const { id, version } = parseProfileSelector(selector);
  const all = loadAllProfiles(profilesDir, options);
  const found = all.find(
    (entry) =>
      entry.profile.profile_id === id &&
      entry.profile.profile_version === version,
  );
  if (!found) {
    const available = all.map((entry) => profileKey(entry.profile)).join(", ");
    throw new ProfileValidationError(
      `Perfil activo "${selector}" no encontrado. Perfiles disponibles: ${available}.`,
    );
  }
  return found;
}
