import { JwtService } from '@nestjs/jwt';
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import { UserRole } from '../users/user-role.enum.js';
import { EventsGateway } from './events.gateway.js';
import { ENROLLMENT_CREATED } from './events.types.js';

function fakeClient() {
  return {
    readyState: 1,
    send: vi.fn(),
    close: vi.fn(),
  } as unknown as WebSocket & {
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
  };
}

function requestWith(url: string, authorization?: string): IncomingMessage {
  return {
    url,
    headers: authorization ? { authorization } : {},
  } as IncomingMessage;
}

describe('EventsGateway', () => {
  let verifyAsync: ReturnType<typeof vi.fn>;
  let gateway: EventsGateway;

  beforeEach(() => {
    verifyAsync = vi.fn();
    gateway = new EventsGateway({ verifyAsync } as unknown as JwtService);
  });

  it('cierra la conexión cuando no hay token', async () => {
    const client = fakeClient();

    await gateway.handleConnection(client, requestWith('/events'));

    expect(client.close).toHaveBeenCalledWith(1008, 'Token ausente');
    expect(gateway.subscriberCount).toBe(0);
  });

  it('cierra la conexión cuando el token no es válido', async () => {
    verifyAsync.mockRejectedValue(new Error('jwt malformed'));
    const client = fakeClient();

    await gateway.handleConnection(client, requestWith('/events?token=roto'));

    expect(client.close).toHaveBeenCalledWith(1008, 'Token inválido o vencido');
    expect(client.send).not.toHaveBeenCalled();
  });

  it('niega el canal a un rol sin acceso de escritura', async () => {
    verifyAsync.mockResolvedValue({ sub: 7, role: UserRole.STUDENT });
    const client = fakeClient();

    await gateway.handleConnection(client, requestWith('/events?token=de-estudiante'));

    expect(client.close).toHaveBeenCalledWith(
      1008,
      'El canal es solo para admin y teacher',
    );
    expect(client.send).not.toHaveBeenCalled();
    expect(gateway.subscriberCount).toBe(0);
  });

  it('acepta a un admin y le confirma la suscripción', async () => {
    verifyAsync.mockResolvedValue({ sub: 1, role: UserRole.ADMIN });
    const client = fakeClient();

    await gateway.handleConnection(client, requestWith('/events?token=de-admin'));

    expect(client.send).toHaveBeenCalledWith(
      JSON.stringify({
        type: 'connected',
        data: { userId: 1, role: UserRole.ADMIN, path: '/events' },
      }),
    );
    expect(gateway.subscriberCount).toBe(1);
  });

  it('acepta el token por cabecera Authorization', async () => {
    verifyAsync.mockResolvedValue({ sub: 2, role: UserRole.TEACHER });
    const client = fakeClient();

    await gateway.handleConnection(
      client,
      requestWith('/events', 'Bearer token-de-docente'),
    );

    expect(verifyAsync).toHaveBeenCalledWith('token-de-docente');
    expect(gateway.subscriberCount).toBe(1);
  });

  it('publica el evento a los suscriptores y olvida los cerrados', async () => {
    verifyAsync.mockResolvedValue({ sub: 1, role: UserRole.ADMIN });
    const open = fakeClient();
    const closed = fakeClient();
    (closed as { readyState: number }).readyState = 3;

    await gateway.handleConnection(open, requestWith('/events?token=a'));
    gateway.handleDisconnect(closed);
    await gateway.handleConnection(closed, requestWith('/events?token=b'));

    gateway.publish({
      type: ENROLLMENT_CREATED,
      data: {
        enrollmentId: 5,
        studentId: 4,
        studentName: 'Ana',
        courseId: 1,
        courseTitle: 'NestJS',
        occurredAt: '2026-01-01T00:00:00.000Z',
      },
    });

    expect(open.send).toHaveBeenCalledTimes(2);
    expect(closed.send).toHaveBeenCalledTimes(1);
    expect(gateway.subscriberCount).toBe(1);
  });
});
