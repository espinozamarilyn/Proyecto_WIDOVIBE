// Uso: node scripts/diagnostico-apps-script.mjs [--enviar correo@gmail.com]
// Lee GOOGLE_APPS_SCRIPT_URL y WYDOVIBE_MAIL_SECRET del entorno. Nunca imprime la clave.
import { createHash } from 'node:crypto';

const norm = (v) => (typeof v === 'string' ? v.trim() : '');
const sha12 = (t) => createHash('sha256').update(t, 'utf8').digest('hex').slice(0, 12);

const url = norm(process.env.GOOGLE_APPS_SCRIPT_URL);
const secret = norm(process.env.WYDOVIBE_MAIL_SECRET);
console.log(`URL: ${url ? 'presente' : 'AUSENTE (D)'}`);
console.log(`Clave: ${secret ? `presente, longitud ${secret.length}, sha256:${sha12(secret)}` : 'AUSENTE (D)'}`);
if (!url || !secret) process.exit(1);

const get = await fetch(url, { redirect: 'follow' });
const txt = await get.text();
let j; try { j = JSON.parse(txt); } catch { j = null; }
if (!j) { console.log(`GET: HTTP ${get.status}, no es JSON → URL /exec inválida o sin acceso público (F).`); process.exit(2); }
console.log(`GET: service=${j.service} version=${j.version}`);
if (j.diag) {
  console.log(`Apps Script: existe=${j.diag.expectedExists} len=${j.diag.expectedLen} sha256:${j.diag.expectedSha12}`);
  console.log(j.diag.expectedSha12 === sha12(secret) ? 'COINCIDE ✔' : 'NO COINCIDE (A/B/C)');
} else console.log('Activa la propiedad DIAGNOSTICO=true en Apps Script para ver huellas.');

const i = process.argv.indexOf('--enviar');
if (i > -1) {
  const to = process.argv[i + 1];
  const r = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'follow',
    body: JSON.stringify({ secret, to, resetUrl: 'http://localhost:4321/restablecer-contrasena/#token=PRUEBA' }),
  });
  const rt = await r.text();
  try { const o = JSON.parse(rt); console.log('POST:', JSON.stringify({ ok: o.ok, error: o.error, diag: o.diag })); }
  catch { console.log(`POST: HTTP ${r.status}, respuesta no JSON`); }
}
