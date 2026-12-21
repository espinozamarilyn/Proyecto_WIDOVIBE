import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';

/** Convierte cualquier valor a texto y elimina solo los espacios exteriores. */
export function normalizarSecreto(valor: unknown): string {
  if (typeof valor === 'string') return valor.trim();
  if (typeof valor === 'number' || typeof valor === 'boolean') {
    return String(valor).trim();
  }
  return '';
}

/** Huella SHA-256 abreviada (12 hex) del valor ya normalizado. */
export function huellaSecreto(secretoNormalizado: string): string {
  return createHash('sha256')
    .update(secretoNormalizado, 'utf8')
    .digest('hex')
    .slice(0, 12);
}

interface DiagnosticoRemoto {
  expectedExists?: boolean;
  expectedLen?: number;
  expectedSha12?: string;
  receivedFields?: string[];
  receivedLen?: number;
  receivedSha12?: string;
  match?: boolean;
  version?: string;
}

@Injectable()
export class AuthEmailService implements OnModuleInit {
  private readonly logger = new Logger(AuthEmailService.name);

  constructor(private readonly configService: ConfigService) {}

  /** Diagnóstico seguro al arrancar: nunca imprime la clave. */
  onModuleInit(): void {
    const url = this.configService.get<string>('GOOGLE_APPS_SCRIPT_URL');
    const secreto = normalizarSecreto(
      this.configService.get<string>('WYDOVIBE_MAIL_SECRET'),
    );

    if (!url && !secreto) return;

    this.logger.log(
      `Diagnóstico Apps Script: GOOGLE_APPS_SCRIPT_URL=${
        url?.trim() ? 'presente' : 'AUSENTE'
      }; WYDOVIBE_MAIL_SECRET=${
        secreto
          ? `presente (longitud ${secreto.length}, sha256:${huellaSecreto(secreto)})`
          : 'AUSENTE o vacía'
      }.`,
    );
  }

  crearEnlaceRecuperacion(token: string): string | null {
    const frontendPublicUrl =
      this.configService.get<string>('FRONTEND_PUBLIC_URL')?.trim() ||
      this.configService
        .get<string>('FRONTEND_URL')
        ?.split(',')[0]
        ?.trim() ||
      (this.configService.get<string>('NODE_ENV') === 'development'
        ? 'http://localhost:4321'
        : '');

    if (!frontendPublicUrl) {
      this.logger.error(
        'No se configuró FRONTEND_PUBLIC_URL para generar enlaces de recuperación.',
      );
      return null;
    }

    try {
      const url = new URL('/restablecer-contrasena/', frontendPublicUrl);

      if (
        this.configService.get<string>('NODE_ENV') !== 'development' &&
        url.protocol !== 'https:'
      ) {
        this.logger.error(
          'La URL pública de recuperación debe utilizar HTTPS fuera del entorno de desarrollo.',
        );
        return null;
      }

      // El token viaja en el fragmento y no en los registros HTTP del servidor.
      url.hash = `token=${encodeURIComponent(token)}`;

      return url.toString();
    } catch {
      this.logger.error('FRONTEND_PUBLIC_URL no contiene una URL válida.');
      return null;
    }
  }

