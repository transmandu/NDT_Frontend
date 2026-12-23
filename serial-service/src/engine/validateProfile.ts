/**
 * Esquema y validación pura de perfiles de dispositivo serial.
 *
 * Un perfil declara todo lo que varía entre equipos (parámetros del puerto,
 * codec de trama, catálogo de prefijos y factores metrológicos validados),
 * sin introducir lógica en el motor. La validación es estricta: ante la duda,
 * el servicio se niega a arrancar antes de abrir el puerto.
 */

export const SUPPORTED_PROFILE_SCHEMA_VERSION = 1 as const;
export const SUPPORTED_CODEC_TYPES = ["delimited_ascii"] as const;
export const SUPPORTED_TARGET_ADAPTERS = ["torque_grid"] as const;

export type CodecType = (typeof SUPPORTED_CODEC_TYPES)[number];
export type TargetAdapter = (typeof SUPPORTED_TARGET_ADAPTERS)[number];
export type SerialParity = "none" | "even" | "odd" | "mark" | "space";
export type SerialFlowControl = "none" | "rtscts" | "xonxoff";

export interface ProfileFrameMetrology {
  scale_factor: number;
  scale_factor_validation_id: string;
  scale_factor_provisional: boolean;
}

export interface DeviceProfile {
  schema_version: typeof SUPPORTED_PROFILE_SCHEMA_VERSION;
  profile_id: string;
  profile_version: number;
  device_id: string;
  display_name: string;
  serial: {
    baud_rate: number;
    data_bits: 5 | 6 | 7 | 8;
    parity: SerialParity;
    stop_bits: 1 | 1.5 | 2;
    flow_control: SerialFlowControl;
    terminator_hex: string;
  };
  codec: {
    type: CodecType;
    start_byte: string;
    terminator_byte: string;
    max_frame_length: number;
    max_buffer_size: number;
    stale_partial_frame_ms: number;
    value_pattern: string;
    prefixes: string[];
  };
  metrology: {
    unit: string;
    default: ProfileFrameMetrology;
    frame_profiles: Record<string, ProfileFrameMetrology>;
  };
  target: {
    category: string;
    adapter: TargetAdapter;
    grid_id?: string;
  };
  simulation?: {
    fixture?: string;
  };
}

export class ProfileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProfileValidationError";
  }
}

const HEX_BYTE_REGEX = /^[0-9a-fA-F]{2}$/;
const HEX_PREFIX_REGEX = /^(?:[0-9a-fA-F]{2})+$/;
const VALID_DATA_BITS = [5, 6, 7, 8];
const VALID_STOP_BITS = [1, 1.5, 2];
const VALID_PARITIES: readonly SerialParity[] = [
  "none",
  "even",
  "odd",
  "mark",
  "space",
];
const VALID_FLOW_CONTROLS: readonly SerialFlowControl[] = [
  "none",
  "rtscts",
  "xonxoff",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ProfileValidationError(`${field} debe ser una cadena no vacía.`);
  }
  return value.trim();
}

function requirePositiveFinite(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new ProfileValidationError(
      `${field} debe ser un número positivo finito.`,
    );
  }
  return value;
}

function requireHexByte(value: unknown, field: string): string {
  const raw = requireNonEmptyString(value, field);
  if (!HEX_BYTE_REGEX.test(raw)) {
    throw new ProfileValidationError(
      `${field} debe ser un byte hexadecimal de 2 dígitos (ej. "0D").`,
    );
  }
  return raw.toLowerCase();
}

function requireOneOf<T extends string | number>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T {
  if (!allowed.includes(value as T)) {
    throw new ProfileValidationError(
      `${field} inválido: "${String(value)}". Valores permitidos: ${allowed.join(", ")}.`,
    );
  }
  return value as T;
}

