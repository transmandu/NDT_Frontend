# NDT Serial Service — Integración USB-Serial del Comprobador de Torque

Servicio local en Node.js + TypeScript para capturar tramas del comprobador de torque vía puerto serial USB (`9600 8N1`) y enviarlas en tiempo real al frontend de **Orinoco Quality & Control (LIMS NDT)** mediante un servidor WebSocket autenticado en `127.0.0.1`.

> **Motor + perfiles versionados:** el servicio es un motor fijo (`FrameStream` + `FrameCodec` + normalizador genérico) y cada equipo se declara en `profiles/<id>.v<N>.json`, activado con `DEVICE_PROFILE=<id>@<version>` en `.env`. El catálogo de prefijos, factores y actas se consulta en [`docs/protocol-registry.md`](docs/protocol-registry.md) (generado por `npm run profile:validate -- --report`); el procedimiento para registrar un equipo nuevo está en [`docs/serial-profiles.md`](docs/serial-profiles.md).
>
> **Documentación metrológica sobre la conversión serial:**
> La conversión depende del **prefijo/modo** de la trama. El prefijo histórico `02 91 42 20` está documentado en [`docs/scale-factor-validation.md`](docs/scale-factor-validation.md) con factor `0.1` (`2590 → 259.0 N·m`, `2609 → 260.9 N·m`, `2652 → 265.2 N·m`, ID `VAL-FACTOR-2026-11-29-01`). Los demás prefijos registrados, sus factores y sus actas (algunas provisionales) figuran en el registro generado.
>
> Esas actas cubren **la conversión de formato**, no la calibración del instrumento: para certificar se requiere además el informe de calibración vigente del comparador. El factor solo se declara en el perfil del servicio, nunca desde la interfaz web. Si el factor sigue siendo provisional, el frontend exige la confirmación explícita «Aceptar factor provisional» antes de registrar cada sesión.

---

## 1. Requisitos e instalación de Node.js

