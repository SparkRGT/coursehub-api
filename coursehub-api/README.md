# CourseHub API

La guía de la entrega está en el [README del repositorio](../README.md): requisitos, variables, arranque, endpoints, consultas y demostración.

Desde esta carpeta:

```bash
npm install
copy .env.example .env
npm run start:dev
```

Sustituye `DATABASE_PASSWORD` en `.env` por la contraseña de tu PostgreSQL local. No la compartas ni la subas al repositorio. El archivo de ejemplo usa `cambia-esta-clave` a propósito.

Con `NODE_ENV=development` el arranque registra `TypeORM synchronize=true`. Con `NODE_ENV=production`, `synchronize=false`.

La documentación del contrato está en `http://localhost:4500/docs` y el JSON en `/docs-json`; se monta fuera de producción. Las rutas llevan la versión: `/v1/courses`, `/v1/auth/login`, etc.

## Imagen y entorno de práctica

`Dockerfile` es multietapa: compila en una etapa y ejecuta en otra con `npm ci --omit=dev`, usuario `node` y `HEALTHCHECK` sobre `/v1/welcome`. `docker-compose.yml` levanta PostgreSQL y la API con configuración externa:

```bash
cp .env.docker.example .env.docker   # reemplaza los valores marcados
docker compose --env-file .env.docker up --build
curl http://localhost:4500/v1/welcome
```

El detalle de variables, migraciones y verificación está en el [README del repositorio](../README.md#producción-con-docker).

## Canal de eventos WebSocket

`ws://localhost:4500/events?token=<accessToken>` avisa matrículas nuevas a `admin` y `teacher`. El evento `enrollment.created` llega después de que `POST /v1/enrollments` persiste. Un token ausente, vencido o de otro rol cierra la conexión con `1008`. Contrato, límites y pruebas en el [README del repositorio](../README.md#extensión-canal-de-eventos-websocket).

## Prueba de carga básica

```bash
BASE_URL=http://localhost:4500 ROUTE=/v1/courses CONNECTIONS=10 DURATION=10 npm run load:test
```

Con el limitador en su valor real la medición describe el `429`, no la ruta; eleva `THROTTLE_LIMIT` solo en el entorno de práctica. Hipótesis y resultados en el [README del repositorio](../README.md#prueba-de-carga-básica).

## Colección de solicitudes

`collection/` es una colección Bruno con el flujo principal, variables de entorno sin secretos y aserciones por respuesta. Se ejecuta desde esa carpeta:

```bash
cd collection
npx @usebruno/cli run . --env local
```

Requiere la API en marcha y una cuenta con rol `admin` (ver [Autorización](../README.md#autorización)). `coursehub.http` sirve para explorar las mismas rutas a mano.

## Pruebas

```bash
npm test        # unitarias, sin base de datos
npm run test:e2e  # integración contra una base llamada coursehub_test
```

Las pruebas e2e vacían las tablas de la base indicada en `DATABASE_NAME`; el conjunto se niega a ejecutarse si ese nombre no termina en `_test`. Los valores esperados están en [.env.test.example](.env.test.example). El detalle de cada caso y el flujo de integración continua están en el [README del repositorio](../README.md#pruebas-de-integración-e2e).
