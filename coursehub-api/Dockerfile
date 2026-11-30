# syntax=docker/dockerfile:1

# Etapa 1 · compilación: TypeScript y dependencias de desarrollo viven aquí y
# no pasan a la imagen final.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

# Etapa 2 · ejecución: solo `dist` y dependencias de producción.
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist

# El proceso no corre como root. No hay archivos de escritura en la imagen:
# los datos viven en PostgreSQL.
USER node
EXPOSE 4500

# Comprueba una ruta pública ya versionada. `${}` no aparece a propósito: la
# comprobación no depende de nombres de variables y usa el mismo puerto que la
# aplicación.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4500)+'/v1/welcome').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/main.js"]
