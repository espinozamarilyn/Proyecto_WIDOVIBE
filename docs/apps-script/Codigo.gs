/**
 * Wydovibe - envío de enlaces de recuperación de contraseña (Google Apps Script).
 * Propiedades del script (Configuración del proyecto > Propiedades de la secuencia de comandos):
 *   WYDOVIBE_MAIL_SECRET  (obligatoria) clave compartida con el backend
 *   DIAGNOSTICO           (opcional) "true" solo mientras se depura; quitar después
 */
var VERSION = '2026-12-18-diag1';
var PROP_SECRET = 'WYDOVIBE_MAIL_SECRET';

function normalizar_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return '';
  return String(v).trim();
}

function sha12_(texto) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, texto, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex.substring(0, 12);
}

// Comparación en tiempo constante para cadenas de igual longitud.
function iguales_(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function props_() { return PropertiesService.getScriptProperties(); }
function diagnosticoActivo_() { return props_().getProperty('DIAGNOSTICO') === 'true'; }

function doGet(e) {
  var respuesta = { ok: true, service: 'wydovibe-mail', version: VERSION };
  if (diagnosticoActivo_()) {
    var esperado = normalizar_(props_().getProperty(PROP_SECRET));
    respuesta.diag = {
      expectedExists: esperado.length > 0,
      expectedLen: esperado.length,
      expectedSha12: esperado ? sha12_(esperado) : null
    };
  }
  return json_(respuesta);
}

function doPost(e) {
  try {
    var esperado = normalizar_(props_().getProperty(PROP_SECRET));
    var data = {};
    try {
      data = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {};
    } catch (err) {
      return json_({ ok: false, error: 'bad_request' });
    }

    var recibido = normalizar_(data.secret);

    if (!esperado || !iguales_(esperado, recibido)) {
      var fallo = { ok: false, error: 'unauthorized' };
      if (diagnosticoActivo_()) {
        fallo.diag = {
          version: VERSION,
          expectedExists: esperado.length > 0,
          expectedLen: esperado.length,
          expectedSha12: esperado ? sha12_(esperado) : null,
          receivedFields: Object.keys(data),
          receivedLen: recibido.length,
          receivedSha12: recibido ? sha12_(recibido) : null,
          match: false
        };
      }
      return json_(fallo);
    }

    var to = normalizar_(data.to);
    var resetUrl = normalizar_(data.resetUrl);

    if (!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(to) || to.length > 254) {
      return json_({ ok: false, error: 'invalid_recipient' });
    }
    if (!/^(https:\/\/|http:\/\/localhost(:\d+)?\/)[^\s<>"']+$/.test(resetUrl) ||
        resetUrl.indexOf('/restablecer-contrasena/') === -1 || resetUrl.length > 2000) {
      return json_({ ok: false, error: 'invalid_url' });
    }

    var safeUrl = resetUrl.replace(/&/g, '&amp;');
    var texto = 'Recibimos una solicitud para restablecer la contraseña de tu cuenta Wydovibe.\n\n' +
      'Abre este enlace (válido 15 minutos, un solo uso):\n' + resetUrl +
      '\n\nSi no lo solicitaste, ignora este mensaje.\n\nEquipo Wydovibe';
    var html = '<div style="font-family:Arial,sans-serif;max-width:560px">' +
      '<h2 style="color:#6d28d9">Restablecer contraseña</h2>' +
      '<p>Recibimos una solicitud para restablecer la contraseña de tu cuenta Wydovibe.</p>' +
      '<p><a href="' + safeUrl + '" style="display:inline-block;padding:12px 20px;background:#6d28d9;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">Crear nueva contraseña</a></p>' +
      '<p>El enlace es válido durante <b>15 minutos</b> y solo puede usarse una vez.</p>' +
      '<p>Si no lo solicitaste, ignora este mensaje.</p><p style="color:#6b7280">Equipo Wydovibe</p></div>';

    MailApp.sendEmail({
      to: to,
      subject: 'Restablece tu contraseña de Wydovibe',
      body: texto,
      htmlBody: html,
      name: 'Wydovibe'
    });

    return json_({ ok: true });
  } catch (err) {
    console.error('doPost error: ' + (err && err.name));
    return json_({ ok: false, error: 'internal_error' });
  }
}
