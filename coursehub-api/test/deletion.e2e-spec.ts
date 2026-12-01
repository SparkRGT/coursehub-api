import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { User } from '../src/users/entities/users.entity.js';
import { UserRole } from '../src/users/user-role.enum.js';

const PASSWORD = 'contrasena-de-prueba';
const adminCredentials = { email: 'cierre.e2e@example.com', password: PASSWORD };

/**
 * Borrar un curso o un estudiante con matrículas choca con la restricción
 * `ON DELETE RESTRICT` de la base. La API debe traducir ese choque a una
 * respuesta del mismo contrato de error que el resto (409), no a un 500.
 */
describe('Borrado con matrículas (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let users: Repository<User>;
  let server: Parameters<typeof request>[0];
  let token: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = configureApp(moduleFixture.createNestApplication());
    await app.init();

    server = app.getHttpServer();
    dataSource = app.get(DataSource);
    users = app.get(getRepositoryToken(User));

    await truncateAllTables();
    token = await registerAdmin();
  });

  beforeEach(async () => {
    await truncateAllTables();
    token = await registerAdmin();
  });

  afterAll(async () => {
    await app.close();
  });

  async function truncateAllTables(): Promise<void> {
    const [{ current_database: database }] = (await dataSource.query(
      'SELECT current_database()',
    )) as [{ current_database: string }];

    if (!database.endsWith('_test')) {
      throw new Error(
        `Se rechaza vaciar la base "${database}": el nombre debe terminar en _test`,
      );
    }

    const tables = (await dataSource.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
    )) as { tablename: string }[];

    if (tables.length === 0) return;

    await dataSource.query(
      `TRUNCATE TABLE ${tables
        .map(({ tablename }) => `"${tablename}"`)
        .join(', ')} RESTART IDENTITY CASCADE`,
    );
  }

  async function registerAdmin(): Promise<string> {
    await request(server).post('/v1/auth/register').send(adminCredentials).expect(201);
    await users.update({ email: adminCredentials.email }, { role: UserRole.ADMIN });

    const login = await request(server)
      .post('/v1/auth/login')
      .send(adminCredentials)
      .expect(200);

    return login.body.accessToken as string;
  }

  async function seedEnrollment(): Promise<{ courseId: number; studentId: number }> {
    const course = await request(server)
      .post('/v1/courses')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Curso con matrícula', level: 'beginner' })
      .expect(201);

    const student = await request(server)
      .post('/v1/estudiantes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Ana Torres',
        email: 'ana.cierre@example.com',
        age: 21,
        career: 'Ingeniería de Software',
        semester: 5,
        isActive: true,
      })
      .expect(201);

    await request(server)
      .post('/v1/enrollments')
      .set('Authorization', `Bearer ${token}`)
      .send({ studentId: student.body.id, courseId: course.body.id })
      .expect(201);

    return { courseId: course.body.id, studentId: student.body.id };
  }

  it('DELETE /v1/estudiantes/:id con matrícula responde 409, no 500', async () => {
    const { studentId } = await seedEnrollment();

    const response = await request(server)
      .delete(`/v1/estudiantes/${studentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    expect(response.body).toMatchObject({
      statusCode: 409,
      path: `/v1/estudiantes/${studentId}`,
    });
    expect(response.body.message).toEqual(expect.any(String));

    // El estudiante sigue existiendo: el rechazo no borró nada a medias.
    await request(server).get(`/v1/estudiantes/${studentId}`).expect(200);
  });

  it('DELETE /v1/courses/:id con matrícula responde 409, no 500', async () => {
    const { courseId } = await seedEnrollment();

    const response = await request(server)
      .delete(`/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    expect(response.body).toMatchObject({
      statusCode: 409,
      path: `/v1/courses/${courseId}`,
    });
    expect(response.body.message).toEqual(expect.any(String));

    await request(server).get(`/v1/courses/${courseId}`).expect(200);
  });

  it('al cancelar la matrícula, el estudiante y el curso se pueden eliminar', async () => {
    const { courseId, studentId } = await seedEnrollment();

    const enrollments = await request(server)
      .get(`/v1/enrollments/students/${studentId}`)
      .expect(200);
    expect(enrollments.body).toHaveLength(1);

    await request(server)
      .delete(`/v1/enrollments/${enrollments.body[0].id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await request(server)
      .delete(`/v1/estudiantes/${studentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await request(server)
      .delete(`/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });
});