function validateFrameMetrology(
  value: unknown,
  field: string,
): ProfileFrameMetrology {
  if (!isRecord(value)) {
    throw new ProfileValidationError(
      `${field} debe ser un objeto de metrología.`,
    );
  }
  const scaleFactor = requirePositiveFinite(
    value.scale_factor,
    `${field}.scale_factor`,
  );
  const validationId = requireNonEmptyString(
    value.scale_factor_validation_id,
    `${field}.scale_factor_validation_id`,
  );
  if (validationId.length < 6) {
    throw new ProfileValidationError(
      `${field}.scale_factor_validation_id debe tener al menos 6 caracteres.`,
    );
  }
  if (typeof value.scale_factor_provisional !== "boolean") {
    throw new ProfileValidationError(
      `${field}.scale_factor_provisional debe ser booleano.`,
    );
  }
  const provisionalByPolicy = /^provisional/i.test(validationId);
  if (provisionalByPolicy && !value.scale_factor_provisional) {
    throw new ProfileValidationError(
      `${field}.scale_factor_provisional no puede ser false cuando el ID comienza con "PROVISIONAL-".`,
    );
  }
  return {
    scale_factor: scaleFactor,
    scale_factor_validation_id: validationId,
    scale_factor_provisional: value.scale_factor_provisional,
  };
}

/**
 * Valida un perfil crudo (JSON parseado) y devuelve una copia normalizada.
 * Lanza ProfileValidationError si falta cualquier dato obligatorio o viola una
 * regla de seguridad metrológica / de protocolo.
 */
