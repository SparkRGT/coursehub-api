# CourseHub API

API persistente de cursos, estudiantes y matrículas. Los tres recursos viven en PostgreSQL, las matrículas relacionan un estudiante con un curso, y las consultas de listado se filtran, paginan y ordenan con parámetros validados.

## Requisitos

- Node.js 20 o superior
- npm
- PostgreSQL 14 o superior, con una base vacía llamada `coursehub`

## Instalación

Desde la carpeta del proyecto Nest (`coursehub-api/` dentro de este repositorio):

```bash
cd coursehub-api
npm install
```

Copia la plantilla de entorno y completa el valor local de la contraseña. El resto puede quedarse como está si PostgreSQL escucha en `localhost:5432` con el usuario `postgres` y la base `coursehub`.

```bash
copy .env.example .env
```

En PowerShell:

```powershell
Copy-Item .env.example .env
```

Abre `.env` y sustituye `DATABASE_PASSWORD`. Ese valor es la contraseña de tu PostgreSQL local; no hace falta mostrarla ni commitearla. Si tu servidor no usa el puerto `5432`, cambia también `DATABASE_PORT`. Crea la base si todavía no existe:

```bash
psql -U postgres -c "CREATE DATABASE coursehub;"
```

`.env` está en `.gitignore`. `.env.example` solo trae valores de ejemplo.

## Variables de entorno

`ConfigModule` valida estas variables al arrancar. Si falta alguna, o si `NODE_ENV` no es uno de los tres valores permitidos, el proceso termina antes de abrir el puerto.

| Variable | Obligatoria | Ejemplo | Uso |
| --- | --- | --- | --- |
| `NODE_ENV` | sí | `development` | `development` activa `synchronize`. `production` y `test` lo dejan en `false`. |
| `PORT` | sí | `4500` | Puerto HTTP. La app lo lee con `ConfigService`. |
| `DATABASE_HOST` | sí | `localhost` | Host de PostgreSQL |
| `DATABASE_PORT` | sí | `5432` | Puerto de PostgreSQL |
| `DATABASE_USER` | sí | `postgres` | Usuario de la base |
| `DATABASE_PASSWORD` | sí | `cambia-esta-clave` | Contraseña local. Reemplázala en `.env`. |
| `DATABASE_NAME` | sí | `coursehub` | Nombre de la base |
| `CORS_ORIGINS` | no | `http://localhost:3000` | Orígenes web permitidos, separados por coma |
| `THROTTLE_LIMIT` | no | `20` | Peticiones por minuto y por IP. Se eleva solo en un entorno de práctica de carga. |

La conexión se arma en `createTypeOrmOptions` con `ConfigService`. No hay host, puerto ni contraseña escritos en el código.

## Cómo iniciar

```bash
npm run start:dev
```

Al arrancar, el log indica el ambiente y la política de esquema:

```text
NODE_ENV=development; TypeORM synchronize=true
```

En desarrollo, TypeORM crea y ajusta las tablas al iniciar. Los datos permanecen en PostgreSQL: reiniciar la API no borra cursos, estudiantes ni matrículas.

Producción no modifica el esquema con `synchronize`. Hay que construir y arrancar con `NODE_ENV=production`:

```powershell
npm run build
$env:NODE_ENV="production"
npm run start:prod
```

El log queda así:

```text
NODE_ENV=production; TypeORM synchronize=false
```

`synchronize: true` no es la política de producción. La regla está en `isSynchronizeEnabled`: solo devuelve `true` cuando `NODE_ENV` es `development`.

