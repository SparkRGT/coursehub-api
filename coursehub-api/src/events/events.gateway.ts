import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import type { JwtPayload } from '../auth/types/jwt-payload.type.js';
import { UserRole } from '../users/user-role.enum.js';
import type { CourseHubEvent } from './events.types.js';

export const EVENTS_PATH = '/events';

/** `ws.OPEN`, sin depender del objeto en tiempo de ejecución. */
const OPEN = 1;
/** 1008: cierre por política, no por error interno del servidor. */
const POLICY_VIOLATION = 1008;

/**
 * El canal informa matrículas nuevas al panel de administración. Se elige
 * WebSocket y no GraphQL ni microservicio porque el caso de uso es un aviso
 * unidireccional: no hay consultas nuevas que modelar ni un segundo proceso
 * que operar y desplegar.
 */
@Injectable()
@WebSocketGateway({ path: EVENTS_PATH })
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(EventsGateway.name);
  private readonly subscribers = new Set<WebSocket>();

  constructor(private readonly jwtService: JwtService) {}

  async handleConnection(
    client: WebSocket,
    request: IncomingMessage,
  ): Promise<void> {
    const token = this.readToken(request);
    if (!token) {
      this.reject(client, 'Token ausente');
      return;
    }

    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload>(token);

      // El canal expone matrículas de cualquier estudiante: solo el personal
      // con acceso de escritura puede suscribirse. El rol viaja en el token,
      // igual que en los guards HTTP.
      if (!EventsGateway.allowedRoles.includes(payload.role)) {
        this.reject(client, 'El canal es solo para admin y teacher');
        return;
      }

      this.subscribers.add(client);
      client.send(
        JSON.stringify({
          type: 'connected',
          data: { userId: payload.sub, role: payload.role, path: EVENTS_PATH },
        }),
      );
      this.logger.log(
        `Suscriptor conectado userId=${payload.sub} role=${payload.role}`,
      );
    } catch {
      this.reject(client, 'Token inválido o vencido');
    }
  }

  handleDisconnect(client: WebSocket): void {
    this.subscribers.delete(client);
  }

  publish(event: CourseHubEvent): void {
    const message = JSON.stringify(event);

    for (const client of this.subscribers) {
      if (client.readyState !== OPEN) {
        this.subscribers.delete(client);
        continue;
      }

      try {
        client.send(message);
      } catch (error) {
        // Un suscriptor que falla no puede romper la operación de negocio:
        // la matrícula ya está guardada y se lee por REST.
        this.subscribers.delete(client);
        this.logger.warn(`Suscriptor descartado: ${String(error)}`);
      }
    }
  }

  get subscriberCount(): number {
    return this.subscribers.size;
  }

  private static readonly allowedRoles: UserRole[] = [
    UserRole.ADMIN,
    UserRole.TEACHER,
  ];

  private readToken(request: IncomingMessage): string | undefined {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const token = url.searchParams.get('token');
    if (token) return token;

    const header = request.headers.authorization;
    return header?.startsWith('Bearer ') ? header.slice(7) : undefined;
  }

  private reject(client: WebSocket, reason: string): void {
    client.close(POLICY_VIOLATION, reason);
  }
}
