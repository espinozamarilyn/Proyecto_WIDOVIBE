import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { EventosSistemaService } from './eventos-sistema.service';

@Catch()
export class SistemaExceptionFilter implements ExceptionFilter {
  constructor(private readonly eventos: EventosSistemaService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request & { user?: { id?: string } }>();
    const status = exception instanceof HttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    if (status >= 500) {
      const ruta = request.route?.path?.toString() ?? request.path;
      void this.eventos.registrar({
        categoria: 'error',
        nivel: 'error',
        origen: 'api',
        codigo: `http_${status}`,
        detalle: `${request.method} ${ruta} · código ${status}`,
        usuarioId: request.user?.id ?? null,
      });
    }

    if (exception instanceof HttpException) {
      const payload = exception.getResponse();
      response.status(status).json(
        typeof payload === 'string'
          ? { statusCode: status, message: payload }
          : payload,
      );
      return;
    }

    response.status(status).json({
      statusCode: status,
      message: 'Ocurrió un error interno. Inténtalo nuevamente.',
      error: 'Internal Server Error',
    });
  }
}
