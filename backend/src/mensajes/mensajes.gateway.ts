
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
import { createHash } from 'crypto';
import { Server, Socket } from 'socket.io';

import { MensajesService } from './mensajes.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventosSistemaService } from '../admin/eventos-sistema.service';
import { SocketSessionRegistry } from '../admin/socket-session-registry.service';
import { EnviarMensajeDto } from './dto/enviar-mensaje.dto';

interface UsuarioToken {
  sub: string;
}

interface DatosEnviarMensaje extends EnviarMensajeDto {
  conversacionId: string;
}

interface DatosConversacion {
  conversacionId: string;
}

interface DatosMensajeLeido {
  conversacionId: string;
  mensajeId: string;
}

interface DatosMensajeAdjunto {
  conversacionId: string;
  mensajeId: string;
}

interface DatosCanal {
  canalId: string;
}

interface DatosEnviarMensajeCanal extends EnviarMensajeDto {
  canalId: string;
}

interface DatosAdjuntoCanal extends DatosCanal {
  mensajeId: string;
}
const origenesFrontend = (
  process.env.FRONTEND_URL ||
  'http://localhost:4321,http://localhost:4322'
)
  .split(',')
  .map((origen) => origen.trim())
  .filter(Boolean);

@WebSocketGateway({
  namespace: '/mensajes',
  cors: {
    origin: origenesFrontend,
    credentials: true,
  },
})
export class MensajesGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly mensajesService: MensajesService,
    private readonly prisma: PrismaService,
    private readonly eventosSistema: EventosSistemaService,
    private readonly sesiones: SocketSessionRegistry,
  ) {}

  // ==========================================
  // AUTENTICAR CONEXIÓN
  // ==========================================

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token = this.obtenerToken(client);

      if (!token) {
        client.disconnect();
        return;
      }

      const payload =
        await this.jwtService.verifyAsync<UsuarioToken>(token);

      if (!payload.sub || !/^[1-9]\d*$/.test(payload.sub)) {
        client.disconnect();
        return;
      }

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
        where: { id: BigInt(payload.sub) },
        select: { estado: true },
      });
      if (!usuario || usuario.estado !== 'activo') {
        client.disconnect(true);
        return;
      }

      client.data.usuarioId = payload.sub;
      this.sesiones.registrar(payload.sub, client);
      void this.eventosSistema.registrar({
        categoria: 'conexion', nivel: 'info', origen: 'mensajes',
        codigo: 'socket_conectado', detalle: 'Conexión WebSocket autenticada.', usuarioId: payload.sub,
      });

      await client.join(`usuario:${payload.sub}`);

      client.emit('conexion:establecida', {
        conectado: true,
        usuarioId: payload.sub,
      });
    } catch {
      client.disconnect();
    }
  }

  // ==========================================
  // DESCONECTAR
  // ==========================================

  handleDisconnect(client: Socket): void {
    const usuarioId = client.data.usuarioId as string | undefined;
    this.sesiones.retirar(usuarioId, client);
    if (usuarioId) {
      void this.eventosSistema.registrar({
        categoria: 'conexion', nivel: 'info', origen: 'mensajes',
        codigo: 'socket_desconectado', detalle: 'Conexión WebSocket cerrada.', usuarioId,
      });
    }
  }

  // ==========================================
  // UNIRSE A UNA CONVERSACIÓN
  // ==========================================

  @SubscribeMessage('conversacion:unirse')
  async unirseConversacion(
    @ConnectedSocket() client: Socket,
    @MessageBody() datos: DatosConversacion,
  ) {
    try {
      const usuarioId = client.data.usuarioId as string;

      if (!usuarioId || !datos?.conversacionId) {
        throw new Error('Datos de conversación no válidos');
      }

      await this.mensajesService.listarMensajes(
        usuarioId,
        datos.conversacionId,
        '1',
      );

      const sala = `conversacion:${datos.conversacionId}`;

      await client.join(sala);

      return {
        evento: 'conversacion:unida',
        conversacionId: datos.conversacionId,
        conectado: true,
      };
    } catch (error) {
      return {
        evento: 'error',
        mensaje:
          error instanceof Error
            ? error.message
            : 'No se pudo ingresar a la conversación',
      };
    }
  }

  // ==========================================
  // SALIR DE UNA CONVERSACIÓN
  // ==========================================

  @SubscribeMessage('conversacion:salir')
  async salirConversacion(
    @ConnectedSocket() client: Socket,
    @MessageBody() datos: DatosConversacion,
  ) {
    if (!datos?.conversacionId) {
      return {
        evento: 'error',
        mensaje: 'El ID de la conversación es obligatorio',
      };
    }

    await client.leave(
      `conversacion:${datos.conversacionId}`,
    );

    return {
      evento: 'conversacion:salida',
      conversacionId: datos.conversacionId,
    };
  }

  // ==========================================
  // ENVIAR MENSAJE EN TIEMPO REAL
  // ==========================================

  @SubscribeMessage('mensaje:enviar')
  async enviarMensaje(
    @ConnectedSocket() client: Socket,
    @MessageBody() datos: DatosEnviarMensaje,
  ) {
    try {
      const usuarioId = client.data.usuarioId as string;

      if (!usuarioId) {
        throw new Error('Usuario no autenticado');
      }

      if (!datos?.conversacionId) {
        throw new Error(
          'El ID de la conversación es obligatorio',
        );
      }

      const sala = `conversacion:${datos.conversacionId}`;

      if (!client.rooms.has(sala)) {
        throw new Error(
          'Primero debes ingresar a la conversación',
        );
      }

      const mensaje = await this.mensajesService.enviarMensaje(
        usuarioId,
        datos.conversacionId,
        {
          contenido: datos.contenido,
          claveIdempotencia: datos.claveIdempotencia,
          tipo: datos.tipo,
        },
      );

      this.server.to(sala).emit('mensaje:nuevo', mensaje);

      // Actualiza la lista de conversaciones incluso si el destinatario
      // tiene abierta otra conversación y no está unido a esta sala.
      const participantes = await this.mensajesService.obtenerParticipantesActivos(
        datos.conversacionId,
      );
      for (const participanteId of participantes) {
        this.server.to(`usuario:${participanteId}`).emit('conversacion:actualizada', {
          conversacionId: datos.conversacionId,
          mensajeId: mensaje.id,
          remitenteId: usuarioId,
          tipo: 'mensaje:nuevo',
        });
      }

      return {
        evento: 'mensaje:enviado',
        mensaje,
      };
    } catch (error) {
      return {
        evento: 'error',
        mensaje:
          error instanceof Error
            ? error.message
            : 'No se pudo enviar el mensaje',
      };
    }
  }

  // ==========================================
  // MARCAR MENSAJE COMO ENTREGADO
  // ==========================================
  @SubscribeMessage('mensaje:entregado')
  async marcarEntregado(
    @ConnectedSocket() client: Socket,
    @MessageBody() datos: DatosMensajeLeido,
  ) {
    try {
      const usuarioId = client.data.usuarioId as string;
      if (!usuarioId || !datos?.conversacionId || !datos?.mensajeId) {
        throw new Error('Datos del mensaje no válidos');
      }

      const resultado = await this.mensajesService.marcarEntregado(
        usuarioId,
        datos.conversacionId,
        datos.mensajeId,
      );
      if (resultado.actualizado) {
        const evento = { ...resultado, usuarioId, conversacionId: datos.conversacionId };
        this.server.to(`conversacion:${datos.conversacionId}`).emit('mensaje:estado', evento);
      }

      return { evento: 'mensaje:entregado:confirmado', resultado };
    } catch (error) {
      return {
        evento: 'error',
        mensaje: error instanceof Error ? error.message : 'No se pudo marcar el mensaje como entregado',
      };
    }
  }

  // ==========================================
  // MARCAR MENSAJE COMO LEÍDO
  // ==========================================

  @SubscribeMessage('mensaje:leido')
  async marcarLeido(
    @ConnectedSocket() client: Socket,
    @MessageBody() datos: DatosMensajeLeido,
  ) {
    try {
      const usuarioId = client.data.usuarioId as string;

      if (!usuarioId) {
        throw new Error('Usuario no autenticado');
      }

      if (!datos?.conversacionId || !datos?.mensajeId) {
        throw new Error('Datos del mensaje no válidos');
      }

      const resultado = await this.mensajesService.marcarLeido(
        usuarioId,
        datos.conversacionId,
        datos.mensajeId,
      );

      if (resultado.actualizado) {
        const evento = {
          ...resultado,
          usuarioId,
          conversacionId: datos.conversacionId,
        };
        this.server
          .to(`conversacion:${datos.conversacionId}`)
          .emit('mensaje:estado', evento);
        this.server.to(`usuario:${usuarioId}`).emit('conversacion:actualizada', {
          conversacionId: datos.conversacionId,
          tipo: 'estado',
        });
      }

      return {
        evento: 'mensaje:leido:confirmado',
        resultado,
      };
    } catch (error) {
      return {
        evento: 'error',
        mensaje:
          error instanceof Error
            ? error.message
            : 'No se pudo marcar el mensaje como leído',
      };
    }
  }

  // ==========================================
  // NOTIFICAR ADJUNTO DISPONIBLE
  // ==========================================
  @SubscribeMessage('mensaje:adjunto')
  async notificarAdjunto(
    @ConnectedSocket() client: Socket,
    @MessageBody() datos: DatosMensajeAdjunto,
  ) {
    try {
      const usuarioId = client.data.usuarioId as string;
      if (!usuarioId || !datos?.conversacionId || !datos?.mensajeId) {
        throw new Error('Datos del adjunto no válidos');
      }

      await this.mensajesService.validarMensajeEnConversacion(
        usuarioId,
        datos.conversacionId,
        datos.mensajeId,
      );

      this.server.to(`conversacion:${datos.conversacionId}`).emit('mensaje:adjunto', {
        conversacionId: datos.conversacionId,
        mensajeId: datos.mensajeId,
        usuarioId,
      });
      return { evento: 'mensaje:adjunto:confirmado' };
    } catch (error) {
      return {
        evento: 'error',
        mensaje: error instanceof Error ? error.message : 'No se pudo notificar el adjunto',
      };
    }
  }

  // ==========================================
  // CANALES DE COMUNIDAD
  // ==========================================

  @SubscribeMessage('canal:unirse')
  async unirseCanal(
    @ConnectedSocket() client: Socket,
    @MessageBody() datos: DatosCanal,
  ) {
    try {
      const usuarioId = client.data.usuarioId as string;
      if (!usuarioId || !datos?.canalId) {
        throw new Error('Datos del canal no válidos');
      }

      // La consulta valida pertenencia y permiso de lectura antes de unir la sala.
      await this.mensajesService.listarMensajesCanal(usuarioId, datos.canalId, '1');
      await client.join(`canal:${datos.canalId}`);

      return { evento: 'canal:unido', canalId: datos.canalId, conectado: true };
    } catch (error) {
      return {
        evento: 'error',
        mensaje: error instanceof Error ? error.message : 'No se pudo ingresar al canal',
      };
    }
  }

  @SubscribeMessage('canal:salir')
  async salirCanal(
    @ConnectedSocket() client: Socket,
    @MessageBody() datos: DatosCanal,
  ) {
    if (!datos?.canalId) {
      return { evento: 'error', mensaje: 'El ID del canal es obligatorio' };
    }
    await client.leave(`canal:${datos.canalId}`);
    return { evento: 'canal:salida', canalId: datos.canalId };
  }

  @SubscribeMessage('canal:mensaje:enviar')
  async enviarMensajeCanal(
    @ConnectedSocket() client: Socket,
    @MessageBody() datos: DatosEnviarMensajeCanal,
  ) {
    try {
      const usuarioId = client.data.usuarioId as string;
      if (!usuarioId || !datos?.canalId) {
        throw new Error('Datos del mensaje no válidos');
      }

      const sala = `canal:${datos.canalId}`;
      if (!client.rooms.has(sala)) {
        throw new Error('Primero debes ingresar al canal');
      }

      const mensaje = await this.mensajesService.enviarMensajeCanal(
        usuarioId,
        datos.canalId,
        { contenido: datos.contenido, claveIdempotencia: datos.claveIdempotencia },
      );

      await this.emitirCanalConPermisos(
        datos.canalId,
        'canal:mensaje:nuevo',
        mensaje,
      );
      return { evento: 'canal:mensaje:enviado', mensaje };
    } catch (error) {
      return {
        evento: 'error',
        mensaje: error instanceof Error ? error.message : 'No se pudo enviar el mensaje al canal',
      };
    }
  }

  @SubscribeMessage('canal:mensaje:adjunto')
  async notificarAdjuntoCanal(
    @ConnectedSocket() client: Socket,
    @MessageBody() datos: DatosAdjuntoCanal,
  ) {
    try {
      const usuarioId = client.data.usuarioId as string;
      if (!usuarioId || !datos?.canalId || !datos?.mensajeId) {
        throw new Error('Datos del adjunto no válidos');
      }

      await this.mensajesService.validarMensajeEnCanal(
        usuarioId, datos.canalId, datos.mensajeId,
      );
      const evento = {
        canalId: datos.canalId,
        mensajeId: datos.mensajeId,
        usuarioId,
      };
      await this.emitirCanalConPermisos(
        datos.canalId,
        'canal:mensaje:adjunto',
        evento,
      );
      return { evento: 'canal:mensaje:adjunto:confirmado' };
    } catch (error) {
      return {
        evento: 'error',
        mensaje: error instanceof Error ? error.message : 'No se pudo notificar el adjunto',
      };
    }
  }

  /**
   * Vuelve a comprobar el permiso de lectura de cada socket de la sala antes
   * de emitir contenido. Así, un usuario retirado de la comunidad no sigue
   * recibiendo mensajes por una sala a la que se unió antes de ser retirado.
   */
  private async emitirCanalConPermisos(
    canalId: string,
    evento: string,
    datos: unknown,
  ): Promise<void> {
    const sala = `canal:${canalId}`;
    const sockets = await this.server.in(sala).fetchSockets();

    await Promise.all(sockets.map(async (socket) => {
      const usuarioId = socket.data.usuarioId;
      if (typeof usuarioId !== 'string') {
        await socket.leave(sala);
        return;
      }

      try {
        // La consulta valida membresía y permiso de lectura actuales.
        await this.mensajesService.listarMensajesCanal(usuarioId, canalId, '1');
        socket.emit(evento, datos);
      } catch {
        await socket.leave(sala);
      }
    }));
  }

  // ==========================================
  // OBTENER TOKEN JWT
  // ==========================================

  private obtenerToken(client: Socket): string | null {
    const tokenAuth = client.handshake.auth?.token;

    if (typeof tokenAuth === 'string' && tokenAuth.trim()) {
      return tokenAuth
        .replace(/^Bearer\s+/i, '')
        .trim();
    }

    const authorization =
      client.handshake.headers.authorization;

    if (authorization?.startsWith('Bearer ')) {
      return authorization.substring(7).trim();
    }

    return null;
  }
}
