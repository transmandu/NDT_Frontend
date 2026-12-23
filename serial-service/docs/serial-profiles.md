# Registro de un equipo serial — Runbook

Este documento describe el procedimiento ordenado para incorporar un equipo al
puente serial de Orinoco Quality & Control. El servicio es un **motor fijo**;
cada equipo se declara como un **perfil versionado** en `profiles/<id>.v<N>.json`
sin modificar el motor ni el frontend.

## Principios

1. **Catálogo y evidencia son cosas distintas.** El catálogo (`profiles/`,
   versionado y validado) define qué significa cada trama y qué factor aplica.
   La evidencia de cada lectura se guarda por sesión en
   `raw_payload.serial_traceability` y en `logs/serial-service-YYYY-MM-DD.log`.
   Cambiar un factor jamás reescribe lecturas históricas.
2. **Ningún factor sin acta.** Todo perfil de trama declara
   `scale_factor_validation_id`. Si el identificador comienza con
   `PROVISIONAL-`, el perfil debe marcar `scale_factor_provisional: true` y el
   frontend exigirá la confirmación explícita del operador.
3. **El perfil se activa en la PC de laboratorio** mediante
   `DEVICE_PROFILE=<profile_id>@<version>` en `.env`. No hay dependencia de la
   API del backend ni migraciones de base de datos.

## Paso 1 — Capturar tramas reales

- Conectar el equipo con el cable USB-serial y abrir el puerto con un terminal
  (Tera Term, PuTTY) usando los parámetros del fabricante. No dejar el puerto
  abierto al iniciar el servicio.
- Registrar en un acta: puerto COM, baud rate, paridad, bits de datos/stop,
  terminador, modo/rango del equipo, unidad física y valor indicado en pantalla
  para cada trama.
- Guardar la captura binaria exacta en `fixtures/<equipo>.bin` (sin editar bytes).
  Si el protocolo aún no tiene codec, documentar la estructura de la trama:
  byte de inicio, bytes de control/modo, formato del valor y terminador.

## Paso 2 — Declarar el perfil

Crear `profiles/<profile_id>.v<N>.json` a partir de `profiles/torque-comparator.v1.json`:

```json
{
  "schema_version": 1,
  "profile_id": "nuevo_equipo",
  "profile_version": 1,
  "device_id": "nuevo_equipo",
  "display_name": "Nombre mostrado en el panel",
  "serial": {
    "baud_rate": 9600,
    "data_bits": 8,
    "parity": "none",
    "stop_bits": 1,
    "flow_control": "none",
    "terminator_hex": "0D"
  },
  "codec": {
    "type": "delimited_ascii",
    "start_byte": "02",
    "terminator_byte": "0D",
    "max_frame_length": 64,
    "max_buffer_size": 4096,
    "stale_partial_frame_ms": 60000,
    "value_pattern": "^ *[0-9]+$",
    "prefixes": ["02aa"]
  },
  "metrology": {
    "unit": "N·m",
    "default": {
      "scale_factor": 0.1,
      "scale_factor_validation_id": "PROVISIONAL-COM3-02AA-2026-12-22",
      "scale_factor_provisional": true
    },
    "frame_profiles": {
      "02aa": {
        "scale_factor": 0.1,
        "scale_factor_validation_id": "PROVISIONAL-COM3-02AA-2026-12-22",
        "scale_factor_provisional": true
      }
    }
  },
  "target": {
    "category": "torque",
    "adapter": "torque_grid",
    "grid_id": "grid_torque_matrix"
  },
  "simulation": {
    "fixture": "fixtures/nuevo_equipo.bin"
  }
}
```

Reglas verificadas al cargar el catálogo (antes de abrir el puerto):

- `schema_version: 1`, `profile_version` entero positivo, `profile_id` único por versión.
- `codec.type` conocido; hoy `delimited_ascii`. El motor separa
  `FrameStream` (framing) de `FrameCodec` (semántica): si el equipo usa otro
  protocolo (longitud fija, CRC, Modbus), se implementa un nuevo `FrameCodec`
  y se registra en `createFrameCodec`, sin tocar los perfiles existentes.
- `start_byte` y `terminator_byte` son bytes hexadecimales distintos y el
  terminador coincide con `serial.terminator_hex`.
- `codec.prefixes` no contiene duplicados ni un prefijo que sea a su vez
  prefijo de otro; todos comienzan con `start_byte`.
- Cada clave de `metrology.frame_profiles` está declarada en `codec.prefixes`,
  con factor positivo finito y `scale_factor_validation_id` de al menos 6
  caracteres. Un ID `PROVISIONAL-*` fuerza `scale_factor_provisional: true`.
