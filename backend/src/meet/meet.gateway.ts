import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { MeetService } from './meet.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventosSistemaService } from '../admin/eventos-sistema.service';
import { SocketSessionRegistry } from '../admin/socket-session-registry.service';
import { createHash } from 'crypto';

const origenes = (
  process.env.FRONTEND_URL || 'http://localhost:4321,http://localhost:4322'
)
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

@WebSocketGateway({
  namespace: '/meet',
  cors: { origin: origenes, credentials: true },
})
export class MeetGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly meetService: MeetService,
    private readonly prisma: PrismaService,
    private readonly eventosSistema: EventosSistemaService,
    private readonly sesiones: SocketSessionRegistry,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token = this.obtenerToken(client);
      if (!token) throw new Error('Token requerido');
      const payload = await this.jwtService.verifyAsync<{ sub?: string }>(
        token,
      );
      if (!payload.sub || !/^[1-9]\d*$/.test(payload.sub))
        throw new Error('Token inválido');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const sesion = await this.prisma.sesiones.findFirst({
        where: {
          usuario_id: BigInt(payload.sub),
          token_hash: tokenHash,
          revocada: false,
          expira_en: { gt: new Date() },
        },
        select: { id: true },
      });
      if (!sesion) throw new Error('La sesión fue cerrada o expiró');

      const usuario = await this.prisma.usuarios.findUnique({
        where: { id: BigInt(payload.sub) }, select: { estado: true },
      });
      if (!usuario || usuario.estado !== 'activo') throw new Error('La cuenta no está activa');
      client.data.usuarioId = payload.sub;
      this.sesiones.registrar(payload.sub, client);
      void this.eventosSistema.registrar({
        categoria: 'conexion', nivel: 'info', origen: 'meet',
        codigo: 'socket_conectado', detalle: 'Conexión de señalización autenticada.', usuarioId: payload.sub,
      });
      await client.join(`meet:user:${payload.sub}`);
      client.emit('meet:connection', {
        conectado: true,
        usuarioId: payload.sub,
      });
    } catch {
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: Socket): Promise<void> {
    const usuarioId = client.data.usuarioId as string | undefined;
    this.sesiones.retirar(usuarioId, client);
    if (usuarioId) {
      void this.eventosSistema.registrar({
        categoria: 'conexion', nivel: 'info', origen: 'meet',
        codigo: 'socket_desconectado', detalle: 'Conexión de señalización cerrada.', usuarioId,
      });
    }
    const codigos = client.data.meetRooms as Set<string> | undefined;
    if (!usuarioId || !codigos) return;
    for (const codigo of codigos) {
      // Se conserva el estado de participación para permitir una reconexión.
      this.server
        .to(`meet:room:${codigo}`)
        .emit('meet:peer-disconnected', { usuarioId });
    }
  }

  @SubscribeMessage('meet:join')
  async unirse(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { codigo?: string } | string,
  ) {
    try {
      const usuarioId = client.data.usuarioId as string;
      const datos = body && typeof body === 'object' ? body as { codigo?: string; code?: string; roomCode?: string } : null;
      const codigoRecibido = typeof body === 'string' ? body : (datos?.codigo ?? datos?.code ?? datos?.roomCode);
      const codigo = typeof codigoRecibido === 'string' ? codigoRecibido.trim() : '';
      if (!usuarioId || !/^[A-Za-z0-9_-]{20,80}$/.test(codigo))
        throw new Error('No se recibió un código de reunión válido. Vuelve a abrir el enlace de la sala.');
      const reunion = await this.meetService.unirse(codigo, usuarioId);
      const sala = `meet:room:${codigo}`;
      await client.join(sala);
      const codigos =
        (client.data.meetRooms as Set<string> | undefined) ?? new Set<string>();
      codigos.add(codigo);
      client.data.meetRooms = codigos;
      const participantes = (
        reunion.participantes as Array<{ id: string; estado: string }>
      ).filter((item) => item.estado === 'participando');
      client.to(sala).emit('meet:peer-joined', {
        usuario: participantes.find(
          (item: { id: string }) => item.id === usuarioId,
        ),
      });
      return { evento: 'meet:joined', codigo, reunion, participantes };
    } catch (error) {
      return {
        evento: 'error',
        mensaje:
          error instanceof Error
            ? error.message
            : 'No se pudo unir a la reunión',
      };
    }
  }

  @SubscribeMessage('meet:leave')
  async salir(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { codigo?: string } | string,
  ) {
    try {
      const usuarioId = client.data.usuarioId as string;
      const datos = body && typeof body === 'object' ? body as { codigo?: string; code?: string; roomCode?: string } : null;
      const codigoRecibido = typeof body === 'string' ? body : (datos?.codigo ?? datos?.code ?? datos?.roomCode);
      const codigo = typeof codigoRecibido === 'string' ? codigoRecibido.trim() : '';
      if (!usuarioId || !/^[A-Za-z0-9_-]{20,80}$/.test(codigo))
        throw new Error('No se recibió el código de la reunión para registrar tu salida.');
      await this.meetService.salir(codigo, usuarioId);
      const sala = `meet:room:${codigo}`;
      await client.leave(sala);
      (client.data.meetRooms as Set<string> | undefined)?.delete(codigo);
      this.server.to(sala).emit('meet:peer-left', { usuarioId });
      return { evento: 'meet:left' };
    } catch (error) {
      return {
        evento: 'error',
        mensaje:
          error instanceof Error
            ? error.message
            : 'No se pudo salir de la reunión',
      };
    }
  }

  @SubscribeMessage('meet:signal')
  async señalizar(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: { codigo?: string; paraUsuarioId?: string; señal?: unknown },
  ) {
    const usuarioId = client.data.usuarioId as string;
    const codigo = typeof body?.codigo === 'string' ? body.codigo.trim() : '';
    const paraUsuarioId = typeof body?.paraUsuarioId === 'string' ? body.paraUsuarioId.trim() : '';
    if (!usuarioId || !codigo || !/^[A-Za-z0-9_-]{20,80}$/.test(codigo) || !paraUsuarioId || !body?.señal)
      return { evento: 'error', mensaje: 'Señalización incompleta' };
    const sala = `meet:room:${codigo}`;
    if (!client.rooms.has(sala))
      return { evento: 'error', mensaje: 'No estás dentro de esta reunión' };
    const [origenValido, destinoValido] = await Promise.all([
      this.meetService.validarParticipante(codigo, usuarioId),
      this.meetService.validarParticipante(codigo, paraUsuarioId),
    ]);
    if (!origenValido)
      return { evento: 'error', mensaje: 'Ya no tienes acceso a esta reunión' };
    if (!destinoValido)
      return {
        evento: 'error',
        mensaje: 'El destinatario no participa en esta reunión',
      };
    this.server.to(`meet:user:${paraUsuarioId}`).emit('meet:signal', {
      codigo,
      desdeUsuarioId: usuarioId,
      señal: body.señal,
    });
    return { evento: 'meet:signal:sent' };
  }

  notificarInvitados(
    usuarioIds: string[],
    reunion: { codigo: string; nombre: string },
  ) {
    for (const usuarioId of new Set(usuarioIds)) {
      this.server.to(`meet:user:${usuarioId}`).emit('meet:invited', reunion);
    }
  }

  notificarFinalizacion(codigo: string) {
    this.server.to(`meet:room:${codigo}`).emit('meet:ended', { codigo });
  }

  private obtenerToken(client: Socket): string | null {
    const auth = client.handshake.auth?.token;
    if (typeof auth === 'string' && auth.trim())
      return auth.replace(/^Bearer\s+/i, '').trim();
    const authorization = client.handshake.headers.authorization;
    return authorization?.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : null;
  }
}
