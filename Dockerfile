###############################################################################
# Dockerfile - Frontend Next.js (Node 20 Alpine)
#
# Imagen ligera para desarrollo con hot-reload.
# En desarrollo, el código se monta vía bind mount desde docker-compose.
#
# BUILD: docker compose build frontend
###############################################################################

FROM node:20-alpine

LABEL maintainer="LABNDT Team"

WORKDIR /app

# Instalar dependencias del sistema necesarias para compilación nativa
RUN apk add --no-cache libc6-compat

# Instalar pnpm globalmente
RUN npm install -g pnpm

# Copiar archivos de dependencias primero (para cachear layers)
# scripts/ es necesario porque postinstall ejecuta copy-pdfjs-assets.mjs
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY scripts ./scripts

# Instalar dependencias
RUN pnpm install --frozen-lockfile

# Puerto de Next.js en desarrollo
EXPOSE 3000

# Comando por defecto: desarrollo con hot-reload
# En docker-compose se monta el código fuente vía bind mount
CMD ["pnpm", "dev"]
