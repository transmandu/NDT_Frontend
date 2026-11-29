# Acta de documentación del factor de escala — comprobador de torque

**ID:** `VAL-FACTOR-2026-11-29-01`
**Fecha del acta:** 2026-11-29
**Fecha de la captura:** 2026-11-28
**Dispositivo:** `torque_comparator`
**Unidad:** `N·m`
**Factor documentado:** `0.1` (`valor_medido = valor_serial × 0.1`)

## 1. Alcance

Este documento establece únicamente el factor de conversión entre el valor entero transmitido por el puerto serial y la indicación mostrada por el comprobador. No constituye una calibración metrológica ni sustituye la verificación del instrumento contra un patrón trazable. Para emitir certificados se requiere, además, el informe de calibración vigente del comparador.

## 2. Evidencia

- Captura: `fixtures/captura_serial_01.bin`, copia exacta de `Documents/captura_serial_01.bin`.
- SHA-256: `1f0b30d5f74062f2b0e3a59a333ad3fd8baa43a836e09c91d3bc1b07ff428258`.
- Adquisición: Tera Term sobre el puerto serial, `9600 8N1`, terminador `CR` (`0x0D`), tres impresiones tomadas directamente del comprobador.

| Trama (hex) | Campo ASCII | Valor serial | Indicación observada | Resultado con factor `0.1` |
| --- | --- | ---: | ---: | ---: |
| `02 91 42 20 32 35 39 30 0d` | `2590` | 2590 | 259.0 N·m | 259.0 N·m |
| `02 91 42 20 32 36 30 39 0d` | `2609` | 2609 | 260.9 N·m | 260.9 N·m |
| `02 91 42 20 32 36 35 32 0d` | `2652` | 2652 | 265.2 N·m | 265.2 N·m |

## 3. Conclusión

El prefijo `02 91 42 20` y el terminador `0d` delimitan un campo ASCII compuesto solo por dígitos, sin separador decimal. En las tres observaciones, `indicación / valor_serial = 0.1` de forma exacta. Se fija por lo tanto el factor de conversión en `0.1`, sin coeficientes de corrección adicionales. El servicio aplica `toPrecision(12)` únicamente para eliminar ruido de punto flotante, no para modificar el valor.

## 4. Uso en la configuración

```env
SCALE_FACTOR=0.1
SCALE_FACTOR_VALIDATION_ID=VAL-FACTOR-2026-11-29-01
SCALE_FACTOR_PROVISIONAL=false
```

El identificador no comienza con `PROVISIONAL-`, por lo que el servicio no exige la confirmación «Aceptar factor provisional». Permanecen activos el resto de los controles: unidad conocida, rango convertido a la unidad de sesión, detección de valores improbables frente al nominal y protección de celdas ocupadas. El factor y su identificador se registran en `raw_payload` para trazabilidad.

## 5. Cambios posteriores

Si se modifica el factor, la unidad o el dispositivo, se emite un identificador nuevo y el factor vuelve a marcarse como provisional hasta que la nueva combinación quede documentada.

## 6. Firma

| Rol | Nombre | Fecha |
| --- | --- | --- |
| Elaborado por | ______________________________ | ____________ |
| Revisado por | ______________________________ | ____________ |

> La firma del responsable de calidad es necesaria para usar este acta como evidencia en una certificación. Sin esa firma, el documento solo respalda la decodificación del protocolo.
