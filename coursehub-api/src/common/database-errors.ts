/**
 * PostgreSQL no devuelve mensajes estables para el cliente, pero sí un código
 * SQLSTATE. Los servicios traducen esos códigos a respuestas del contrato
 * común (`409`) en lugar de dejar que el filtro global los convierta en `500`.
 *
 * El error se reconoce por su forma (`driverError.code`) y no con
 * `instanceof QueryFailedError`: TypeORM se publica en ESM y en CJS, y el
 * driver puede construir la clase desde la otra copia del paquete, con lo que
 * `instanceof` da `false` para un error que sí es de PostgreSQL.
 */
function postgresCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const { driverError, code } = error as {
    driverError?: { code?: unknown };
    code?: unknown;
  };
  const sqlState = driverError?.code ?? code;

  return typeof sqlState === 'string' ? sqlState : undefined;
}

/** `23505`: la fila ya existe bajo una restricción única. */
export function isUniqueViolation(error: unknown): boolean {
  return postgresCode(error) === '23505';
}

/**
 * La fila que se intenta borrar sigue referenciada por otra tabla.
 *
 * PostgreSQL distingue dos códigos para el mismo rechazo: `23503`
 * (*foreign_key_violation*, `NO ACTION`) y, desde PostgreSQL 18, `23001`
 * (*restrict_violation*, `ON DELETE RESTRICT`). Las claves foráneas de
 * `enrollments` usan `RESTRICT`, así que el código observado depende de la
 * versión del servidor: se aceptan los dos.
 */
export function isReferenceViolation(error: unknown): boolean {
  const code = postgresCode(error);
  return code === '23503' || code === '23001';
}
