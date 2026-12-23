# Registro de protocolos seriales

Tabla generada por `npm run profile:validate -- --report` desde los archivos
versionados en `profiles/`. **No editar a mano**: cada factor declarado debe
estar respaldado por un acta de validación documentada.

Perfil activo por defecto: `torque_comparator@1`.

## Tramas registradas

| Perfil              | Prefijo (hex) | Factor | Unidad | Validación                             | Acta                                                          | Provisional | Adaptador     |
| ------------------- | ------------- | -----: | ------ | -------------------------------------- | ------------------------------------------------------------- | ----------- | ------------- |
| torque_comparator@1 | `02914220`    |    0.1 | N·m    | `VAL-FACTOR-2026-11-29-01`             | [docs/scale-factor-validation.md](scale-factor-validation.md) | no          | `torque_grid` |
| torque_comparator@1 | `0291c220`    |    0.1 | N·m    | `PROVISIONAL-COM5-0291C220-2026-12-11` | sin acta firmada (provisional)                                | sí          | `torque_grid` |
| torque_comparator@1 | `029250`      |   0.01 | N·m    | `PROVISIONAL-COM5-029250-2026-12-14`   | sin acta firmada (provisional)                                | sí          | `torque_grid` |
| torque_comparator@1 | `0292d0`      |   0.01 | N·m    | `PROVISIONAL-COM3-0292D0-2026-12-08`   | sin acta firmada (provisional)                                | sí          | `torque_grid` |

## Reproducción de fixtures

| Perfil                | Fixture                          | Tramas decodificadas | Tramas inválidas | Prefijos observados |
| --------------------- | -------------------------------- | -------------------: | ---------------: | ------------------- |
| `torque_comparator@1` | `fixtures/captura_serial_01.bin` |                    3 |                0 | `02914220`          |

## Reglas de validación

- Todo factor declara `scale_factor_validation_id` (mínimo 6 caracteres).
- Un ID `PROVISIONAL-*` fuerza `scale_factor_provisional: true`; el frontend exige confirmación del operador.
- Los prefijos no se solapan ni se repiten y todos comienzan con `start_byte`.
- `terminator_byte` no puede igualar `start_byte` y coincide con `serial.terminator_hex`.
- El fixture de simulación debe decodificar sin tramas inválidas y con prefijos registrados.

Para registrar un equipo nuevo seguí [`docs/serial-profiles.md`](serial-profiles.md).
