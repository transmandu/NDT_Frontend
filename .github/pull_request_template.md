## Qué cambia

<!-- Resume el cambio y el motivo. -->

## Cómo probarlo

<!-- Pasos concretos, datos de prueba, ruta/pantalla. -->

## Riesgo / rollback

<!-- Impacto y cómo revertir si falla. -->

## Checklist

- [ ] PR de un solo propósito; apunta a `main` (merge por squash).
- [ ] Título en Convención de Commits (`tipo(scope)!: descripción`).
- [ ] CI en verde: lint + typecheck + build.
- [ ] Sin secretos/.env ni artefactos (`node_modules/`, `.next/`, builds).
- [ ] Si hay cambio UI: evidencia (captura/video) y smoke/e2e o pasos manuales.
- [ ] Si cambia contrato de API: ajuste alineado con backend.
- [ ] Cálculos metrológicos NO se mueven al frontend (fuente: backend/schemas).

## Evidencia

<!-- Captura/video/salida de tests cuando aplique. -->
