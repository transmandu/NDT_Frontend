# Catálogo versionado de perfiles de dispositivo

Cada `*.json` de esta carpeta declara un equipo (o revisión de un equipo) con
su configuración serial, codec, prefijos, factores de conversión, actas de
validación y adaptador destino. El perfil activo se selecciona en `.env` con
`DEVICE_PROFILE=<profile_id>@<version>`.

- Procedimiento de registro: [`docs/serial-profiles.md`](../docs/serial-profiles.md)
- Tabla generada de tramas registradas: [`docs/protocol-registry.md`](../docs/protocol-registry.md)
- Validación del catálogo y los fixtures: `npm run profile:validate -- --report`

No edite un perfil publicado para cambiar un factor: cree una nueva versión
(`<profile_id>.v<N+1>.json`) para conservar el hash y la trazabilidad de la
versión anterior.
