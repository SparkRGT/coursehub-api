# Cierre técnico · Semana 16

Evidencia final de CourseHub API: revisión con la lista de la sesión 31, el cambio acotado que salió de esa revisión, el guion de la demostración de la sesión 32 y las respuestas de defensa. Cada afirmación apunta al archivo o al comando que la sostiene.

## 1. Revisión técnica con evidencia

| Área | Pregunta | Evidencia en el repositorio |
| --- | --- | --- |
| Arquitectura | ¿La regla de negocio depende de un contrato y no de HTTP o TypeORM? | `src/courses/application/update-course.use-case.ts` decide la propiedad del curso sobre `COURSE_REPOSITORY`, un contrato con `findById` y `save` (`src/courses/domain/course.repository.ts`). `update-course.use-case.spec.ts` lo prueba con un repositorio falso, sin HTTP ni PostgreSQL. El controlador solo traduce HTTP: `courses.controller.ts`. |
| Seguridad | ¿Las rutas protegidas verifican identidad, rol y propiedad donde corresponde? | `JwtAuthGuard` antes de `RolesGuard` en cada escritura; `401`/`403` observados en `test/app.e2e-spec.ts`; propiedad de cursos en el caso de uso; canal WebSocket con `1008` para token ausente o rol insuficiente (`test/events.e2e-spec.ts`); CORS restringido y límite de peticiones en `src/app.module.ts`. |
| Calidad | ¿Las pruebas unitarias y e2e cubren el flujo principal y un rechazo? | 17 archivos y 64 pruebas unitarias (`npm test`); 4 archivos y 18 pruebas e2e contra PostgreSQL (`npm run test:e2e`). El flujo principal y sus rechazos están en `test/app.e2e-spec.ts`, `test/events.e2e-spec.ts` y `test/deletion.e2e-spec.ts`. Automatización en `.github/workflows/ci.yml`. |
| Contrato | ¿OpenAPI coincide con rutas, DTO y errores observables? | `test/openapi.e2e-spec.ts` publica `/docs-json` desde la aplicación real y comprueba rutas `/v1`, `security: bearer`, esquemas paginados, errores con `ErrorResponseDto` (incluido el `409` de borrado) y ausencia de secretos. |
| Operación | ¿La aplicación se construye y configura sin secretos en el repositorio? | `Dockerfile` multietapa, `docker-compose.yml` con `pg_isready`, `.env.docker.example` sin valores reales, `src/config/env.validation.ts` que aborta al arrancar si falta una variable, `.gitignore` con `.env*`. |

Resultado de la revisión: las cinco áreas tienen evidencia. Lo que no la tenía es el borde de borrado descrito abajo.

## 2. Tres riesgos, clasificados

| # | Riesgo | Impacto | Esfuerzo | Decisión |
| --- | --- | --- | --- | --- |
| 1 | `DELETE /v1/estudiantes/:id` y `DELETE /v1/courses/:id` con matrículas respondían `500` en vez de un error del contrato | Medio: comportamiento observable inconsistente y traza en el log | Bajo: traducción de un código de PostgreSQL y dos pruebas | **Se corrige en esta sesión** |
| 2 | La imagen Docker no se construyó donde se preparó la entrega (sin demonio Docker) | Medio-alto: el artefacto de despliegue no está verificado de punta a punta | Medio: requiere una máquina con Docker y volver a ejecutar los comandos | Fuera de esta sesión; documentado como límite |
| 3 | El flujo de CI nunca se ejecutó en GitHub; solo se reprodujeron sus comandos en local | Medio: puede fallar por diferencias del runner y nadie se entera | Bajo: un `push` a `main` y leer *Actions* | Fuera de esta sesión; documentado como límite |

Quedan como límites conocidos, sin cambios: el limitador de peticiones vive en memoria del proceso (una sola instancia) y el canal WebSocket no tiene bus entre réplicas; la auditoría de dependencias reporta avisos transitivos de Express.

## 3. El cambio: de `500` a `409` al borrar algo con matrículas

**Qué estaba mal.** Las claves foráneas de `enrollments` son `ON DELETE RESTRICT` (`src/migrations/1750000000000-initial-schema.ts`). Al eliminar un curso o un estudiante con matrículas, PostgreSQL rechaza la operación y el error subía sin traducir hasta `HttpExceptionFilter`, que lo convertía en `500 Internal server error`. El recurso no se borraba —la integridad se mantenía—, pero el cliente recibía un fallo del servidor cuando en realidad había un conflicto con datos existentes.

