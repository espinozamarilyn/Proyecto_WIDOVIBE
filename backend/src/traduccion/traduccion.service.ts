
import { createHmac } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

interface RespuestaApertium {
  translations?: string[];
  error?: string;
}

@Injectable()
export class TraduccionService {
  private readonly duracionVentanaMs = 60_000;
  private readonly maxSolicitudesPorVentana = 40;
  private solicitudesDesdeLimpieza = 0;

  constructor(private readonly prisma: PrismaService) {}

  private obtenerHashIp(ip: string): string {
    const secreto = process.env.JWT_SECRET?.trim();

    if (!secreto || secreto.length < 32) {
      throw new ServiceUnavailableException(
        'La protección de solicitudes no está configurada. Revisa JWT_SECRET en el backend.',
      );
    }

    return createHmac('sha256', secreto)
      .update(ip || 'ip-desconocida')
      .digest('hex');
  }

  private async aplicarLimite(ip: string): Promise<void> {
    const ipHash = this.obtenerHashIp(ip);
    const ventana = BigInt(Math.floor(Date.now() / this.duracionVentanaMs));

    try {
      await this.prisma.$executeRaw`
        INSERT INTO rate_limits_traduccion
          (ip_hash, ventana_inicio, solicitudes, actualizado_en)
        VALUES (${ipHash}, ${ventana}, 1, CURRENT_TIMESTAMP)
        ON DUPLICATE KEY UPDATE
          solicitudes = IF(ventana_inicio = ${ventana}, solicitudes + 1, 1),
          ventana_inicio = ${ventana},
          actualizado_en = CURRENT_TIMESTAMP
      `;

      const filas = await this.prisma.$queryRaw<
        Array<{ solicitudes: number | bigint }>
      >`
        SELECT solicitudes
        FROM rate_limits_traduccion
        WHERE ip_hash = ${ipHash}
        LIMIT 1
      `;

      if (Number(filas[0]?.solicitudes ?? 0) > this.maxSolicitudesPorVentana) {
        throw new HttpException(
          'Se alcanzó el límite temporal de traducciones. Espera un minuto e inténtalo nuevamente.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      this.solicitudesDesdeLimpieza += 1;

      if (this.solicitudesDesdeLimpieza >= 500) {
        this.solicitudesDesdeLimpieza = 0;

        await this.prisma.$executeRaw`
          DELETE FROM rate_limits_traduccion
          WHERE actualizado_en < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 DAY)
          LIMIT 1000
        `;
      }
    } catch (error) {
      if (error instanceof HttpException) throw error;

      throw new ServiceUnavailableException(
        'No se pudo comprobar el límite de traducciones. Inténtalo nuevamente en unos momentos.',
      );
    }
  }

  private normalizarParaComparar(texto: string): string {
    return texto
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .toLocaleLowerCase('es');
  }

  /**
   * Apertium puede marcar palabras desconocidas con * y producir
   * etiquetas internas con #. Esas salidas no deben mostrarse al usuario.
   */
  private esSalidaNoFiable(original: string, traduccion: string): boolean {
    const salida = traduccion.trim();

    if (!salida) return true;

    // Detecta los marcadores observados en las respuestas del par spa-quz.
    if (/[*#]\s*\p{L}/u.test(salida)) return true;

    // Evita aceptar como traducción una respuesta idéntica al original.
    return (
      this.normalizarParaComparar(original) ===
      this.normalizarParaComparar(salida)
    );
  }

  async traducirAlQuechua(
    textos: string[],
    ip: string,
  ): Promise<{ traducciones: string[]; omitidas: number[] }> {
    const entradas = textos.map((texto) => texto.trim());
    const totalCaracteres = entradas.reduce(
      (total, texto) => total + texto.length,
      0,
    );

    if (
      entradas.length < 1 ||
      entradas.length > 40 ||
      entradas.some((texto) => !texto)
    ) {
      throw new BadRequestException(
        'Envía entre 1 y 40 textos no vacíos para traducir.',
      );
    }

    if (totalCaracteres > 4500) {
      throw new BadRequestException(
        'El bloque de texto supera el límite permitido. Divide la traducción en bloques más pequeños.',
      );
    }

    const baseUrl = (
      process.env.APERTIUM_URL || 'http://127.0.0.1:2737'
    )
      .trim()
      .replace(/\/+$/, '');

    const token = process.env.APERTIUM_SERVICE_TOKEN?.trim();

    if (!token || token.length < 32) {
      throw new ServiceUnavailableException(
        'El servicio local Apertium no está configurado. Revisa APERTIUM_SERVICE_TOKEN en backend/.env.',
      );
    }

    await this.aplicarLimite(ip || 'ip-desconocida');

    let respuesta: Response;

    try {
      respuesta = await fetch(`${baseUrl}/translate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Internal-Token': token,
        },
        body: JSON.stringify({ texts: entradas }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new ServiceUnavailableException(
        'No se pudo conectar con Apertium. Comprueba que el servicio local esté iniciado.',
      );
    }

    let datos: RespuestaApertium;

    try {
      datos = (await respuesta.json()) as RespuestaApertium;
    } catch {
      throw new BadGatewayException(
        'Apertium devolvió una respuesta no válida.',
      );
    }

    if (!respuesta.ok) {
      if (respuesta.status === 401 || respuesta.status === 403) {
        throw new ServiceUnavailableException(
          'NestJS y Apertium no comparten el mismo APERTIUM_SERVICE_TOKEN.',
        );
      }

      if (respuesta.status === 429) {
        throw new HttpException(
          'El servicio local Apertium está ocupado. Inténtalo nuevamente en unos momentos.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      if (respuesta.status === 400) {
        throw new BadRequestException(
          datos.error || 'Apertium rechazó los textos enviados.',
        );
      }

      throw new BadGatewayException(
        datos.error || 'El motor local Apertium no pudo completar la traducción.',
      );
    }

    const salidas = datos.translations;

    if (
      !Array.isArray(salidas) ||
      salidas.length !== entradas.length ||
      salidas.some(
        (texto) => typeof texto !== 'string' || !texto.trim(),
      )
    ) {
      throw new BadGatewayException(
        'Apertium devolvió una cantidad incompleta de traducciones.',
      );
    }

    const omitidas: number[] = [];

    const traducciones = entradas.map((original, indice) => {
      const candidata = salidas[indice].trim();

      if (this.esSalidaNoFiable(original, candidata)) {
        omitidas.push(indice);

        // Se conserva el original: nunca se presenta una salida defectuosa.
        return original;
      }

      return candidata;
    });

    return { traducciones, omitidas };
  }
}
