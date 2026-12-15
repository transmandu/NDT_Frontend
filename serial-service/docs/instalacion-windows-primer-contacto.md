# Instalación en Windows — primer contacto con el torquímetro

Guía operativa para preparar una PC Windows de laboratorio y realizar el primer contacto del comprobador de torque con el puente serial de Orinoco Quality & Control (LIMS NDT).

## Objetivo

Dejar la PC lista para:

- reconocer el adaptador USB-serial del comprobador;
- identificar el puerto COM asignado;
- ejecutar el servicio serial local en `127.0.0.1:8765`;
- autorizar el frontend para recibir lecturas reales.

La instalación se realiza sobre la carpeta:

```text
NDT_Frontend/serial-service/
```

No se requiere modificar el frontend desplegado ni reconstruir Vercel.

## Alcance y supuestos

- Este procedimiento cubre el **primer contacto** en Windows con un comprobador de torque.
- El servicio corre en la misma PC donde está conectado el instrumento (modelo local, sin exposición a red).
- La URL del puente es fija: `ws://127.0.0.1:8765`.
- El token WebSocket se autoriza una vez en el navegador y se guarda en `localStorage` de ese navegador.
- La configuración metrológica de fábrica usa el acta `VAL-FACTOR-2026-11-29-01` (`SCALE_FACTOR=0.1`, `N·m`). Ver [scale-factor-validation.md](./scale-factor-validation.md).

## 0. Requisitos previos

Antes de tocar la PC, verificar:

- Carpeta `serial-service` copiada completa (incluir `scripts/`, `fixtures/`, `src/`, `docs/`, `package.json`, `package-lock.json`, `.env.example`).
- Acceso a internet en la PC (para instalar Node.js/driver y para `npm ci` en el primer despliegue).
- Cable USB del comprobador (adaptador Prolific PL2303GS).
- Origen exacto del frontend que se usará en esa PC, por ejemplo:
  - `https://tu-dominio.vercel.app`
  - `http://localhost:3000`
- Un usuario Windows con sesión iniciada. La tarea programada se dispara al iniciar sesión.

## 1. Instalar Node.js