  async enviarEnlaceRecuperacion(
    correoDestino: string,
    nombre: string,
    enlace: string,
  ): Promise<boolean> {
    const appsScriptUrl = this.configService
      .get<string>('GOOGLE_APPS_SCRIPT_URL')
      ?.trim();

    const appsScriptSecret = normalizarSecreto(
      this.configService.get<string>('WYDOVIBE_MAIL_SECRET'),
    );

    // Google Apps Script tiene prioridad cuando está configurado.
    if (appsScriptUrl || appsScriptSecret) {
      if (!appsScriptUrl || !appsScriptSecret) {
        this.logger.error(
          'Falta GOOGLE_APPS_SCRIPT_URL o WYDOVIBE_MAIL_SECRET.',
        );
        return false;
      }

      return this.enviarConGoogleAppsScript(
        appsScriptUrl,
        appsScriptSecret,
        correoDestino,
        enlace,
      );
    }

    // Compatibilidad con la integración anterior de Resend.
    const apiKey = this.configService.get<string>('RESEND_API_KEY')?.trim();
    const remitente = this.configService.get<string>('MAIL_FROM')?.trim();

    if (apiKey && remitente) {
      return this.enviarConResend(
        apiKey,
        remitente,
        correoDestino,
        nombre,
        enlace,
      );
    }

    // Solo se permite mostrar enlaces en los logs durante desarrollo local.
    const permitirEnlaceLocal =
      this.configService.get<string>('NODE_ENV') === 'development' &&
      this.configService.get<string>('PASSWORD_RESET_LOG_LINKS') === 'true';

    if (permitirEnlaceLocal) {
      this.logger.warn(
        `Correo no configurado. Enlace local de recuperación para ${correoDestino}: ${enlace}`,
      );
      return true;
    }

    this.logger.error(
      'No hay ningún proveedor de correo configurado para recuperación de contraseña.',
    );

    return false;
  }

