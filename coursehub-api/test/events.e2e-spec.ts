import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { User } from '../src/users/entities/users.entity.js';
import { UserRole } from '../src/users/user-role.enum.js';

const PASSWORD = 'contrasena-de-prueba';
const adminCredentials = { email: 'admin.events@example.com', password: PASSWORD };
const studentCredentials = {
  email: 'estudiante.events@example.com',
  password: PASSWORD,
};

type EventMessage = { type: string; data: Record<string, unknown> };

describe('Canal de eventos (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let users: Repository<User>;
  let server: Parameters<typeof request>[0];
  let eventsUrl: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = configureApp(moduleFixture.createNestApplication());
    // El canal WebSocket necesita un servidor HTTP real, no solo `init()`.
    await app.listen(0);

    const { port } = app.getHttpServer().address() as AddressInfo;
    eventsUrl = `ws://127.0.0.1:${port}/events`;
    server = app.getHttpServer();
    dataSource = app.get(DataSource);
    users = app.get(getRepositoryToken(User));
  });

  beforeEach(async () => {
    await truncateAllTables();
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

  async function registerAndLogin(
    credentials: { email: string; password: string },
    role: UserRole = UserRole.STUDENT,
  ): Promise<string> {
    await request(server).post('/v1/auth/register').send(credentials).expect(201);

    if (role !== UserRole.STUDENT) {
      await users.update({ email: credentials.email }, { role });
    }

    const login = await request(server)
      .post('/v1/auth/login')
      .send(credentials)
      .expect(200);

    return login.body.accessToken as string;
  }

  async function createFixtures(adminToken: string) {
    const estudiante = await request(server)
      .post('/v1/estudiantes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Ana Pérez',
        email: 'ana.events@example.com',
        age: 21,
        career: 'Ingeniería de Software',
        semester: 5,
        isActive: true,
      })
      .expect(201);

    const curso = await request(server)
      .post('/v1/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'NestJS avanzado', level: 'advanced' })
      .expect(201);

    return { estudianteId: estudiante.body.id, cursoId: curso.body.id };
  }

  function connect(url: string) {
    const socket = new WebSocket(url);
    const messages: EventMessage[] = [];

    socket.on('message', (raw) => {
      messages.push(JSON.parse(raw.toString()) as EventMessage);
    });
    // Un rechazo esperado no debe romper el proceso de la prueba.
    socket.on('error', () => undefined);

    return { socket, messages };
  }

  async function waitForMessage(
    messages: EventMessage[],
    type: string,
  ): Promise<EventMessage> {
    const deadline = Date.now() + 5_000;

    while (Date.now() < deadline) {
      const found = messages.find((message) => message.type === type);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    throw new Error(
      `No llegó el mensaje "${type}". Recibidos: ${messages.map((message) => message.type).join(', ') || 'ninguno'}`,
    );
  }

  function closeCode(url: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      const timer = setTimeout(() => {
        socket.terminate();
        reject(new Error('La conexión no se cerró en 5 s'));
      }, 5_000);

      socket.on('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
      socket.on('error', () => undefined);
    });
  }

  it('un admin recibe la matrícula creada en tiempo real', async () => {
    const adminToken = await registerAndLogin(adminCredentials, UserRole.ADMIN);
    const { estudianteId, cursoId } = await createFixtures(adminToken);

    const { socket, messages } = connect(`${eventsUrl}?token=${adminToken}`);

    try {
      const connected = await waitForMessage(messages, 'connected');
      expect(connected.data).toMatchObject({ role: UserRole.ADMIN });

      await request(server)
        .post('/v1/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ studentId: estudianteId, courseId: cursoId })
        .expect(201);

      const event = await waitForMessage(messages, 'enrollment.created');

      expect(event.data).toMatchObject({
        studentId: estudianteId,
        studentName: 'Ana Pérez',
        courseId: cursoId,
        courseTitle: 'NestJS avanzado',
      });
      expect(event.data.enrollmentId).toEqual(expect.any(Number));
      expect(event.data.occurredAt).toEqual(expect.any(String));
    } finally {
      socket.close();
    }
  });

  it('cierra la conexión sin token con el código de política', async () => {
    await expect(closeCode(eventsUrl)).resolves.toBe(1008);
  });

  it('niega el canal a un estudiante autenticado', async () => {
    const studentToken = await registerAndLogin(studentCredentials);

    await expect(
      closeCode(`${eventsUrl}?token=${studentToken}`),
    ).resolves.toBe(1008);
  });
});