**Cómo se comprobó.** Antes de corregir se escribió `test/deletion.e2e-spec.ts` y se ejecutó contra PostgreSQL real: los dos casos fallaban con `expected 409 "Conflict", got 500 "Internal Server Error"`.

```text
× DELETE /v1/estudiantes/:id con matrícula responde 409, no 500
  Error: expected 409 "Conflict", got 500 "Internal Server Error"
× DELETE /v1/courses/:id con matrícula responde 409, no 500
  Error: expected 409 "Conflict", got 500 "Internal Server Error"
✓ al cancelar la matrícula, el estudiante y el curso se pueden eliminar
```

**Qué se cambió.**

- `src/common/database-errors.ts`: reconoce el código SQLSTATE del error de PostgreSQL y expone `isUniqueViolation` (`23505`) e `isReferenceViolation` (`23503` y `23001`). Antes cada servicio repetía su propio `isUniqueViolation`.
- `EstudiantesService.remove` y `CoursesService.remove` traducen ese rechazo a `ConflictException` con un mensaje que dice qué hacer («cancélalas primero»), y vuelven a lanzar cualquier otro error sin ocultarlo.
- `courses.controller.ts` y `estudiantes.controller.ts` declaran el `409` en OpenAPI, y `test/openapi.e2e-spec.ts` lo verifica.

**Dos detalles que la prueba destapó y quedan documentados en el código.**

1. PostgreSQL 19 responde `23001` (*restrict_violation*) a un `ON DELETE RESTRICT`; `23503` (*foreign_key_violation*) es el código de versiones anteriores y de `NO ACTION`. La primera versión del arreglo solo miraba `23503` y el e2e seguía fallando: por eso ahora se aceptan los dos.
2. El error se reconoce por su forma (`driverError.code`) y no con `instanceof QueryFailedError`. TypeORM se publica en ESM y CJS; el driver construye la clase desde una copia y el `instanceof` del servicio da `false` para un error que sí es de PostgreSQL.

**Cómo se verificó después.**

```bash
npx tsc --noEmit        # sin errores
npm run lint            # 0 avisos, 0 errores
npm test                # 17 archivos, 64 pruebas
npm run test:e2e        # 4 archivos, 18 pruebas contra PostgreSQL
```

Los casos nuevos: `courses.service.spec.ts` y `estudiantes.service.spec.ts` traducen el rechazo sin base de datos (incluido el código `23001` y el clásico `23503`); `deletion.e2e-spec.ts` comprueba contra PostgreSQL que el `409` conserva el estudiante y el curso, y que tras cancelar la matrícula ambos se pueden eliminar con `200`.

**Qué queda fuera.** No se cambió el esquema ni se pasó a borrado en cascada: cancelar las matrículas sigue siendo una decisión explícita del `admin`. Tampoco se agregó un borrado lógico.

## 4. Guion de demostración (sesión 32)

Preparación: una terminal con el repositorio y otra para las consultas. Las cuentas de práctica se crean en la propia demostración y el rol se cambia con SQL; no se usan secretos personales.

1. **Problema y actores.** Cursos, estudiantes y matrículas para una institución; actores `admin`, `teacher` y `student`; lecturas públicas y escrituras con JWT.
2. **Arranque reproducible.**

   ```bash
   cd coursehub-api
   cp .env.docker.example .env.docker    # completar los valores marcados
   docker compose --env-file .env.docker up --build
   curl http://localhost:4500/v1/welcome
   ```

   Sin Docker: `npm ci --omit=dev && NODE_ENV=production node dist/main.js` contra una base vacía; la migración `InitialSchema1750000000000` se aplica al arrancar y `/docs` responde `404`.
