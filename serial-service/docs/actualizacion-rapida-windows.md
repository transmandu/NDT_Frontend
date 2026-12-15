# Actualización rápida del `serial-service` en Windows

Guía corta para aplicar los cambios ya mergeados en `main` en una PC Windows donde el servicio ya estaba instalado y funcionando.

## Alcance

- Solo se actualiza `NDT_Frontend/serial-service`.
- No hay cambios de backend ni de base de datos.
- No se debe modificar `.env` (contiene `SERIAL_PORT`, `WS_AUTH_TOKEN`, `ALLOWED_ORIGINS`, etc.).

## Qué corrige esta actualización

- Acepta la trama real observada en COM3: `02 92 D0 [ASCII] 0D` (ej. `28540`).
- Mantiene la trama histórica documentada: `02 91 42 20 [ASCII] 0D`.
- Aplica conversión por prefijo/modo:
  - `02 91 42 20` -> factor `0.1` (`VAL-FACTOR-2026-11-29-01`).
  - `02 92 D0` -> factor `0.01` (`PROVISIONAL-COM3-0292D0-2026-12-08`, provisional).
- Resultado esperado para la trama real: raw `28540` -> `285.4 N·m` (no `2854.0`).

## Opción más corta (recomendada)

Usar la carpeta existente en la PC y reemplazar solo los archivos del cambio.

### 1. Obtener los archivos actualizados

Desde el repo en `main` (ZIP o git pull), tomar estos archivos:

- `serial-service/src/parser.ts`
- `serial-service/src/normalizer.ts`
- `serial-service/src/config.ts`
- `serial-service/src/index.ts`
- `serial-service/tests/parser.test.ts`
- `serial-service/tests/normalizer.test.ts`
- `serial-service/README.md` (opcional)

### 2. Copiarlos en la PC Windows

Copiarlos a la carpeta del servicio, por ejemplo:

`C:\NDT\serial-service\`

Reemplazar los archivos existentes con el mismo nombre/ruta.

**No copiar ni borrar:**

- `.env`
- `node_modules/`
- `dist/`
- `logs/`

### 3. Recompilar y probar

Abrir PowerShell en la carpeta del servicio:

```powershell
cd C:\NDT\serial-service
npm run build
npm test
```

Resultado esperado:

- `npm run build`: termina sin errores.
- `npm test`: todos los tests pasan.

### 4. Reiniciar la tarea programada

```powershell
Stop-ScheduledTask -TaskName NdtSerialService
Start-ScheduledTask -TaskName NdtSerialService
Get-ScheduledTaskInfo -TaskName NdtSerialService
```

Resultado esperado:

- `LastTaskResult` en `0` o `267009` (`267009` = tarea en ejecución).

### 5. Verificar el log

```powershell
Get-Content .\logs\serial-service-$(Get-Date -Format yyyy-MM-dd).log -Tail 60
```

Comprobar:

- El puerto abre correctamente (`COM3`, según `.env`).
- Ya no aparece `invalid_frame_prefix` para `0292d032383534300d`.
- Al imprimir desde el comparador, aparece una medición normalizada con:
  - `rawValue: "28540"`
  - `measuredValue: 285.4`
  - unidad `N·m`

## 6. Verificar en la aplicación web

1. Abrir `https://ndt.sigeac.org`.
2. Ir a **Calibración > sesión de torque > Paso 2**.
3. Confirmar que el panel serial esté conectado/autorizado al puente local.
4. Seleccionar el punto activo (P1/P2/...).
5. Presionar **Imprimir** en el comparador.
6. Confirmar que la lectura entra en la celda del punto activo.

### Nota importante (factor provisional)

El perfil `02 92 D0` está marcado como **provisional** (`PROVISIONAL-COM3-0292D0-2026-12-08`) hasta contar con acta/evidencia formal de ese modo. Por eso, el frontend puede solicitar la confirmación explícita “Aceptar factor provisional” antes de registrar la lectura. Esto es esperado.

## Si algo falla

- **No compila / faltan dependencias:** ejecutar `npm ci` y repetir `npm run build`.
- **La tarea no inicia:** revisar `LastTaskResult`, el `.env` y el log del día.
- **Sigue rechazando tramas:** confirmar que se copiaron los archivos actualizados y que se ejecutó `npm run build` antes de reiniciar la tarea.
- **La lectura llega al servicio pero el frontend la rechaza:** revisar el motivo en el panel/trazabilidad (punto no seleccionado, celda ocupada, unidad/rango, valor improbable para el nominal). Eso ya no corresponde al parser.
- **El valor no coincide con el torquímetro:** no certificar; capturar evidencia (foto del display + raw/log) y revisar el perfil de conversión del prefijo.