- **Node.js 20 LTS o superior** (incluye `npm`).
- En Windows: descargar el instalador `.msi` oficial desde [nodejs.org](https://nodejs.org/) e instalar con opciones por defecto.
- Verificar en PowerShell o CMD:
  ```powershell
  node -v
  npm -v
  ```

---

## 2. Instalación de dependencias y compilación

Desde la carpeta `NDT_Frontend/serial-service`:

```bash
npm install
npm run build
```

Esto compila el código TypeScript (`src/`) hacia `dist/`.

---

## 3. Instalación del controlador Prolific (PL2303GS) en Windows

1. Conectar el cable USB del comprobador al equipo Windows.
2. Abrir **Administrador de dispositivos** (`devmgmt.msc`) → sección **Puertos (COM y LPT)**.
3. Si aparece `Prolific PL2303GS USB Serial COM Port (COMx)` sin advertencia amarilla, el controlador ya está operativo.
4. Si aparece con advertencia o "Controlador no disponible":
   - Descargar el controlador oficial de Prolific para **PL2303GS** (Windows 10/11).
   - Instalar el controlador y reiniciar si Windows lo solicita.
   - Reconectar el cable USB y confirmar que el estado indica _"Este dispositivo funciona correctamente"_.

---

## 4. Identificación del puerto COM

1. En **Administrador de dispositivos** → **Puertos (COM y LPT)**, anotar el número asignado (ejemplo: `COM3`, `COM4`, `COM5`).
2. Este número puede cambiar si se conecta en otro puerto USB físico.
3. Configurar `SERIAL_PORT=COMx` en el archivo `.env` (no está fijado a `COM3` en el código).

---

## 5. Configuración del entorno (`.env`)

En Windows, el script de despliegue (sección 11) genera el `.env` automáticamente. Para configurarlo a mano, copiar `.env.example` a `.env` y ajustar:

```env
DEVICE_PROFILE=torque_comparator@1
SERIAL_PORT=COM3
SERIAL_BAUD_RATE=9600
SERIAL_DATA_BITS=8
SERIAL_PARITY=none
SERIAL_STOP_BITS=1
SERIAL_FLOW_CONTROL=none
SERIAL_TERMINATOR_HEX=0D

# Overrides opcionales del factor por defecto (descomentar solo si hace falta):
# SCALE_FACTOR=0.1
# SCALE_FACTOR_VALIDATION_ID=VAL-FACTOR-2026-11-29-01
# SCALE_FACTOR_PROVISIONAL=false
# MEASUREMENT_UNIT=N·m
# DEVICE_ID=torque_comparator

WS_PORT=8765
ALLOWED_ORIGINS=https://tu-dominio.com,http://localhost:3000
WS_AUTH_TOKEN=reemplazar-por-token-seguro-de-al-menos-16-caracteres

SIMULATION_MODE=false
```

`DEVICE_PROFILE` apunta a un archivo `profiles/<profile_id>.v<version>.json` que declara parámetros seriales, codec, prefijos, factores por trama, actas y adaptador destino. Las variables `SCALE_FACTOR*`, `MEASUREMENT_UNIT` y `DEVICE_ID` son **overrides opcionales del factor por defecto** para conservar compatibilidad con despliegues anteriores; los factores por prefijo siempre provienen del perfil. Para incorporar un equipo o promover un factor a definitivo, seguir [`docs/serial-profiles.md`](docs/serial-profiles.md) y crear una nueva versión del perfil en lugar de editar la publicada.

El ID `VAL-FACTOR-2026-11-29-01` corresponde al acta [`docs/scale-factor-validation.md`](docs/scale-factor-validation.md). No debe reutilizarse para una combinación distinta de factor, unidad o dispositivo: en ese caso se emite un ID nuevo y el factor vuelve a ser provisional hasta documentarse.

> `MEASUREMENT_UNIT` debe ser una de `N·m`, `kN·m`, `kgf·cm`, `lbf·ft`, `lbf·in` (se aceptan variantes como `N.m`). La captura de simulación se declara en `simulation.fixture` del perfil; si se define `SIMULATION_CAPTURE_PATH`, puede ser absoluta o relativa al directorio desde el que se ejecuta el servicio, y se valida al arrancar.

### Autorización del navegador (sin tocar el build)

El frontend **no usa** `NEXT_PUBLIC_SERIAL_WS_URL` ni `NEXT_PUBLIC_SERIAL_WS_TOKEN`. La URL del puente es fija (`ws://127.0.0.1:8765`) y el token se ingresa una vez en el panel **Puente Serial → Autorizar** de una calibración de torque; queda guardado en `localStorage` de ese navegador. Rotar el token no requiere rebuild de Vercel: se cambia `WS_AUTH_TOKEN` en el `.env` local y se pega el nuevo valor en el panel.

`ALLOWED_ORIGINS` debe contener el **origen exacto** del frontend desplegado (scheme + host + puerto), por ejemplo `https://tu-dominio.com`. El handshake del navegador envía ese `Origin`; si no coincide, el servicio responde `403`. No hay comodines: agregá también el dominio de Vercel que uses en producción. `ws://127.0.0.1` se considera origen potencialmente confiable, así que no hay bloqueo mixed-content desde una página HTTPS.

---

## 6. Inicio manual del servicio (Fase actual)

En producción (compilado):

```bash
npm start
```

En desarrollo (con recarga automática):

```bash
npm run dev
```

En modo simulación (sin hardware conectado, usando `Documents/captura_serial_01.bin`):

```bash
npm run sim
```

---

## 7. Conexión con el Frontend (Orinoco Quality & Control)

1. Iniciar el backend y frontend de Orinoco (`docker compose up -d`).
2. Iniciar `NDT_SerialService` en el ordenador Windows donde está conectado el comprobador.
3. En Orinoco, ir a **Calibración → Nueva Calibración**, seleccionar un torquímetro y su patrón, e iniciar la sesión borrador.
4. En el **Paso 2**, aparecerá el panel **Puente Serial — Comprobador de Torque** mostrando el estado real (`Comprobador conectado · Esperando lecturas`).
5. Seleccionar explícitamente el **punto de calibración activo** (ej. `P1`, `P2`, etc.).
6. Con la configuración documentada del acta no hace falta marcar **«Aceptar factor provisional»**. Si el factor está marcado como provisional, el panel lo exige. Para sobrescribir una celda ya cargada, marcar **«Reemplazar lectura en celda ocupada»**.
7. Realizar la medición física y pulsar **«Imprimir»** en el comprobador.
8. La lectura aparecerá en la tabla de repeticiones del punto activo y se guardará automáticamente mediante el flujo existente (`raw_payload`). Las lecturas rechazadas (unidad desconocida, fuera de rango, valor improbable frente al nominal o celda ocupada) quedan registradas como `status: rejected` con su motivo en `serial_traceability`.

---

## 8. Motor de tramas y protocolos soportados

`FrameStream` gestiona el acumulado de bytes (fragmentación, tramas consecutivas, bytes residuales, tramas huérfanas, stale frames y desbordamiento de buffer) y delega la semántica en un `FrameCodec` elegido por `codec.type` del perfil activo. Hoy se incluye `delimited_ascii`:

```
[STX] [PREFIJO DE MODO] [VALOR ASCII] [TERMINADOR]
```

- `02`: inicio de trama (STX).
- Prefijo de bytes de control/modo: declarado en `codec.prefixes` del perfil; **identifica el perfil de conversión** pero no forma parte del valor metrológico.
- `[VALOR ASCII]`: patrón declarado en `codec.value_pattern` (por defecto dígitos `0-9` sin separador decimal).
- `0D`: retorno de carro (CR), coherente con `serial.terminator_hex`.

El catálogo completo de prefijos, factores, IDs de validación y estado provisional está en [`docs/protocol-registry.md`](docs/protocol-registry.md), generado desde `profiles/`. El motor acepta solo prefijos registrados y rechaza prefijos desconocidos, bytes residuales, caracteres fuera del patrón o longitud inválida. La evidencia se registra en `logs/serial-service-YYYY-MM-DD.log` y en `frame_hex`, junto con `device_id`, `profile_id` y `profile_version`.

---

## 9. Pruebas y simulación

Validar el catálogo de perfiles (y regenerar el registro de protocolos) y ejecutar todas las pruebas unitarias e integración:

```bash
npm run profile:validate -- --report
npm test
```

Incluye:

- Validación de perfiles (`validateProfile`), carga del catálogo con hash SHA-256 y reproducción de fixtures por codec.
- Pruebas del codec y del stream con los bytes reales de `captura_serial_01.bin`, fragmentación, múltiples tramas consecutivas, prefijos inválidos, valores no numéricos, bytes residuales y lecturas repetidas legítimas.
- Pruebas del normalizador metrológico y de la configuración (unidades, validación del factor, terminador, ruta de captura).
- Pruebas de integración WebSocket verificando rechazo por `Origin` no autorizado (`403`), rechazo por token inválido (`401`) y transmisión completa desde el simulador.
- Pruebas de la política de aceptación del frontend (`src/lib/serialReadingPolicy.test.ts`), ejecutables con `npm test` desde `NDT_Frontend`.

---

## 10. Diagnóstico de errores comunes

| Síntoma                                                                       | Causa probable                                                    | Solución                                                                                                                            |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Access denied` al abrir `COM3`                                               | Tera Term, TorqueTest u otro proceso tiene el puerto abierto      | Cerrar el otro programa y reiniciar el servicio                                                                                     |
| `File not found` / puerto no existe                                           | Cable desconectado o Windows reasignó el número COM               | Revisar Administrador de dispositivos y actualizar `SERIAL_PORT` en `.env`                                                          |
| `MEASUREMENT_UNIT no soportado` o `SCALE_FACTOR_VALIDATION_ID es obligatorio` | Configuración incompleta o unidad fuera del catálogo              | Ajustar `.env` según la sección 5; el servicio no emite lecturas hasta que sea válida                                               |
| Lectura descartada por factor provisional / celda ocupada                     | Confirmaciones del operador desactivadas                          | Marcar las casillas correspondientes en el panel del paso 2                                                                         |
| WebSocket rechazado (`403`)                                                   | El frontend corre en un origen no listado en `ALLOWED_ORIGINS`    | Añadir el origen exacto (ej. `https://tu-dominio.com`) en `.env` y re-registrar/reiniciar el servicio                               |
| WebSocket rechazado (`401`)                                                   | El token guardado en el navegador no coincide con `WS_AUTH_TOKEN` | En el panel usar «Cambiar token local» y pegar el valor actual; con `-ShowToken` el script lo muestra                               |
| Lectura no entra en la tabla                                                  | No se seleccionó el punto activo en el panel                      | Seleccionar `P1..P5` antes de pulsar «Imprimir»                                                                                     |
| La tarea `NdtSerialService` no arranca                                        | Falta `dist/index.js`, `.env`, o no hay sesión iniciada           | Ver `Get-ScheduledTaskInfo -TaskName NdtSerialService` y `logs/`; reconstruir con `npm run build` y volver a registrar con `-Force` |

---

## 11. Despliegue en Windows (un comando)

En la PC de laboratorio, con Node 20+ instalado y esta carpeta copiada, abrir PowerShell en la raíz de `serial-service` y ejecutar:

```powershell
.\scripts\deploy-windows.ps1
```

El script hace todo el camino crítico: crea `.env` desde `.env.example` (generando un `WS_AUTH_TOKEN` aleatorio si no existe y mostrándolo por pantalla), valida el perfil, el token y los overrides, ejecuta `npm ci`, `npm run profile:validate`, `npm run build` y `npm test`, y registra la tarea `NdtSerialService`. Es **idempotente**: si `.env` ya existe, lo conserva sin preguntar salvo que se pase `-Reconfigure`, `-DeviceProfile` o un override. Si la política de ejecución de PowerShell bloquea el script, invocarlo con `powershell -ExecutionPolicy Bypass -File .\scripts\deploy-windows.ps1`.

Verificación:

```powershell
Get-ScheduledTaskInfo -TaskName NdtSerialService   # LastTaskResult: 0 o 267009 (en ejecución)
Get-Content .\logs\serial-service-$(Get-Date -Format yyyy-MM-dd).log -Tail 20
```

Después abrir el frontend en la PC, pegar el `WS_AUTH_TOKEN` en el panel **Puente Serial → Autorizar** (se guarda en ese navegador) y confirmar que muestre el puerto y el factor configurado. Verificar además que `ALLOWED_ORIGINS` incluya el origen exacto de Vercel (`https://tu-dominio.com`); si falta, la conexión se rechaza con `403`.

### Cambiar la configuración

```powershell
.\scripts\deploy-windows.ps1 -Reconfigure -DeviceProfile torque_comparator@1 -SerialPort COM4
```

Para activar otra versión del catálogo, pasar `-DeviceProfile <profile_id>@<version>`. Los parámetros `-ScaleFactor`, `-ScaleFactorValidationId`, `-Provisional` y `-MeasurementUnit` son overrides opcionales **solo del factor por defecto**; los factores por prefijo y las actas provienen del perfil versionado. Los valores no pasados por parámetro se preguntan (o se toman del `.env` actual con `-NonInteractive`); el token solo se cambia con `-WsAuthToken` y `-ShowToken` lo muestra para pegarlo en el panel. **Ningún cambio del servicio requiere rebuild del frontend**: ni el token, ni el puerto COM, ni el perfil activo, ni el factor, ni el origen permitido (este último se ajusta en el `.env` local y se reinicia el servicio).

Otras opciones: `-NodePath 'C:\Program Files\nodejs\node.exe'`, `-RunLevel Highest`, `-SkipInstall`, `-SkipTests`, `-SkipTask`. Para desinstalar la tarea: `.\scripts\register-serial-task.ps1 -Unregister`.

### Restricciones que no se simplifican

- La tarea dispara **al iniciar sesión del usuario actual**, sin guardar contraseñas: hace falta auto-login. Para arrancar antes del login se necesita NSSM.
- El WS escucha en `ws://127.0.0.1:8765`. Ese host loopback se considera potencialmente confiable, así que funciona desde una página HTTPS de Vercel sin proxy `wss`; lo que sí es obligatorio es listar el origen exacto en `ALLOWED_ORIGINS`.
- El gate metrológico sigue siendo obligatorio: `SCALE_FACTOR_VALIDATION_ID` real y `SCALE_FACTOR_PROVISIONAL=false` antes de certificar. La configuración de fábrica apunta al acta `VAL-FACTOR-2026-11-29-01`; cualquier cambio de factor, unidad o dispositivo requiere un ID nuevo y el flag en `true` hasta documentarlo. El script avisa si queda provisional, pero no lo fuerza.