3. **Arquitectura.** Recorrer `PATCH /v1/courses/:id`: `CoursesController` (HTTP, pipes, guards, `@CurrentUser`) → `UpdateCourseUseCase` (propiedad del curso) → `CourseRepository` (contrato) → `TypeOrmCourseRepository`. Enseñar que `update-course.use-case.spec.ts` prueba la regla con un repositorio falso.
4. **Seguridad observable.** `POST /v1/courses` sin token → `401`; con token de `student` → `403`; con token de `teacher` sobre un curso ajeno → `403`; con el propietario → `200`. Todos con la misma forma de error.
5. **Calidad.** `npm test` y `npm run test:e2e`; señalar `deletion.e2e-spec.ts` como la prueba que nació de la revisión de esta semana.
6. **Contrato y operación.** Abrir `/docs-json`, mostrar `security: bearer` y el `409` documentado; mostrar `env.validation.ts` y `.env.docker.example` como la forma de arrancar sin recibir secretos.
7. **Extensión.** Abrir `ws://localhost:4500/events?token=<accessToken de admin>`, crear una matrícula por HTTP y enseñar `enrollment.created`; desconectar y explicar el límite: aviso efímero, sin historial ni bus.

Plan alterno: si el entorno de la demostración no tiene Docker, se usa el procedimiento con `node dist/main.js` y se muestra la salida registrada de la construcción de la imagen cuando exista. La salida registrada explica la contingencia, no reemplaza al sistema en marcha.

## 5. Defensa

**¿Por qué esta regla vive en un caso de uso y no en el controlador?**
Porque la propiedad de un curso no depende de HTTP: el controlador ya resolvió identidad y rol, y el caso de uso decide si ese actor puede modificar ese curso concreto. Ponerla en el controlador obligaría a levantar HTTP y PostgreSQL para probarla; hoy se prueba con un repositorio falso, y el mismo caso de uso podría recibir otro adaptador de entrada sin reescribir la regla.

**¿Qué diferencia hay entre `401` y `403` en el flujo mostrado?**
`401` lo produce `JwtAuthGuard` cuando falta el token o su firma o vigencia no son válidas: no se sabe quién llama. `403` lo produce `RolesGuard` o el caso de uso cuando la identidad sí es válida pero el rol o la propiedad no alcanzan. Por eso no hay token → `401`, y token de `student` → `403`.

**¿Qué prueba detectaría una regresión importante?**
`update-course.use-case.spec.ts` si alguien mueve o debilita la comprobación de propiedad (verifica que un docente ajeno recibe `403` y que no se llama a `save`). `app.e2e-spec.ts` si un guard deja de aplicarse (sin token `401`, con rol `student` `403`). `deletion.e2e-spec.ts` si el borrado vuelve a responder `500` por la clave foránea. `openapi.e2e-spec.ts` si el contrato deja de describir lo que la API responde.

**¿Cómo inicia otra persona la aplicación sin recibir secretos?**
Copia `.env.example` (o `.env.docker.example`), pone su propia contraseña local y su `JWT_SECRET`, y arranca. `ConfigModule` valida al inicio y termina si falta algo; los valores reales nunca están en el repositorio y `.env` está en `.gitignore`. En producción, las variables las inyecta el entorno del contenedor.

**¿Cuál es el límite técnico conocido y cómo lo abordarías después?**
El limitador cuenta en memoria del proceso y el canal WebSocket publica solo dentro de la instancia: con dos réplicas, cada una tendría su propio contador y su propio conjunto de suscriptores. Se resolvería con un almacén compartido para el limitador (Redis) y un bus de publicación para los eventos. Antes de eso, la siguiente mejora priorizada es ejecutar el flujo de CI en GitHub y construir la imagen en CI: son baratos, detectan regresiones y convierten en evidencia dos límites actuales.

## 6. Límites conocidos y siguiente mejora

| Límite | Estado | Siguiente paso |
| --- | --- | --- |
| `docker build` no ejecutado en el entorno de preparación (sin demonio Docker) | Documentado en el README | Construir la imagen en una máquina con Docker o en CI y publicar la salida |
| El flujo de CI no se ha ejecutado en GitHub | Comandos reproducidos en local | Hacer `push` y revisar *Actions*; corregir cualquier diferencia del runner |
| Limitador en memoria y WebSocket sin bus entre réplicas | Deliberado para una instancia | Redis para el contador y publicación de eventos |
| Avisos de auditoría en dependencias transitivas de Express | Informativo en CI | Actualización planificada y verificada, no un cambio a ciegas |
| Sin borrado en cascada ni borrado lógico | Deliberado: cancelar matrículas es explícito | Evaluar borrado lógico si aparece el requisito de historial |

Fuera de alcance de la entrega: clúster y orquestación, alta disponibilidad, GraphQL o microservicios adicionales, refresh tokens y registro de auditoría.