1. Descargar el instalador LTS (`.msi`, x64) desde [nodejs.org](https://nodejs.org/).
2. Instalar con las opciones por defecto. Mantener habilitada la opción de agregar Node.js al `PATH`.
3. Cerrar y volver a abrir PowerShell.
4. Verificar:

```powershell
node -v
npm -v
```

Resultado esperado: Node.js `v20.x` o superior. El script de despliegue rechaza versiones anteriores.

## 2. Instalar el driver USB-serial (PL2303GS)

1. Conectar el cable USB del comprobador a la PC.
2. Abrir el Administrador de dispositivos:
   - `Win + R` → `devmgmt.msc` → Enter.
3. Expandir **Puertos (COM y LPT)**.
4. Ubicar un dispositivo similar a:
   - `Prolific PL2303GS USB Serial COM Port (COMx)`
5. Validar el estado:
   - Sin ícono de advertencia: driver operativo.
   - Con advertencia o “Controlador no disponible”: instalar el driver oficial de Prolific para PL2303GS (Windows 10/11), reiniciar si Windows lo solicita, reconectar el cable y volver a revisar.
6. Anotar el puerto asignado (ejemplo: `COM4`).

> El número COM puede cambiar si el cable se conecta a otro puerto USB físico. Confirmarlo antes de cada puesta en marcha inicial.

## 3. Verificación rápida del puerto COM

Esta verificación es opcional, pero recomendada para el primer contacto.

1. En Administrador de dispositivos, abrir las propiedades del puerto COM.
2. Revisar la configuración del puerto:
   - Bits por segundo: `9600`
   - Bits de datos: `8`
   - Paridad: `Ninguno`
   - Bits de parada: `1`
   - Control de flujo: `Ninguno`
3. Cerrar cualquier programa que pueda estar usando el puerto (Tera Term, TorqueTest, etc.).

Si otro proceso mantiene el puerto abierto, el servicio fallará con un error de acceso (`Access denied`).

## 4. Desplegar el servicio

Abrir PowerShell en la carpeta del servicio:

```powershell
cd C:\NDT\serial-service
```

Si la política de ejecución bloquea scripts, habilitarla solo para la sesión actual:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

### 4.1 Despliegue recomendado (primer contacto)

Ejecutar el script con parámetros explícitos. Ajustar `COM4` y el origen real del frontend:

```powershell
.\scripts\deploy-windows.ps1 `
  -SerialPort COM4 `
  -ScaleFactor 0.1 `
  -ScaleFactorValidationId VAL-FACTOR-2026-11-29-01 `
  -Provisional:$false `
  -MeasurementUnit 'N·m' `
  -AllowedOrigins 'https://TU-DOMINIO.vercel.app,http://localhost:3000' `
  -ShowToken
```

### 4.2 Qué hace `deploy-windows.ps1`

- Crea `.env` desde `.env.example` solo si `.env` no existe.
- Conserva un `.env` existente, salvo que se use `-Reconfigure`.
- Genera un `WS_AUTH_TOKEN` aleatorio seguro si no hay uno definido y lo muestra por pantalla.
- Valida `SCALE_FACTOR`, `SCALE_FACTOR_VALIDATION_ID` y `WS_AUTH_TOKEN`.
- Ejecuta `npm ci`, `npm run build` y `npm test`.
- Registra la tarea programada `NdtSerialService` (al iniciar sesión del usuario actual) y la inicia.

### 4.3 Parámetros relevantes

| Parámetro | Uso |
|---|---|
| `-SerialPort` | Puerto COM del comprobador, por ejemplo `COM4`. |
| `-ScaleFactor` | Factor de conversión documentado. Para este comparador: `0.1`. |
| `-ScaleFactorValidationId` | ID del acta de validación. Para este caso: `VAL-FACTOR-2026-11-29-01`. |
| `-Provisional:$false` | Marca el factor como no provisional (solo cuando existe acta vigente). |
| `-MeasurementUnit` | Unidad configurada. Valor esperado: `N·m`. |
| `-AllowedOrigins` | Lista separada por comas de orígenes exactos permitidos para el WebSocket. |
| `-ShowToken` | Muestra el token actual para copiarlo en el frontend. |
| `-Reconfigure` | Actualiza un `.env` existente. |
| `-WsAuthToken` | Define un token específico. Solo usar cuando se desea rotarlo. |
| `-SkipInstall`, `-SkipTests`, `-SkipTask` | Omite pasos del despliegue (uso de diagnóstico/mantenimiento). |

Notas:

- `ALLOWED_ORIGINS` debe contener el origen exacto del frontend (`scheme + host + puerto`). No se aceptan comodines.
- Si el origen de Vercel no está en `ALLOWED_ORIGINS`, la conexión WebSocket será rechazada con `403`.
- No es necesario reconstruir el frontend por cambios de token, puerto COM, factor u orígenes.

## 5. Verificar que el servicio está en ejecución

Consultar la tarea programada:

```powershell
Get-ScheduledTaskInfo -TaskName NdtSerialService
```

Resultado esperado:

- `LastTaskResult` = `0` o `267009`.
- `267009` (`0x41301`) indica que la tarea está en ejecución; es el estado esperado después de `-StartNow`.

Revisar el log del día:

```powershell
Get-Content .\logs\serial-service-$(Get-Date -Format yyyy-MM-dd).log -Tail 40
```

Mensajes esperados:

- inicio de `NDT Serial Service`;
- servidor WebSocket escuchando en `ws://127.0.0.1:8765`;
- puerto serial abierto (si el equipo está conectado).

Si el COM no está conectado, se verán reintentos de conexión; este comportamiento es normal.

## 6. Autorizar el navegador en el frontend

Esta autorización se realiza una vez por navegador/perfil (queda guardada en `localStorage`).

1. Abrir el frontend (Vercel o entorno local) en la misma PC Windows.
2. Ir a **Calibración → Nueva calibración**.
3. Seleccionar un torquímetro y crear/abrir la sesión borrador.
4. En el **Paso 2**, ubicar el panel **Puente Serial — Comprobador de Torque**.
5. Seleccionar **Autorizar / Cambiar token local**.
6. Pegar el `WS_AUTH_TOKEN` mostrado por el script.
7. Confirmar que el panel muestre:
   - estado del puerto COM;
   - factor configurado;
   - conexión WebSocket activa.

Errores comunes:

- `401`: el token pegado no coincide con `WS_AUTH_TOKEN` del `.env`.
- `403`: el origen del frontend no está incluido en `ALLOWED_ORIGINS`.

## 7. Primera lectura real

1. Con el servicio activo y el navegador autorizado, seleccionar el **punto de calibración activo** (por ejemplo, `P1`).
2. Confirmar que el panel no solicite “Aceptar factor provisional”. Con la configuración documentada no debe solicitarlo.
3. Realizar la medición física en el comprobador.
4. Presionar **Imprimir** en el comprobador.
5. Verificar que la lectura aparezca en la tabla del punto activo y se registre en el flujo de calibración.

Si la lectura no entra en la tabla:

- confirmar que hay un punto activo seleccionado;
- revisar el log del servicio (trama descartada, unidad desconocida, fuera de rango, etc.);
- revisar `ALLOWED_ORIGINS` y el token autorizado;
- verificar si la celda está ocupada o si se rechazó por política metrológica.

## 8. Prueba sin hardware (simulación)

Recomendada antes de conectar el equipo físico, para validar Node.js, dependencias, build, tests y WebSocket.

En la carpeta del servicio:

```powershell
cd C:\NDT\serial-service
npm run sim
```

La simulación reproduce la captura incluida en `fixtures/captura_serial_01.bin`. Para detenerla, usar `Ctrl + C`.

## 9. Cambios posteriores

Para cambiar puerto, factor, orígenes o mostrar el token actual:

```powershell
cd C:\NDT\serial-service
.\scripts\deploy-windows.ps1 -Reconfigure -SerialPort COM5 -AllowedOrigins 'https://TU-DOMINIO.vercel.app' -ShowToken
```

Consideraciones:

- Los valores no pasados por parámetro se conservan del `.env` actual (o se solicitan interactivamente).
- El token solo cambia si se pasa `-WsAuthToken`.
- Si se rota el token, se debe pegar el nuevo valor en el panel del navegador.
- No se requiere rebuild del frontend.

Para desinstalar la tarea programada:

```powershell
.\scripts\register-serial-task.ps1 -Unregister
```

## 10. Diagnóstico de problemas frecuentes

| Síntoma | Causa probable | Acción recomendada |
|---|---|---|
| `Access denied` al abrir `COMx` | Otro proceso tiene el puerto abierto | Cerrar Tera Term/TorqueTest; reiniciar servicio/tarea. |
| No aparece el puerto COM | Driver, cable o conexión USB | Revisar `devmgmt.msc`; reinstalar driver PL2303GS; probar otro puerto USB. |
| El puerto cambió (ej. `COM4` a `COM7`) | Windows reasignó el COM | Ejecutar `deploy-windows.ps1 -Reconfigure -SerialPort COM7`. |
| `LastTaskResult` distinto de `0`/`267009` | Falta `.env`, `dist/` o hubo error de arranque | Revisar logs; ejecutar `npm run build`; re-registrar con `-Force`. |
| WebSocket rechazado (`403`) | Origen no permitido | Agregar el origen exacto a `ALLOWED_ORIGINS` y reconfigurar. |
| WebSocket rechazado (`401`) | Token inválido | Pegar el token actual del `.env` en el panel del frontend. |
| La trama llega pero no se guarda | No hay punto activo, celda ocupada o lectura rechazada | Seleccionar `P1..P5`; revisar confirmaciones del panel; revisar log/trazabilidad. |
| El servicio no inicia tras reiniciar Windows | No hubo inicio de sesión | Iniciar sesión en la PC o configurar auto-login. |

## 11. Nota metrológica

El factor `0.1` está documentado en [scale-factor-validation.md](./scale-factor-validation.md) (`VAL-FACTOR-2026-11-29-01`) para convertir el formato serial a `N·m`.

- Este acta respalda la **conversión de formato** del protocolo.
- No sustituye la calibración del comparador contra un patrón trazable.
- Para emitir certificados, el comparador debe contar con informe de calibración vigente.

Si cambia el factor, la unidad o el dispositivo:

1. Emitir un nuevo `SCALE_FACTOR_VALIDATION_ID`.
2. Configurar `SCALE_FACTOR_PROVISIONAL=true` hasta documentar la nueva combinación.
3. Actualizar la evidencia técnica correspondiente.

## Referencias

- [README del servicio](../README.md)
- [Acta de validación del factor de escala](./scale-factor-validation.md)
- Script de despliegue: `../scripts/deploy-windows.ps1`
- Script de registro de tarea: `../scripts/register-serial-task.ps1`
- Plantilla de configuración: `../.env.example`
