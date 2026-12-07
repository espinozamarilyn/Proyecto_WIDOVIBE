import { Injectable } from '@nestjs/common';
import type { Socket } from 'socket.io';

@Injectable()
export class SocketSessionRegistry {
  private readonly socketsPorUsuario = new Map<string, Set<Socket>>();

  registrar(usuarioId: string, socket: Socket): void {
    const sockets = this.socketsPorUsuario.get(usuarioId) ?? new Set<Socket>();
    sockets.add(socket);
    this.socketsPorUsuario.set(usuarioId, sockets);
  }

  retirar(usuarioId: string | undefined, socket: Socket): void {
    if (!usuarioId) return;
    const sockets = this.socketsPorUsuario.get(usuarioId);
    if (!sockets) return;
    sockets.delete(socket);
    if (sockets.size === 0) this.socketsPorUsuario.delete(usuarioId);
  }

  desconectarUsuario(usuarioId: string): number {
    const sockets = this.socketsPorUsuario.get(usuarioId);
    if (!sockets?.size) return 0;
    const total = sockets.size;
    for (const socket of sockets) {
      socket.emit('cuenta:deshabilitada', {
        mensaje: 'Tu cuenta ya no está habilitada. La sesión se cerrará.',
      });
      socket.disconnect(true);
    }
    this.socketsPorUsuario.delete(usuarioId);
    return total;
  }

  contarUsuariosConectados(): number {
    return this.socketsPorUsuario.size;
  }

  contarConexiones(): number {
    let total = 0;
    for (const sockets of this.socketsPorUsuario.values()) total += sockets.size;
    return total;
  }
}
