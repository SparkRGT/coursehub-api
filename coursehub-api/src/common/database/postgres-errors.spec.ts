import { QueryFailedError } from 'typeorm';
import { isForeignKeyViolation, isUniqueViolation } from './postgres-errors.js';

function queryError(code: string) {
  const driverError = new Error('constraint') as Error & { code: string };
  driverError.code = code;
  return new QueryFailedError('DELETE', [], driverError);
}

describe('postgres-errors', () => {
  it('reconoce la violación de unicidad 23505', () => {
    expect(isUniqueViolation(queryError('23505'))).toBe(true);
    expect(isUniqueViolation(queryError('23503'))).toBe(false);
    expect(isUniqueViolation(new Error('23505'))).toBe(false);
  });

  it('reconoce la violación de clave foránea 23503', () => {
    expect(isForeignKeyViolation(queryError('23503'))).toBe(true);
    expect(isForeignKeyViolation(queryError('23505'))).toBe(false);
    expect(isForeignKeyViolation(new Error('23503'))).toBe(false);
  });
});
