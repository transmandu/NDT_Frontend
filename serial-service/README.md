# NDT Serial Service — Integración USB-Serial del Comprobador de Torque

Servicio local en Node.js + TypeScript para capturar tramas del comprobador de torque vía puerto serial USB (`9600 8N1`) y enviarlas en tiempo real al frontend de **Orinoco Quality & Control (LIMS NDT)** mediante un servidor WebSocket autenticado en `127.0.0.1`.

> **Advertencia metrológica sobre `SCALE_FACTOR=0.1`:**
> El factor `0.1` (`valor_real = valor_recibido × 0.1`) está respaldado por 3 mediciones observadas en laboratorio (`2590 → 259.0 N·m`, `2609 → 260.9 N·m`, `2652 → 265.2 N·m`). No debe asumirse como universal para todos los rangos o unidades del comprobador sin validación adicional. Por seguridad metrológica, solo es configurable en el archivo `.env` de este servicio y no desde la interfaz web.
>
> El servicio **no inicia** sin `SCALE_FACTOR` (explícito) ni `SCALE_FACTOR_VALIDATION_ID`, que debe identificar la validación documentada del coeficiente. Si el factor sigue siendo provisional (`SCALE_FACTOR_PROVISIONAL=true` o un id que empiece con `PROVISIONAL-`), el frontend exige la confirmación explícita «Aceptar factor provisional» antes de registrar cada sesión.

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
   - Reconectar el cable USB y confirmar que el estado indica *"Este dispositivo funciona correctamente"*.

---

## 4. Identificación del puerto COM

1. En **Administrador de dispositivos** → **Puertos (COM y LPT)**, anotar el número asignado (ejemplo: `COM3`, `COM4`, `COM5`).
2. Este número puede cambiar si se conecta en otro puerto USB físico.
3. Configurar `SERIAL_PORT=COMx` en el archivo `.env` (no está fijado a `COM3` en el código).

---

## 5. Configuración del entorno (`.env`)

Copiar `.env.example` a `.env` y ajustar:

```env
SERIAL_PORT=COM3
SERIAL_BAUD_RATE=9600
SERIAL_DATA_BITS=8
SERIAL_PARITY=none
SERIAL_STOP_BITS=1
SERIAL_FLOW_CONTROL=none
SERIAL_TERMINATOR_HEX=0D

SCALE_FACTOR=0.1
SCALE_FACTOR_VALIDATION_ID=PROVISIONAL-3-SAMPLES-2026-11-28
SCALE_FACTOR_PROVISIONAL=true
MEASUREMENT_UNIT=N·m
DEVICE_ID=torque_comparator

WS_PORT=8765
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
WS_AUTH_TOKEN=reemplazar-por-token-seguro-de-al-menos-16-caracteres

SIMULATION_MODE=false
```

> `MEASUREMENT_UNIT` debe ser una de `N·m`, `kN·m`, `kgf·cm`, `lbf·ft`, `lbf·in` (se aceptan variantes como `N.m`). La captura de simulación vive en `serial-service/fixtures/captura_serial_01.bin`; si se define `SIMULATION_CAPTURE_PATH`, puede ser absoluta o relativa al directorio desde el que se ejecuta el servicio, y se valida al arrancar.

### Configuración del Frontend (`NDT_Frontend/.env.local`)

Para que el navegador autorice automáticamente la conexión con el servicio local, añadir en `NDT_Frontend/.env.local` (o ingresar el token en el panel de calibración):

```env
NEXT_PUBLIC_SERIAL_WS_URL=ws://127.0.0.1:8765
NEXT_PUBLIC_SERIAL_WS_TOKEN=reemplazar-por-token-seguro-de-al-menos-16-caracteres
```

> El token debe coincidir exactamente con `WS_AUTH_TOKEN`.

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
6. Si el factor es provisional, marcar **«Aceptar factor provisional»** en el panel. Para sobrescribir una celda ya cargada, marcar **«Reemplazar lectura en celda ocupada»**.
7. Realizar la medición física y pulsar **«Imprimir»** en el comprobador.
8. La lectura aparecerá en la tabla de repeticiones del punto activo y se guardará automáticamente mediante el flujo existente (`raw_payload`). Las lecturas rechazadas (unidad desconocida, fuera de rango, valor improbable frente al nominal o celda ocupada) quedan registradas como `status: rejected` con su motivo en `serial_traceability`.

---

## 8. Protocolo serial soportado

Trama observada en laboratorio (`Documents/captura_serial_01.bin`):

```
02 91 42 20 [VALOR ASCII] 0D
```

- `02`: inicio de trama (STX).
- `91`: byte de control propietario (pendiente de documentación oficial del fabricante).
- `42`: carácter ASCII `'B'`.
- `20`: espacio ASCII `' '`.
- `[VALOR ASCII]`: dígitos ASCII (`0-9`) sin punto decimal.
- `0D`: retorno de carro (CR).