  private async enviarConGoogleAppsScript(
    endpointConfigurado: string,
    secret: string,
    destinatario: string,
    enlace: string,
  ): Promise<boolean> {
    try {
      const endpoint = new URL(endpointConfigurado);

      // Solo se permiten URLs oficiales de implementaciones de Apps Script.
      const rutaValida = /^\/macros\/s\/[^/]+\/exec$/.test(
        endpoint.pathname,
      );

      if (
        endpoint.protocol !== 'https:' ||
        endpoint.hostname !== 'script.google.com' ||
        !rutaValida ||
        endpoint.search ||
        endpoint.hash
      ) {
        this.logger.error(
          'GOOGLE_APPS_SCRIPT_URL no es una URL válida de implementación /exec.',
        );
        return false;
      }

      const response = await fetch(endpoint.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          secret: normalizarSecreto(secret),
          to: destinatario,
          resetUrl: enlace,
        }),

        // Google ContentService redirige la respuesta a una URL temporal.
        redirect: 'follow',

        signal: AbortSignal.timeout(30_000),
      });

      const responseText = await response.text();

      let resultado: {
        ok?: boolean;
        error?: string;
        diag?: DiagnosticoRemoto;
      } | null = null;

      try {
        resultado = JSON.parse(responseText) as {
          ok?: boolean;
          error?: string;
          diag?: DiagnosticoRemoto;
        };
      } catch {
        resultado = null;
      }

      if (!response.ok || resultado?.ok !== true) {
        const codigoError =
          typeof resultado?.error === 'string'
            ? resultado.error.slice(0, 80)
            : 'respuesta_no_valida';

        this.logger.error(
          `Google Apps Script no confirmó el envío (HTTP ${response.status}, ${codigoError}).`,
        );

        if (codigoError === 'respuesta_no_valida') {
          this.logger.error(
            'La respuesta no es JSON: revisa que la URL sea una implementación /exec vigente ' +
              'con acceso «Cualquier usuario» (probable HTML de inicio de sesión o error de Google).',
          );
        } else if (resultado?.diag) {
          this.registrarDiagnosticoRemoto(secret, resultado.diag);
        }

        return false;
      }

      this.logger.log(
        'Correo de recuperación enviado mediante Google Apps Script.',
      );

      return true;
    } catch (error) {
      this.logger.error(
        `No se pudo contactar con Google Apps Script: ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );

      return false;
    }
  }

  /** Compara huellas locales y remotas sin exponer ninguna clave. */
  private registrarDiagnosticoRemoto(
    secret: string,
    diag: DiagnosticoRemoto,
  ): void {
    const local = normalizarSecreto(secret);
    const localSha = huellaSecreto(local);
    const campos = diag.receivedFields ?? [];

    let causa: string;
    if (!local) {
      causa = 'D: WYDOVIBE_MAIL_SECRET no llega a NestJS (vacía).';
    } else if (!campos.includes('secret')) {
      causa = 'E: Apps Script no recibió el campo JSON «secret».';
    } else if (diag.expectedExists === false) {
      causa =
        'A/B: la propiedad WYDOVIBE_MAIL_SECRET no existe en el proyecto de Apps Script que atiende esta URL /exec.';
    } else if (diag.expectedSha12 && diag.expectedSha12 !== localSha) {
      causa =
        'C: la propiedad existe pero su contenido no coincide con la variable del backend.';
    } else {
      causa =
        'F: las huellas coinciden pero se rechazó; la implementación /exec puede ejecutar una versión antigua del código.';
    }

    this.logger.error(
      `Diagnóstico: backend[len=${local.length}, sha256:${localSha}] ` +
        `appsScript[existe=${String(diag.expectedExists)}, len=${String(diag.expectedLen)}, sha256:${String(diag.expectedSha12)}, ` +
        `recibidoLen=${String(diag.receivedLen)}, recibidoSha256:${String(diag.receivedSha12)}, ` +
        `campos=${campos.join('|')}, versión=${String(diag.version)}]. Causa probable → ${causa}`,
    );
  }

  private async enviarConResend(
    apiKey: string,
    remitente: string,
    destinatario: string,
    nombre: string,
    enlace: string,
  ): Promise<boolean> {
    const nombreSeguro = this.escaparHtml(nombre || '');
    const enlaceSeguro = this.escaparHtml(enlace);

    const texto =
      `Hola ${nombre || ''},\n\n` +
      'Recibimos una solicitud para restablecer la contraseña de tu cuenta Wydovibe. ' +
      'Abre este enlace para crear una nueva contraseña (válido durante 15 minutos):\n\n' +
      `${enlace}\n\n` +
      'Si no solicitaste este cambio, puedes ignorar este mensaje.\n\nEquipo Wydovibe';

    const html = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:32px;background:#f5f3ff;font-family:Arial,sans-serif;color:#1f2937">
    <main style="max-width:560px;margin:0 auto;padding:32px;background:#fff;border-radius:16px">
      <h1 style="margin-top:0;color:#6d28d9">Restablecer contraseña</h1>
      <p>Hola ${nombreSeguro},</p>
      <p>Recibimos una solicitud para restablecer la contraseña de tu cuenta Wydovibe.</p>
      <p style="margin:28px 0">
        <a href="${enlaceSeguro}" style="display:inline-block;padding:13px 20px;background:#6d28d9;color:#fff;text-decoration:none;border-radius:10px;font-weight:bold">
          Crear nueva contraseña
        </a>
      </p>
      <p>Este enlace es válido durante <strong>15 minutos</strong> y solo puede utilizarse una vez.</p>
      <p>Si no solicitaste este cambio, ignora este mensaje. Tu contraseña actual seguirá siendo la misma.</p>
      <p style="margin-top:32px;color:#6b7280;font-size:13px">Equipo Wydovibe</p>
    </main>
  </body>
</html>`;

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: remitente,
          to: [destinatario],
          subject: 'Restablece tu contraseña de Wydovibe',
          text: texto,
          html,
        }),
        signal: AbortSignal.timeout(12_000),
      });

      if (!response.ok) {
        this.logger.error(
          `Resend rechazó el envío (HTTP ${response.status}).`,
        );
        return false;
      }

      return true;
    } catch (error) {
      this.logger.error(
        `No se pudo enviar el correo mediante Resend: ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );

      return false;
    }
  }

  private escaparHtml(valor: string): string {
    return valor.replace(/[&<>"']/g, (caracter) => {
      const entidades: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };

      return entidades[caracter] ?? caracter;
    });
  }
}