El esquema de producción avanza con migraciones versionadas: al arrancar se aplica `InitialSchema1750000000000` (generada desde las entidades) y queda registrada en la tabla `migrations`. Por eso una base ya creada por `synchronize` no sirve para este arranque: la migración inicial falla si las tablas existen. Usa una base vacía o ya migrada, como hace el entorno de [Docker](#producción-con-docker).

En producción la API debe servirse por HTTPS. El token Bearer viaja en cada petición y, sin TLS, puede interceptarse en una red no confiable. La terminación TLS suele quedar en un proxy, balanceador o plataforma de despliegue. Los secretos (`JWT_SECRET`, `DATABASE_PASSWORD`) viven solo en el entorno y nunca en el repositorio.

## Endpoints

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/v1/courses` | Crear un curso |
| `GET` | `/v1/courses` | Listar cursos con filtro, página y orden |
| `GET` | `/v1/courses/:id` | Obtener un curso |
| `PATCH` | `/v1/courses/:id` | Actualizar un curso |
| `DELETE` | `/v1/courses/:id` | Eliminar un curso |
| `POST` | `/v1/estudiantes` | Crear un estudiante |
| `GET` | `/v1/estudiantes` | Listar estudiantes con filtros, búsqueda, página y orden |
| `GET` | `/v1/estudiantes/:id` | Obtener un estudiante |
| `PATCH` | `/v1/estudiantes/:id` | Actualizar un estudiante |
| `PATCH` | `/v1/estudiantes/:id/status` | Activar o desactivar un estudiante |
| `DELETE` | `/v1/estudiantes/:id` | Eliminar un estudiante activo |
| `POST` | `/v1/enrollments` | Matricular a un estudiante activo en un curso |
| `GET` | `/v1/enrollments` | Consultar matrículas con filtros, búsqueda y página |
| `GET` | `/v1/enrollments/students/:studentId` | Matrículas de un estudiante, con su curso |
| `GET` | `/v1/enrollments/courses/:courseId` | Matrículas de un curso, con su estudiante |
| `DELETE` | `/v1/enrollments/:id` | Cancelar una matrícula |

Todas las rutas viven en `/v1` (ver [Versionado](#versionado)). Ninguna ruta existe sin versión: `GET /courses` responde `404` y la ruta real es `GET /v1/courses`.

Un listado sin coincidencias responde `200` con `items: []` y `meta.total: 0`. Un `404` solo aparece cuando se pide un curso, estudiante o matrícula que no existe. Un parámetro inválido responde `400`.

Las lecturas son públicas. Las escrituras requieren JWT y rol, según la matriz de la sección siguiente.

## Autorización

La autenticación responde «¿quién eres?»; la autorización decide si puedes ejecutar la acción. `JwtAuthGuard` valida el token y deja la identidad en `request.user`; `RolesGuard` lee los roles declarados con `@Roles()` junto a la ruta. El orden importa: primero identidad (`401`), después permiso (`403`).

Los roles son cerrados (`UserRole`): `admin`, `teacher` y `student`. Una cuenta nueva recibe `student`, y el rol nunca se toma del cuerpo de la petición. El rol viaja dentro del JWT junto a `sub` y `email`, así que un cambio de rol exige volver a iniciar sesión.

| Ruta | Quién puede |
| --- | --- |
| `GET` de cursos, estudiantes y matrículas | cualquiera |
| `POST /v1/courses` | `admin` y `teacher`; el curso queda a nombre del usuario autenticado |
| `PATCH /v1/courses/:id` | `admin`, o `teacher` propietario del curso |
| `DELETE /v1/courses/:id` | `admin` |
| Escrituras de `/estudiantes` y `/enrollments` | `admin` |

Sin token, o con firma inválida o vencida: `401`. Token válido sin el rol requerido o sin la propiedad del curso: `403`. La propiedad se comprueba en el servicio con `createdByUserId`; un `ownerId` enviado por el cliente se ignora. Un curso antiguo sin propietario solo lo puede modificar un `admin`.

Para las cuentas de práctica, cambia el rol en la base local y vuelve a iniciar sesión:

```sql
UPDATE users SET role = 'teacher' WHERE email = 'docente@coursehub.test';
UPDATE users SET role = 'admin' WHERE email = 'admin@coursehub.test';
```

## CORS y límite de peticiones

`app.enableCors` acepta solo los orígenes de `CORS_ORIGINS`, con `Content-Type` y `Authorization` como cabeceras permitidas. `origin: '*'` no se usa. CORS indica qué orígenes puede leer un navegador; no protege la API de Postman ni sustituye a JWT y a los guards.

`ThrottlerModule` limita a 20 solicitudes por minuto y por IP. `POST /v1/auth/login` baja a 5 por minuto porque recibe credenciales. Al superar el límite la respuesta es `429 Too Many Requests`, sin revelar si el correo o la contraseña eran correctos. El contador vive en memoria del proceso: es suficiente para desarrollo y para una sola instancia.

## Errores

Todas las respuestas de error pasan por un filtro global (`HttpExceptionFilter`) y comparten la misma forma:

```json
{
  "statusCode": 404,
  "error": "Not Found",
  "message": "Course 3 not found",
  "path": "/courses/3",
  "timestamp": "2026-11-13T15:20:00.000Z"
}
```

`400` conserva los mensajes de validación en un arreglo. `401` no distingue si falló el correo o la contraseña. `403` indica que la identidad existe pero no tiene permiso. `409` cubre tanto un duplicado (`23505`) como un borrado que todavía tiene matrículas (`23503`, `ON DELETE RESTRICT`): el cliente recibe un mensaje de negocio y no el SQL. Un error inesperado responde `500` con `Internal server error`: la traza y el detalle quedan solo en el log del servidor.

## Registro de solicitudes y tiempos

`RequestLoggerMiddleware` se aplica a todas las rutas y, al terminar la respuesta, registra `método ruta estado duración`. No guarda la cabecera `Authorization`, contraseñas, tokens ni el cuerpo de la petición. `TimingInterceptor` mide además lo que tarda el manejador y lo registra en nivel debug; si el manejador falla, no oculta el error.

## Capas del módulo de cursos

La actualización de un curso separa HTTP, regla de negocio y persistencia:

```text
CoursesController        conoce HTTP, pipes, guards y @CurrentUser
  ↓
UpdateCourseUseCase      decide quién puede editar y cómo
  ↓
CourseRepository         contrato con findById y save
  ↓
TypeOrmCourseRepository  traduce el contrato a TypeORM
```

`COURSE_REPOSITORY` se registra con `provide` y `useClass`. La regla de propiedad vive en `UpdateCourseUseCase`, junto al caso de uso, y se prueba con un repositorio falso sin HTTP ni PostgreSQL. El resto del módulo sigue en `CoursesService`: la refactorización es gradual y el contrato HTTP de `PATCH /v1/courses/:id` no cambió.

## Consultas de cursos

`GET /v1/courses`

| Parámetro | Regla | Por defecto |
| --- | --- | --- |
| `level` | `beginner`, `intermediate` o `advanced` si se envía; coincidencia exacta | — |
| `page` | entero mayor o igual que 1 | `1` |
| `limit` | entero de 1 a 50 | `10` |
| `sortBy` | `id`, `title` o `level` | `id` |
| `order` | `ASC` o `DESC` | `ASC` |

La respuesta incluye `items` y `meta` (`total`, `page`, `limit`, `totalPages`).

```http
GET /v1/courses?level=beginner&page=1&limit=2&sortBy=title&order=ASC
GET /v1/courses?sortBy=level&order=DESC
```

`GET /v1/courses?level=no-existe` responde `200` y `items: []`. `GET /v1/courses?sortBy=name` y `GET /v1/courses?limit=51` responden `400`.

## Consultas de estudiantes

`GET /v1/estudiantes`

| Parámetro | Regla | Por defecto |
| --- | --- | --- |
| `career` | carrera exacta si se envía | — |
| `semester` | entero de 1 a 10 | — |
| `isActive` | `true` o `false` | — |
| `search` | texto opcional; se compara, sin distinguir mayúsculas, con el nombre o el correo | — |
| `page` | entero mayor o igual que 1 | `1` |
| `limit` | entero de 1 a 50 | `10` |
| `sortBy` | `id`, `name`, `email`, `career` o `semester` | `id` |
| `order` | `ASC` o `DESC` | `ASC` |

La respuesta incluye `items` y `meta` (`total`, `page`, `limit`, `totalPages`). Los filtros se combinan con `AND` y `search` viaja como parámetro `:search`, no concatenado en el SQL.

```http
GET /v1/estudiantes?search=ana&career=Ingenier%C3%ADa%20de%20Software&page=1&limit=5&sortBy=name&order=ASC
GET /v1/estudiantes?isActive=false&sortBy=semester&order=DESC
```

`GET /v1/estudiantes?sortBy=age` y `GET /v1/estudiantes?limit=51` responden `400`.

El correo del estudiante es único en la base de datos (`UQ_estudiantes_email`). Repetirlo responde `409 Conflict`, tanto si lo detecta el servicio antes de insertar como si PostgreSQL rechaza la escritura.

## Consultas de matrículas

`GET /v1/enrollments` devuelve cada matrícula con su estudiante y su curso. `search` se compara, sin distinguir mayúsculas, con el nombre del estudiante o el título del curso. El texto viaja como parámetro `:search`; no se concatena dentro del SQL.

| Parámetro | Regla | Por defecto |
| --- | --- | --- |
| `search` | texto opcional | — |
| `studentId` | entero mayor o igual que 1 | — |
| `courseId` | entero mayor o igual que 1 | — |
| `activeOnly` | `true` o `false`. Solo `true` limita a estudiantes activos | — |
| `page` | entero mayor o igual que 1 | `1` |
| `limit` | entero de 1 a 50 | `10` |

```http
GET /enrollments?search=nest&activeOnly=true&page=1&limit=5
GET /enrollments?studentId=4&courseId=1
GET /enrollments?search=inexistente
```

La última petición responde `200`, `items: []` y `total: 0`.

## Matrículas

Una matrícula vincula exactamente un estudiante y un curso (`ManyToOne` en ambos lados). La restricción `UQ_enrollments_student_course` impide repetir la pareja. El servicio también rechaza el duplicado antes de insertar y traduce el error `23505` de PostgreSQL a `409`.

```http
POST /enrollments
Content-Type: application/json

{"studentId": 4, "courseId": 1}
```

| Situación | Respuesta |
| --- | --- |
| Estudiante o curso inexistente | `404 Not Found` |
| Estudiante inactivo | `400 Bad Request` |
| Pareja estudiante–curso ya matriculada | `409 Conflict` |
| Borrar un curso o un estudiante que todavía tiene matrículas | `409 Conflict` |
| Id de ruta no numérico, por ejemplo `GET /v1/courses/abc` | `400 Bad Request` |

Niveles válidos de un curso: `beginner`, `intermediate`, `advanced`.

## Contrato OpenAPI

La API publica su contrato a partir de los decoradores de los controladores y de los DTO. No hay un documento escrito a mano que pueda quedar desactualizado: es la misma fuente que atiende las peticiones.

| Recurso | Dónde |
| --- | --- |
| Interfaz navegable | `http://localhost:4500/docs` |
| Documento OpenAPI en JSON | `http://localhost:4500/docs-json` |

La interfaz se monta fuera de producción (`NODE_ENV !== production`), porque expone la superficie completa de la API a cualquiera que llegue a la URL. El JSON es el que consume una herramienta de cliente y el que se comprueba en las pruebas.

El documento describe, para cada ruta: la versión en la ruta, el DTO de entrada con sus restricciones, la respuesta de éxito con su esquema, los errores reales (`400`, `401`, `403`, `404`, `409`, `429`) con la forma común `ErrorResponseDto`, y `security: bearer` en las escrituras protegidas. El botón *Authorize* de la interfaz pega un token de `POST /v1/auth/login`.

El contrato se verifica, no se promete: `test/openapi.e2e-spec.ts` publica el documento contra la aplicación real y comprueba que las rutas documentadas sean las `/v1/...` que responden, que `POST /v1/courses` declare Bearer y los errores `400`, `401` y `403`, que el listado use el esquema paginado y que el documento no contenga secretos ni nombres internos.

Lo que el contrato **no** promete: compatibilidad retroactiva indefinida ni clientes generados automáticamente. Un cambio incompatible sube la versión de la ruta.

## Versionado

La versión viaja en la ruta (`/v1/...`), declarada por controlador con `@Controller({ path, version })` y activada en `configureApp` con `VersioningType.URI`. Se elige la URI porque el cliente ve la versión sin leer cabeceras y porque Swagger la documenta sin configuración extra.

Reglas de la política:

- Solo se agrega una versión nueva cuando el cambio rompe a un cliente existente: quitar o renombrar un campo, cambiar un tipo, endurecer una validación o cambiar el significado de un estado.
- Agregar un campo opcional, un filtro o un endpoint nuevo no cambia la versión.
- `v1` se mantiene mientras exista un consumidor documentado; el retiro se anuncia con antelación y con la versión nueva ya publicada.
- El versionado se aplicó antes de publicar el contrato para que la documentación refleje las rutas reales desde el primer día.

Las rutas sin prefijo responden `404`: no hay alias silencioso que oculte un cliente sin versionar.

## Demostración

El flujo principal está en la colección [coursehub-api/collection](coursehub-api/collection), en formato Bruno: registro, inicio de sesión, lectura pública, una escritura rechazada por rol, una escritura aceptada por un `admin` y la lectura del curso creado. Las mismas peticiones, para explorar a mano, están en [coursehub-api/coursehub.http](coursehub-api/coursehub.http).

La URL y el correo de práctica viven en `collection/environments/local.bru`. `adminPassword` y `studentPassword` se configuran como variables secretas del entorno Bruno: sus valores se guardan localmente, no en el repositorio. El token y los correos dinámicos se capturan en cada ejecución como variables secretas de sesión.

| Paso | Petición | Qué comprueba |
| --- | --- | --- |
| 01 | `POST /v1/auth/register` | la cuenta nueva nace con rol `student` y sin hash en la respuesta |
| 02 | `POST /v1/auth/login` | devuelve `accessToken`, capturado como variable de sesión |
| 03 | `GET /v1/courses?limit=5` | la lectura pública responde `{ items, meta }` |
| 04 | `POST /v1/courses` con el token de estudiante | `403` con la forma de error común: el cliente aprende a manejarlo |
| 05 | `POST /v1/auth/login` con la cuenta `admin` | el rol viaja en el token |
| 06 | `POST /v1/courses` con el token de `admin` | `201`, curso creado a nombre del token |
| 07 | `GET /v1/courses/{{courseId}}` | el curso creado se lee con el mismo contrato |

```bash
# API local en marcha (npm run start:dev) y una cuenta admin preparada:
cd coursehub-api/collection
npx @usebruno/cli run . --env local \
  --env-var adminPassword="$COURSEHUB_ADMIN_PASSWORD" \
  --env-var studentPassword="$COURSEHUB_STUDENT_PASSWORD"
```

En PowerShell, define primero `$env:COURSEHUB_ADMIN_PASSWORD` y `$env:COURSEHUB_STUDENT_PASSWORD` con credenciales de práctica y ejecútalo así:

```powershell
npx @usebruno/cli run . --env local `
  --env-var adminPassword=$env:COURSEHUB_ADMIN_PASSWORD `
  --env-var studentPassword=$env:COURSEHUB_STUDENT_PASSWORD
```

La colección se ejecuta desde su propia carpeta; el cliente Bruno de escritorio abre la misma carpeta. La única preparación es la cuenta de administración de práctica, porque la API no permite elegir el rol al registrarse: se registra una vez en `POST /v1/auth/register` y se promueve con el `UPDATE users` de la sección [Autorización](#autorización). Después, la colección se puede repetir: el correo del estudiante se genera en cada ejecución y el título del curso admite duplicados.

## Producción con Docker

La imagen es multietapa ([coursehub-api/Dockerfile](coursehub-api/Dockerfile)): la etapa `build` compila con todas las dependencias; la etapa final recibe solo `dist` y las dependencias de producción (`npm ci --omit=dev`), corre como usuario `node` sin privilegios y declara un `HEALTHCHECK` contra `GET /v1/welcome`. [.dockerignore](coursehub-api/.dockerignore) deja fuera `node_modules`, `dist`, los `.env*` y el material de práctica, así que ni las dependencias locales ni los secretos entran al contexto de construcción.

La imagen no contiene valores de configuración: los recibe al ejecutarse.

| Variable | Obligatoria en el contenedor | Uso |
| --- | --- | --- |
| `NODE_ENV` | sí (`production`) | Apaga Swagger y `synchronize`, activa migraciones |
| `PORT` | sí | Puerto HTTP y base del `HEALTHCHECK` |
| `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_NAME` | sí | Conexión a PostgreSQL |
| `JWT_SECRET` | sí (mínimo 32 caracteres) | Firma de tokens |
| `JWT_EXPIRES_IN` | no (`15m`) | Vigencia del token |
| `CORS_ORIGINS` | no | Orígenes web permitidos |
| `THROTTLE_LIMIT` | no (`20`) | Peticiones por minuto y por IP |

Construcción y ejecución directa:

```bash
docker build -t coursehub-api:local .
docker run --rm -p 4500:4500 --env-file .env.docker coursehub-api:local
```

El entorno de práctica completo (API y PostgreSQL) es reproducible con Compose:

```bash
cd coursehub-api
cp .env.docker.example .env.docker   # reemplaza los valores marcados
```

```bash
docker compose --env-file .env.docker up --build
curl http://localhost:4500/v1/welcome
```

La base `db` declara un `pg_isready` como *healthcheck* y la API espera a que esté sana antes de arrancar; los datos viven en el volumen `db-data` y la API no monta código ni escribe archivos. Las variables se toman de `.env.docker`, que está en `.gitignore`: el repositorio solo guarda la plantilla [coursehub-api/.env.docker.example](coursehub-api/.env.docker.example).

En producción no se publica `/docs` ni `/docs-json` (`404`), porque la interfaz expone toda la superficie de la API. Las rutas siguen versionadas en `/v1`.

**Qué se comprobó y qué no.** Se ejecutaron las instrucciones de la etapa final (`npm ci --omit=dev` y `node dist/main.js`) contra PostgreSQL, con la migración aplicada, el flujo principal completo y el canal de eventos en vivo. El `docker build` no se pudo ejecutar donde se preparó la entrega porque ese entorno no tiene demonio Docker: la construcción de la imagen queda para verificar en una máquina con Docker, con los mismos comandos documentados arriba.

## Extensión: canal de eventos WebSocket

De las tres opciones de la semana (WebSocket, GraphQL o microservicio) se elige WebSocket porque el caso es un aviso unidireccional: el panel de administración necesita saber que se creó una matrícula, sin consultas nuevas que modelar ni un segundo proceso que operar y desplegar.

El canal vive en `ws://<host>/events`, sobre el adaptador `ws` (`WsAdapter`) y no sobre socket.io: un motor de transporte completo no se justifica por un aviso. La autenticación reutiliza el mismo JWT de la API, en `?token=<accessToken>` o en la cabecera `Authorization: Bearer`. Solo `admin` y `teacher` pueden suscribirse; un token ausente, vencido o de otro rol cierra la conexión con el código `1008` y no recibe mensajes.

| Mensaje | Cuándo | Contenido |
| --- | --- | --- |
| `connected` | al aceptar la suscripción | `userId`, `role`, `path` |
| `enrollment.created` | después de que `POST /v1/enrollments` persiste | `enrollmentId`, `studentId`, `studentName`, `courseId`, `courseTitle`, `occurredAt` |

```js
import { WebSocket } from 'ws';

const ws = new WebSocket(`ws://localhost:4500/events?token=${accessToken}`);
ws.on('message', (raw) => console.log(JSON.parse(raw.toString())));
```

El aviso se publica después de guardar: si el cliente estaba desconectado no hay reintento ni cola, y la fuente de verdad sigue siendo `GET /v1/enrollments`. Esa es la frontera deliberada de la extensión: un canal efímero de notificación, sin historial, sin salas por curso y sin bus de mensajes entre réplicas. Escalarlo a varias instancias exigiría un bus, que no forma parte de esta entrega.

Código: `src/events/events.gateway.ts` (suscripción, autorización y publicación), `EventsModule` (exporta el gateway) y `MatrículasModuleService` (publica al crear). Se prueba en `test/events.e2e-spec.ts` con un cliente WebSocket real contra la aplicación: un `admin` recibe el evento de una matrícula creada por HTTP, una conexión sin token se cierra con `1008` y un `estudiante` autenticado también. `events.gateway.spec.ts` cubre las mismas reglas sin red.

## Prueba de carga básica

La prueba formula una hipótesis y registra métricas observables; no certifica capacidad ni autoriza cargar servicios ajenos.

- **Hipótesis:** con 10 conexiones durante 10 s, `GET /v1/courses` responde sin errores y con `p99` por debajo de 200 ms en un entorno local de práctica.
- **Límites:** solo un entorno local autorizado, una ruta, sin datos masivos ni concurrencia creciente. Un resultado estable no demuestra escalabilidad.

```bash
BASE_URL=http://localhost:4500 ROUTE=/v1/courses CONNECTIONS=10 DURATION=10 npm run load:test
```

La ruta pública pasa por el limitador de peticiones. Con el valor real (`THROTTLE_LIMIT=20`) la medición describe el limitador, no la ruta, así que para medir la ruta se eleva ese valor en el entorno de práctica y se restaura después. El script vive en [coursehub-api/scripts/load-test.mjs](coursehub-api/scripts/load-test.mjs) y sale con código distinto de cero si hay errores de red o respuestas fuera de `2xx`.

Resultados observados (Node 24, 2 vCPU, PostgreSQL en el mismo host, `NODE_ENV=production`):

| Escenario | Peticiones | Errores de red | p50 | p99 | Máxima |
| --- | --- | --- | --- | --- | --- |
| A · límite real `20/min`, 10 conexiones, 5 s | 2241 (20 × `200`, 2221 × `429`) | 0 | 16 ms | 110 ms | 311 ms |
| B · límite elevado, 10 conexiones, 10 s | 3560 (356 por segundo, todas `200`) | 0 | 22 ms | 95 ms | 238 ms |

Observaciones: A confirma que el limitador responde antes que la lógica y que un `429` no es un fallo de la ruta; B muestra latencias estables con esa concurrencia. No se compara con una ruta protegida porque no existe una lectura protegida con el mismo trabajo de base de datos: medir `GET /v1/courses` contra un `401` describiría el guard, no la ruta.

## Pruebas unitarias

Las pruebas usan Vitest, el runner que ya trae el proyecto, y dobles controlados: no abren PostgreSQL ni levantan HTTP.

```bash
npm test                        # una pasada completa
npm run test:watch              # modo interactivo
npm run test:cov                # con cobertura
npx vitest run update-course    # solo los archivos que coinciden
```

| Prueba | Regla que protege |
| --- | --- |
| `update-course.use-case.spec.ts` | docente propietario actualiza, docente ajeno recibe `403`, admin puede, curso inexistente da `404`; al rechazar no se llama a `save` |
| `courses.controller.spec.ts` | el controlador delega id, DTO e identidad autenticada y propaga el error del caso de uso |
| `http-exception.filter.spec.ts` | forma consistente del error y `500` sin detalles internos |
| `request-logger.middleware.spec.ts` | el registro no incluye cabeceras ni cuerpos |
| `auth.service.spec.ts` | se firma el token solo tras validar credenciales y el rol viaja en el payload |
| `roles.guard.spec.ts` | rol permitido, rol distinto y ausencia de identidad |
| `estudiantes.service.spec.ts` | filtros combinados, búsqueda, paginación, orden y correo duplicado |
| `courses.service.spec.ts` | filtros, paginación y propietario asignado al crear |
| `matrículas-module.service.spec.ts` | estudiante inactivo, duplicado y restricción única |
| `env.validation.spec.ts` | variables obligatorias, `NODE_ENV` y política de `synchronize` |
| `courses-query.dto.spec.ts` | conversión de tipos y rechazo de parámetros inválidos |
| `events.gateway.spec.ts` | el canal exige token, niega roles sin acceso, confirma la suscripción y publica solo a clientes abiertos |

Cada caso sigue Arrange–Act–Assert y su nombre describe el contrato: si falla, se sabe qué comportamiento quedó desprotegido. Las pruebas del caso de uso simulan el repositorio, nunca el propio caso de uso; las del controlador simulan el caso de uso.

## Pruebas de integración (e2e)

Una prueba e2e arranca la aplicación completa, envía una solicitud HTTP real y comprueba la respuesta observable: rutas, guards, pipes, controladores y persistencia colaborando. Complementa a las pruebas unitarias, no las sustituye.

Necesitan un PostgreSQL propio; el conjunto **vacía sus tablas antes de cada caso**, así que la base debe llamarse `coursehub_test`. `test/setup-e2e.ts` rechaza cualquier nombre que no termine en `_test`.

```bash
# 1. Crear una base exclusiva de pruebas (una sola vez)
createdb -U postgres coursehub_test

# 2. Ejecutar el conjunto
npm run test:e2e

# 3. Repetirlo: el resultado debe ser idéntico
npm run test:e2e
```

Los valores por defecto están en [coursehub-api/.env.test.example](coursehub-api/.env.test.example): `NODE_ENV=test`, `DATABASE_NAME=coursehub_test` y `PORT=4501`. Si tu PostgreSQL usa otro puerto o credenciales, exporta las variables antes de ejecutar; `test/setup-e2e.ts` solo rellena las que falten.

| Caso | Lo que verifica |
| --- | --- |
| `GET /v1/courses` | la ruta pública responde `200` con `{ items, meta }` aunque no haya datos |
| `POST /v1/courses` sin token | un `401` con el formato de error común (`statusCode`, `path`, `timestamp`) |
| `POST /v1/courses` con rol `student` | un `403`: el guard de roles se evalúa, no solo la autenticación |
| `POST /v1/courses` con rol `admin` | `201`, el curso queda persistido con su autor y aparece en la lectura pública filtrada por nivel |
| `POST /v1/courses` con nivel inválido | `400` desde el `ValidationPipe`, igual que en la aplicación real |
| `GET /v1/courses/9999` | `404` con la misma forma de error |
| `GET /docs-json` | el contrato publicado describe exactamente las rutas `/v1/...` que responde la API, sin rutas sueltas |
| `POST /v1/courses` en el documento | declara `security: bearer` y los errores `400`, `401` y `403` con el esquema común; el JSON no contiene secretos ni nombres internos |
| `/events` con token de `admin` | recibe `enrollment.created` cuando `POST /v1/enrollments` persiste la matrícula |
| `/events` sin token | cierra la conexión con el código `1008` |
| `/events` con token de `estudiante` | cierra la conexión con el código `1008`: el canal es solo para `admin` y `teacher` |

La app de prueba se configura con `configureApp` (`src/app.setup.ts`), la misma función que usa `bootstrap`, para que la validación de los DTO no diverja entre pruebas y servidor. Con `NODE_ENV=test` se activa `synchronize` (la base de pruebas se crea sola) y se omite el límite de peticiones, que está cubierto por las pruebas unitarias y por la colección `.http`.

## Integración continua

[.github/workflows/ci.yml](.github/workflows/ci.yml) se ejecuta en cada `push` a `main` y en cada solicitud de integración. Levanta un PostgreSQL 16 como servicio, instala con `npm ci` desde el archivo de bloqueo y ejecuta, en orden: análisis estático (`npm run lint`), pruebas unitarias (`npm test`), pruebas e2e contra `coursehub_test` (`npm run test:e2e`), construcción (`npm run build`) y una auditoría de dependencias informativa.

Cada paso aparece con nombre propio en la pestaña *Actions*, de modo que un fallo se identifica sin leer toda la salida. Para reproducir el flujo en local basta con ejecutar esos mismos comandos en `coursehub-api` con el PostgreSQL de pruebas levantado.

La auditoría se marca como informativa a propósito: hoy reporta avisos en dependencias transitivas de Express (`body-parser`, `multer`, `proxy-addr`, `qs`) con corrección disponible en una actualización de versión. Se resolverá como cambio planificado y verificado, no cambiando versiones dentro del flujo para dejar el estado en verde.

## Cierre técnico

La revisión final recorrió arquitectura, seguridad, calidad, contrato y operación. De ahí salieron tres riesgos. Solo se corrigió el que se puede probar en esta entrega.

| Riesgo | Impacto | Esfuerzo | Decisión |
| --- | --- | --- | --- |
| `DELETE` de un curso o estudiante con matrículas chocaba con `ON DELETE RESTRICT` y salía como `500`, con el error de PostgreSQL fuera del contrato | Alto: el cliente no puede distinguir un conflicto de un fallo interno | Bajo | Corregido |
| Las reglas de matrícula siguen dentro de un servicio acoplado a TypeORM; solo la actualización de cursos pasa por un caso de uso y un puerto | Medio: el patrón existe, pero no está generalizado | Alto para el cierre | Fuera de alcance |
| El canal WebSocket y el contador de peticiones viven en la memoria del proceso | Medio si hubiera más de una instancia | Alto: haría falta un bus | Fuera de alcance; es el límite conocido de la extensión |

La corrección está en `CoursesService.remove` y `EstudiantesService.remove`. Ambos traducen el código `23503` con `isForeignKeyViolation` a `409` y un mensaje fijo. `DELETE /v1/courses/:id` y `DELETE /v1/estudiantes/:id` declaran ese `409` en OpenAPI. La comprobación es unitaria, sin base de datos: `courses.service.spec.ts`, `estudiantes.service.spec.ts` y `postgres-errors.spec.ts`. Un error que no es `23503` se vuelve a lanzar para que el filtro global siga respondiendo `500` sin SQL.

Queda fuera de alcance extraer el resto de reglas a casos de uso y compartir el canal de eventos entre instancias.

## Guion de la demostración

1. Problema: una API para consultar cursos, estudiantes y matrículas, con escrituras reservadas a quien corresponde.
2. Arquitectura: `PATCH /v1/courses/:id` entra por el controlador, la propiedad del curso se decide en `UpdateCourseUseCase` y la persistencia pasa por `CourseRepository`.
3. Seguridad: sin token, `POST /v1/courses` responde `401`; con rol `student`, `403`; con `admin`, `201`. El `409` nuevo muestra el otro lado del contrato: borrar un curso con matrículas no es un `500`.
4. Calidad: `update-course.use-case.spec.ts` cubre propietario, ajeno, admin e inexistente; `test/app.e2e-spec.ts` cubre la lectura pública, el `401`, el `403` y el alta de un admin; `.github/workflows/ci.yml` repite lint, unitarias, e2e y build.
5. Contrato y operación: `/docs` fuera de producción, variables en `.env.example` y `.env.docker.example`, imagen en `Dockerfile` y arranque con `docker compose --env-file .env.docker up --build`.
6. Extensión: `ws://<host>/events` avisa `enrollment.created` solo a `admin` y `teacher`. No hay cola ni bus entre réplicas.

La colección Bruno de la sección [Demostración](#demostración) recorre el flujo principal. El `409` de borrado se comprueba con las pruebas unitarias citadas; no hace falta improvisar datos en la defensa.

## Límite conocido y siguiente mejora

El límite que condiciona la operación es el canal en memoria: un aviso se pierde si el cliente no está conectado y no llega a otra instancia. La mejora siguiente, y la única que vale la pena antes de repartir el proceso, es publicar `enrollment.created` en un bus compartido y tratar `GET /v1/enrollments` como la fuente de verdad que ya es. Hasta entonces, una sola instancia y el REST cubren el caso.

## Organización

Los controladores delegan. Los DTO validan la entrada con `ValidationPipe` (`whitelist` y `forbidNonWhitelisted`). Los servicios concentran las reglas: estudiante activo, pareja única, paginación y columnas de orden permitidas. La actualización de cursos es el primer caso de uso con puerto y adaptador; los componentes transversales (logging, errores, tiempos) se aplican una sola vez desde `AppModule`.