Cualquier trama con prefijo distinto, bytes residuales previos, caracteres no numéricos o longitud incompleta es rechazada y registrada en `logs/serial-service-YYYY-MM-DD.log`.

---

## 9. Pruebas y simulación

Ejecutar todas las pruebas unitarias e integración:

```bash
npm test
```

Incluye:
- Pruebas del parser con los bytes reales de `captura_serial_01.bin`, fragmentación, múltiples tramas consecutivas, prefijos inválidos, valores no numéricos, bytes residuales y lecturas repetidas legítimas.
- Pruebas del normalizador metrológico y de la configuración (unidades, validación del factor, terminador, ruta de captura).
- Pruebas de integración WebSocket verificando rechazo por `Origin` no autorizado (`403`), rechazo por token inválido (`401`) y transmisión completa desde el simulador.
- Pruebas de la política de aceptación del frontend (`src/lib/serialReadingPolicy.test.ts`), ejecutables con `npm test` desde `NDT_Frontend`.

---

## 10. Diagnóstico de errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| `Access denied` al abrir `COM3` | Tera Term, TorqueTest u otro proceso tiene el puerto abierto | Cerrar el otro programa y reiniciar el servicio |
| `File not found` / puerto no existe | Cable desconectado o Windows reasignó el número COM | Revisar Administrador de dispositivos y actualizar `SERIAL_PORT` en `.env` |
| `MEASUREMENT_UNIT no soportado` o `SCALE_FACTOR_VALIDATION_ID es obligatorio` | Configuración incompleta o unidad fuera del catálogo | Ajustar `.env` según la sección 5; el servicio no emite lecturas hasta que sea válida |
| Lectura descartada por factor provisional / celda ocupada | Confirmaciones del operador desactivadas | Marcar las casillas correspondientes en el panel del paso 2 |
| WebSocket rechazado (`403`) | El frontend corre en una URL no listada en `ALLOWED_ORIGINS` | Añadir el origen exacto (ej. `http://localhost:3000`) en `.env` |
| WebSocket rechazado (`401`) | `WS_AUTH_TOKEN` no coincide con el token usado en el navegador | Verificar `WS_AUTH_TOKEN` y `NEXT_PUBLIC_SERIAL_WS_TOKEN` |
| Lectura no entra en la tabla | No se seleccionó el punto activo en el panel | Seleccionar `P1..P5` antes de pulsar «Imprimir» |
| La tarea `NdtSerialService` no arranca | Falta `dist/index.js`, `.env`, o no hay sesión iniciada | Ver `Get-ScheduledTaskInfo -TaskName NdtSerialService` y `logs/`; reconstruir con `npm run build` y volver a registrar con `-Force` |

---

## 11. Despliegue en Windows e inicio automático (requerido en producción)

El puente es un proceso Node local: si no está corriendo, el panel queda en «Servicio desconectado». En la PC de laboratorio se registra como **tarea de Windows** con `scripts/register-serial-task.ps1`.

1. Instalar Node 20+ y copiar esta carpeta con `node_modules`, `dist`, `.env` y `fixtures/`.
2. Preparar el servicio: `npm ci`, `npm run build`, y copiar `.env.example` a `.env` completando `WS_AUTH_TOKEN`, `SCALE_FACTOR` y `SCALE_FACTOR_VALIDATION_ID`.
3. Desde PowerShell, en la raíz de `serial-service`:

```powershell
.\scripts\register-serial-task.ps1
```

Si `node.exe` no está en el `PATH`: `.\scripts\register-serial-task.ps1 -NodePath 'C:\Program Files\nodejs\node.exe'`. Si el puerto COM exige elevación, agregar `-RunLevel Highest`.

El script crea la tarea `NdtSerialService` con disparador **al iniciar sesión del usuario actual**, directorio de trabajo en la raíz de `serial-service` (imprescindible para cargar `.env` y `fixtures/`), sin límite de ejecución, 3 reintentos y `IgnoreNew` para no abrir dos instancias. **No guarda contraseñas**: requiere auto-login en la PC o que alguien inicie sesión. Si necesitara arrancar antes del login, se requiere un servicio de Windows (NSSM), no esta tarea.

Verificación y mantenimiento:

```powershell
Start-ScheduledTask -TaskName NdtSerialService
Get-ScheduledTaskInfo -TaskName NdtSerialService   # LastTaskResult debe ser 0
```

Después abrí el frontend y confirmá que el panel serial muestre el puerto y el factor configurado; los errores de arranque quedan en `logs/`. Para actualizar la tarea volvé a ejecutar el script con `-Force`; para eliminarla, `.\scripts\register-serial-task.ps1 -Unregister`.
