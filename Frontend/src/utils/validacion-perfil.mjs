const PATRON_NOMBRE_USUARIO = /^[a-zA-Z0-9_.]+$/;

export function validarNombreUsuario(valor) {
  const usuario = String(valor ?? '').trim();
  if (usuario.length < 3 || usuario.length > 40) {
    return 'El nombre de usuario debe tener entre 3 y 40 caracteres.';
  }
  if (!PATRON_NOMBRE_USUARIO.test(usuario)) {
    return 'Utiliza solamente letras, números, puntos y guiones bajos.';
  }
  return '';
}

export function validarNombreCompleto(valor) {
  const nombre = String(valor ?? '').trim();
  if (nombre.length < 2 || nombre.length > 120) {
    return 'El nombre completo debe tener entre 2 y 120 caracteres.';
  }
  return '';
}
