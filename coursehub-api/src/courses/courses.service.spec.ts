import { ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type.js';
import { UserRole } from '../users/user-role.enum.js';
import { CoursesService } from './courses.service.js';
import { Course } from './entities/course.entity.js';

const teacher: AuthenticatedUser = {
  id: 5,
  email: 'docente@example.com',
  role: UserRole.TEACHER,
};

describe('CoursesService', () => {
  let service: CoursesService;
  const findAndCount = vi.fn();
  const findOneBy = vi.fn();
  const create = vi.fn((dto: Partial<Course>) => dto);
  const save = vi.fn();
  const remove = vi.fn();

  beforeEach(async () => {
    vi.resetAllMocks();
    create.mockImplementation((dto: Partial<Course>) => dto);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CoursesService,
        {
          provide: getRepositoryToken(Course),
          useValue: { findAndCount, findOneBy, create, save, remove },
        },
      ],
    }).compile();

    service = module.get(CoursesService);
  });

  it('pagina, filtra y ordena con valores por defecto', async () => {
    findAndCount.mockResolvedValue([[], 0]);

    const result = await service.findAll({});

    expect(findAndCount).toHaveBeenCalledWith({
      where: {},
      order: { id: 'ASC' },
      skip: 0,
      take: 10,
    });
    expect(result).toEqual({
      items: [],
      meta: { total: 0, page: 1, limit: 10, totalPages: 0 },
    });
  });

  it('aplica level, page, limit, sortBy y order', async () => {
    findAndCount.mockResolvedValue([[{ id: 2, title: 'API', level: 'beginner' }], 3]);

    const result = await service.findAll({
      level: 'beginner',
      page: 2,
      limit: 1,
      sortBy: 'title',
      order: 'DESC',
    });

    expect(findAndCount).toHaveBeenCalledWith({
      where: { level: 'beginner' },
      order: { title: 'DESC' },
      skip: 1,
      take: 1,
    });
    expect(result.meta).toEqual({
      total: 3,
      page: 2,
      limit: 1,
      totalPages: 3,
    });
  });

  it('ignora un sortBy fuera de la lista permitida', async () => {
    findAndCount.mockResolvedValue([[], 0]);

    await service.findAll({ sortBy: 'name' as 'id' });

    expect(findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ order: { id: 'ASC' } }),
    );
  });

  it('traduce la clave foránea a 409 al eliminar un curso con matrículas', async () => {
    findOneBy.mockResolvedValue({ id: 3, title: 'NestJS', level: 'beginner' });
    const driverError = new Error('violates foreign key constraint') as Error & {
      code: string;
    };
    driverError.code = '23503';
    remove.mockRejectedValue(new QueryFailedError('DELETE', [], driverError));

    await expect(service.remove('3')).rejects.toBeInstanceOf(ConflictException);
  });

  it('registra al usuario autenticado como propietario del curso', async () => {
    save.mockImplementation((course: Partial<Course>) => course);

    await service.create({ title: 'NestJS', level: 'beginner' }, teacher);

    expect(create).toHaveBeenCalledWith({
      title: 'NestJS',
      level: 'beginner',
      createdByUserId: teacher.id,
    });
    expect(save).toHaveBeenCalled();
  });

  it('elimina un curso sin matrículas', async () => {
    findOneBy.mockResolvedValue({ id: 3, title: 'NestJS', level: 'beginner' });
    remove.mockResolvedValue(undefined);

    await expect(service.remove('3')).resolves.toMatchObject({ id: 3 });
    expect(remove).toHaveBeenCalled();
  });

  it('traduce la clave foránea de matrículas a 409 y no filtra el SQL', async () => {
    findOneBy.mockResolvedValue({ id: 3, title: 'NestJS', level: 'beginner' });
    const driverError = new Error(
      'update or delete on table "course" violates foreign key',
    ) as Error & { code: string };
    driverError.code = '23503';
    remove.mockRejectedValue(new QueryFailedError('DELETE', [], driverError));

    await expect(service.remove('3')).rejects.toBeInstanceOf(ConflictException);
    await expect(service.remove('3')).rejects.toThrow(
      'No se puede eliminar un curso con matrículas; cancélalas primero',
    );
  });
});