- `target.adapter` debe ser un adaptador implementado en el frontend
  (`src/lib/serialReadingPolicy.ts`). Si es desconocido, las lecturas se
  rechazan explícitamente en vez de aplicar reglas de torque.
- El `simulation.fixture` declarado debe existir y decodificar sin errores.

## Paso 3 — Validar con acta y tramas reales

```bash
npm run profile:validate -- --report
npm test
```

`profile:validate` carga y valida **todos** los perfiles, reproduce cada fixture
contra su codec y actualiza `docs/protocol-registry.md` con la tabla de
prefijos, factores, IDs de validación y estado provisional. Sale con código
distinto de cero si hay algún error.

Para un factor nuevo sin acta firmada: documentar la captura y el cálculo en
un acta (modelo: `docs/scale-factor-validation.md`), asignar un ID
`PROVISIONAL-*`, y mantener el flag en `true`. El factor provisional **no**
impide ensayar, pero el operador debe marcar «Aceptar factor provisional» en
el panel para registrar lecturas.

Si se usa un protocolo nuevo, agregar tests en `tests/codec.test.ts` con
fragmentación byte a byte, tramas consecutivas, prefijo inválido, payload no
numérico, bytes residuales, trama huérfana y desbordamiento de buffer.

## Paso 4 — Probar en el banco

1. `npm run build` y `npm run sim` (o servicio real con `DEVICE_PROFILE` ya
   activo) y verificar que el panel muestre el `display_name`,
   `<profile_id>@<profile_version>`, la cantidad de tramas registradas y el
   aviso PROVISIONAL cuando corresponda.
2. Confirmar que los valores convertidos coinciden con la indicación física del
   equipo. Las tramas inválidas generan `serial.error` (con el código
   `INVALID_FRAME` y el hex descartado) y un aviso en el panel; las lecturas
   rechazadas por la política del adaptador quedan como `status: rejected` con
   su motivo en `serial_traceability`.
3. Verificar que `measurement.received` y `serial_traceability` incluyan
   `device_id`, `profile_id`, `profile_version` y `frame_hex`.

## Paso 5 — Desplegar en la PC de laboratorio

```powershell
.\scripts\deploy-windows.ps1 -Reconfigure -DeviceProfile nuevo_equipo@1 -SerialPort COM4
```

El script escribe `DEVICE_PROFILE` en `.env`, ejecuta `profile:validate`,
`npm run build` y `npm test`, y registra la tarea `NdtSerialService`.
Los parámetros `-ScaleFactor`, `-ScaleFactorValidationId`, `-Provisional` y
`-MeasurementUnit` son **overrides opcionales del factor por defecto**; los
factores por prefijo siempre provienen del perfil activo.

Verificación:

```powershell
Get-ScheduledTaskInfo -TaskName NdtSerialService
Get-Content .\logs\serial-service-$(Get-Date -Format yyyy-MM-dd).log -Tail 20
```

El log de arranque incluye `profile`, `profileHash` y los avisos por tramas
provisionales.

## Paso 6 — Promover el factor a definitivo

Al emitir el acta firmada para el factor:

1. Crear `profiles/<profile_id>.v2.json` con `profile_version: 2`, el IDs
   definitivo (sin prefijo `PROVISIONAL-`) y `scale_factor_provisional: false`.
   **No editar el archivo `.v1.json`**: el hash y la versión son evidencia.
2. Ejecutar `npm run profile:validate -- --report` y `npm test`.
3. Desplegar con `-DeviceProfile <profile_id>@2`.
4. Actualizar la referencia al acta en `docs/protocol-registry.md` (generada)
   y en la documentación metrológica correspondiente.

## Cambio de protocolo

Si el equipo no habla `delimited_ascii`:

- Implementar la clase en `src/engine/codecs/` siguiendo `FrameCodec`
  (`codecId`, parámetros de framing, `decodeFrame`).
- Registrarla en `createFrameCodec` (`src/engine/codec.ts`) y ampliar
  `SUPPORTED_CODEC_TYPES` en `src/engine/validateProfile.ts`.
- Extender `codec` en el perfil con los campos necesarios y validarlos en
  `validateProfile`.
- Si el mensurando no es torque, registrar un `SerialReadingAdapter` en
  `src/lib/serialReadingPolicy.ts` y ampliar `SUPPORTED_TARGET_ADAPTERS`.
  El frontend sigue sin contener cálculos metrológicos propios: las grillas de
  nuevos procedimientos provienen de los JSON schemas del backend.
