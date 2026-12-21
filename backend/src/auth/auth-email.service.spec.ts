import { ConfigService } from '@nestjs/config';
import {
  AuthEmailService,
  huellaSecreto,
  normalizarSecreto,
} from './auth-email.service';

const URL_OK = 'https://script.google.com/macros/s/ABC123/exec';
const ENLACE = 'http://localhost:4321/restablecer-contrasena/#token=x';

function crear(env: Record<string, string | undefined>) {
  const config = { get: (k: string) => env[k] } as unknown as ConfigService;
  return new AuthEmailService(config);
}

function mockFetch(cuerpo: unknown, status = 200) {
  const fn = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    text: async () =>
      typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo),
  });
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

describe('AuthEmailService + Apps Script', () => {
  const original = global.fetch;
  afterEach(() => {
    global.fetch = original;
  });

  it('1. secreto ausente en NestJS: no envía', async () => {
    const f = mockFetch({ ok: true });
    const s = crear({ GOOGLE_APPS_SCRIPT_URL: URL_OK });
    jest.spyOn(s['logger'], 'error').mockImplementation();
    expect(await s.enviarEnlaceRecuperacion('a@b.co', 'N', ENLACE)).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it('3/7. clave rechazada → false y diagnóstico C sin revelar la clave', async () => {
    mockFetch({
      ok: false,
      error: 'unauthorized',
      diag: {
        expectedExists: true,
        expectedSha12: 'aaaaaaaaaaaa',
        receivedFields: ['secret', 'to'],
      },
    });
    const s = crear({
      GOOGLE_APPS_SCRIPT_URL: URL_OK,
      WYDOVIBE_MAIL_SECRET: 'claveMala',
    });
    const err = jest.spyOn(s['logger'], 'error').mockImplementation();
    expect(await s.enviarEnlaceRecuperacion('a@b.co', 'N', ENLACE)).toBe(false);
    const log = err.mock.calls.map((c) => String(c[0])).join('\n');
    expect(log).toContain('C:');
    expect(log).not.toContain('claveMala');
  });

  it('2. propiedad ausente en Apps Script → diagnóstico A/B', async () => {
    mockFetch({
      ok: false,
      error: 'unauthorized',
      diag: { expectedExists: false, receivedFields: ['secret'] },
    });
    const s = crear({
      GOOGLE_APPS_SCRIPT_URL: URL_OK,
      WYDOVIBE_MAIL_SECRET: 'k',
    });
    const err = jest.spyOn(s['logger'], 'error').mockImplementation();
    await s.enviarEnlaceRecuperacion('a@b.co', 'N', ENLACE);
    expect(err.mock.calls.map((c) => String(c[0])).join('\n')).toContain(
      'A/B:',
    );
  });

  it('4/5. clave correcta con espacios exteriores → envía "secret" recortado y true', async () => {
    const f = mockFetch({ ok: true });
    const s = crear({
      GOOGLE_APPS_SCRIPT_URL: URL_OK,
      WYDOVIBE_MAIL_SECRET: '  abc+/=  \n',
    });
    expect(await s.enviarEnlaceRecuperacion('a@b.co', 'N', ENLACE)).toBe(true);
    const init = f.mock.calls[0][1] as { body: string; redirect: string };
    const body = JSON.parse(init.body) as Record<string, string>;
    expect(body.secret).toBe('abc+/=');
    expect(Object.keys(body).sort()).toEqual(['resetUrl', 'secret', 'to']);
    expect(init.redirect).toBe('follow');
  });

  it('6. URL de implementación inválida: no hace fetch', async () => {
    const f = mockFetch({ ok: true });
    for (const u of [
      'http://script.google.com/macros/s/A/exec',
      'https://evil.com/macros/s/A/exec',
      'https://script.google.com/macros/s/A/dev',
    ]) {
      const s = crear({ GOOGLE_APPS_SCRIPT_URL: u, WYDOVIBE_MAIL_SECRET: 'k' });
      jest.spyOn(s['logger'], 'error').mockImplementation();
      expect(await s.enviarEnlaceRecuperacion('a@b.co', 'N', ENLACE)).toBe(
        false,
      );
    }
    expect(f).not.toHaveBeenCalled();
  });

  it('9. respuesta HTML (login/redirección de Google) → false', async () => {
    mockFetch('<html>Sign in</html>');
    const s = crear({
      GOOGLE_APPS_SCRIPT_URL: URL_OK,
      WYDOVIBE_MAIL_SECRET: 'k',
    });
    jest.spyOn(s['logger'], 'error').mockImplementation();
    expect(await s.enviarEnlaceRecuperacion('a@b.co', 'N', ENLACE)).toBe(false);
  });

  it('normalización y huella', () => {
    expect(normalizarSecreto(undefined)).toBe('');
    expect(normalizarSecreto({})).toBe('');
    expect(normalizarSecreto(' x ')).toBe('x');
    expect(huellaSecreto('x')).toHaveLength(12);
  });
});
