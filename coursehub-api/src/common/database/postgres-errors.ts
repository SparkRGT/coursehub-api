import { QueryFailedError } from 'typeorm';

/**
 * Códigos de PostgreSQL que la API traduce a errores HTTP. El cliente no debe
 * ver el SQL ni el nombre de la restricción: solo el conflicto de negocio.
 */
function driverCode(error: unknown): string | undefined {
  if (!(error instanceof QueryFailedError)) return undefined;
  return (error.driverError as { code?: string } | undefined)?.code;
}

/** 23505: unique_violation. */
export function isUniqueViolation(error: unknown): boolean {
  return driverCode(error) === '23505';
}

/** 23503: foreign_key_violation. `ON DELETE RESTRICT` la produce al borrar un padre. */
export function isForeignKeyViolation(error: unknown): boolean {
  return driverCode(error) === '23503';
}