export function validateProfile(raw: unknown): DeviceProfile {
  if (!isRecord(raw)) {
    throw new ProfileValidationError("El perfil debe ser un objeto JSON.");
  }
  if (raw.schema_version !== SUPPORTED_PROFILE_SCHEMA_VERSION) {
    throw new ProfileValidationError(
      `schema_version no soportado: "${String(raw.schema_version)}". Se requiere ${SUPPORTED_PROFILE_SCHEMA_VERSION}.`,
    );
  }

  const profileId = requireNonEmptyString(raw.profile_id, "profile_id");
  const deviceId = requireNonEmptyString(raw.device_id, "device_id");
  const displayName = requireNonEmptyString(raw.display_name, "display_name");
  if (
    typeof raw.profile_version !== "number" ||
    !Number.isSafeInteger(raw.profile_version) ||
    raw.profile_version < 1
  ) {
    throw new ProfileValidationError(
      "profile_version debe ser un entero positivo.",
    );
  }

  if (!isRecord(raw.serial)) {
    throw new ProfileValidationError("serial debe ser un objeto.");
  }
  const serial = {
    baud_rate: requirePositiveFinite(raw.serial.baud_rate, "serial.baud_rate"),
    data_bits: requireOneOf(
      raw.serial.data_bits,
      VALID_DATA_BITS,
      "serial.data_bits",
    ) as 5 | 6 | 7 | 8,
    parity: requireOneOf(raw.serial.parity, VALID_PARITIES, "serial.parity"),
    stop_bits: requireOneOf(
      raw.serial.stop_bits,
      VALID_STOP_BITS,
      "serial.stop_bits",
    ) as 1 | 1.5 | 2,
    flow_control: requireOneOf(
      raw.serial.flow_control,
      VALID_FLOW_CONTROLS,
      "serial.flow_control",
    ),
    terminator_hex: requireHexByte(
      raw.serial.terminator_hex,
      "serial.terminator_hex",
    ),
  };

  if (!isRecord(raw.codec)) {
    throw new ProfileValidationError("codec debe ser un objeto.");
  }
  const codecType = requireOneOf(
    raw.codec.type,
    SUPPORTED_CODEC_TYPES,
    "codec.type",
  );
  const startByte = requireHexByte(raw.codec.start_byte, "codec.start_byte");
  const terminatorByte = requireHexByte(
    raw.codec.terminator_byte,
    "codec.terminator_byte",
  );
  if (startByte === terminatorByte) {
    throw new ProfileValidationError(
      "codec.terminator_byte no puede ser igual a codec.start_byte: colisiona con el inicio de trama.",
    );
  }
  if (terminatorByte !== serial.terminator_hex) {
    throw new ProfileValidationError(
      "codec.terminator_byte debe coincidir con serial.terminator_hex.",
    );
  }
  const valuePattern = requireNonEmptyString(
    raw.codec.value_pattern,
    "codec.value_pattern",
  );
  try {
    new RegExp(valuePattern);
  } catch {
    throw new ProfileValidationError(
      "codec.value_pattern no es una expresión regular válida.",
    );
  }

  if (!Array.isArray(raw.codec.prefixes) || raw.codec.prefixes.length === 0) {
    throw new ProfileValidationError(
      "codec.prefixes debe declarar al menos un prefijo.",
    );
  }
  const prefixes = raw.codec.prefixes.map((prefix, index) => {
    const field = `codec.prefixes[${index}]`;
    if (typeof prefix !== "string" || !HEX_PREFIX_REGEX.test(prefix)) {
      throw new ProfileValidationError(
        `${field} debe ser una cadena hexadecimal de bytes completos.`,
      );
    }
    const normalized = prefix.toLowerCase();
    if (!normalized.startsWith(startByte)) {
      throw new ProfileValidationError(
        `${field} debe comenzar con el byte de inicio "${startByte}".`,
      );
    }
    return normalized;
  });
  const uniquePrefixes = new Set(prefixes);
  if (uniquePrefixes.size !== prefixes.length) {
    throw new ProfileValidationError(
      "codec.prefixes contiene prefijos duplicados.",
    );
  }
  for (const prefix of prefixes) {
    for (const other of prefixes) {
      if (other !== prefix && other.startsWith(prefix)) {
        throw new ProfileValidationError(
          `codec.prefixes tiene prefijos ambiguos: "${prefix}" es prefijo de "${other}".`,
        );
      }
    }
  }

  if (!isRecord(raw.metrology)) {
    throw new ProfileValidationError("metrology debe ser un objeto.");
  }
  const unit = requireNonEmptyString(raw.metrology.unit, "metrology.unit");
  const defaultProfile = validateFrameMetrology(
    raw.metrology.default,
    "metrology.default",
  );
  if (!isRecord(raw.metrology.frame_profiles)) {
    throw new ProfileValidationError(
      "metrology.frame_profiles debe ser un objeto.",
    );
  }
  const frameProfiles: Record<string, ProfileFrameMetrology> = {};
  for (const [prefix, entry] of Object.entries(raw.metrology.frame_profiles)) {
    const normalizedPrefix = prefix.toLowerCase();
    if (!HEX_PREFIX_REGEX.test(normalizedPrefix)) {
      throw new ProfileValidationError(
        `metrology.frame_profiles["${prefix}"]: clave hexadecimal inválida.`,
      );
    }
    if (!uniquePrefixes.has(normalizedPrefix)) {
      throw new ProfileValidationError(
        `metrology.frame_profiles["${prefix}"] no está declarado en codec.prefixes.`,
      );
    }
    frameProfiles[normalizedPrefix] = validateFrameMetrology(
      entry,
      `metrology.frame_profiles["${prefix}"]`,
    );
  }

  if (!isRecord(raw.target)) {
    throw new ProfileValidationError("target debe ser un objeto.");
  }
  const target = {
    category: requireNonEmptyString(raw.target.category, "target.category"),
    adapter: requireOneOf(
      raw.target.adapter,
      SUPPORTED_TARGET_ADAPTERS,
      "target.adapter",
    ),
    ...(raw.target.grid_id !== undefined
      ? { grid_id: requireNonEmptyString(raw.target.grid_id, "target.grid_id") }
      : {}),
  };

  let simulation: DeviceProfile["simulation"];
  if (raw.simulation !== undefined) {
    if (!isRecord(raw.simulation)) {
      throw new ProfileValidationError("simulation debe ser un objeto.");
    }
    simulation =
      raw.simulation.fixture !== undefined
        ? {
            fixture: requireNonEmptyString(
              raw.simulation.fixture,
              "simulation.fixture",
            ),
          }
        : {};
  }

  return {
    schema_version: SUPPORTED_PROFILE_SCHEMA_VERSION,
    profile_id: profileId,
    profile_version: raw.profile_version,
    device_id: deviceId,
    display_name: displayName,
    serial,
    codec: {
      type: codecType,
      start_byte: startByte,
      terminator_byte: terminatorByte,
      max_frame_length: requirePositiveFinite(
        raw.codec.max_frame_length,
        "codec.max_frame_length",
      ),
      max_buffer_size: requirePositiveFinite(
        raw.codec.max_buffer_size,
        "codec.max_buffer_size",
      ),
      stale_partial_frame_ms: requirePositiveFinite(
        raw.codec.stale_partial_frame_ms,
        "codec.stale_partial_frame_ms",
      ),
      value_pattern: valuePattern,
      prefixes,
    },
    metrology: {
      unit,
      default: defaultProfile,
      frame_profiles: frameProfiles,
    },
    target,
    ...(simulation ? { simulation } : {}),
  };
}
