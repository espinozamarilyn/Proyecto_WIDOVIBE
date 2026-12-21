# Recuperación de contraseña de Wydovibe

## Flujo implementado

1. El usuario introduce su correo en `/recuperar-contrasena/`.
2. La API responde con el mismo mensaje exista o no una cuenta con ese correo.
3. Si existe, se genera un token aleatorio de 256 bits. En la base de datos solo se almacena su SHA-256.
4. El enlace apunta a `/restablecer-contrasena/`, caduca a los 15 minutos y se limita a una solicitud por cuenta cada 60 segundos.
5. El token se consume de forma condicional dentro de una transacción. Al establecer la contraseña nueva se invalidan los demás enlaces pendientes y se revocan todas las sesiones anteriores.
6. La contraseña se almacena con bcrypt (12 rondas), siguiendo el mecanismo de registro existente.

## Variables privadas del backend

Configurar exclusivamente en `backend/.env` y en las variables del servicio de Render:

```env
RESEND_API_KEY=re_xxxxxxxxxxxxxxxxx
MAIL_FROM="Wydovibe <no-reply@tu-dominio-verificado.com>"
FRONTEND_PUBLIC_URL=https://tu-frontend-publico.onrender.com
```

- `RESEND_API_KEY`: clave de envío de Resend. No debe llevar el prefijo `PUBLIC_` ni incluirse en el frontend.
- `MAIL_FROM`: remitente que pertenezca a un dominio verificado en Resend.
- `FRONTEND_PUBLIC_URL`: origen HTTPS público del frontend. En desarrollo, si se omite y `NODE_ENV=development`, se usa `http://localhost:4321`.
- `FRONTEND_URL` sigue siendo la lista de orígenes CORS; si no se define `FRONTEND_PUBLIC_URL`, el backend utiliza el primer origen de `FRONTEND_URL`.

Para probar localmente sin proveedor de correo, define también `NODE_ENV=development` y `PASSWORD_RESET_LOG_LINKS=true`; únicamente entonces el backend escribe el enlace local en la consola. No actives esa opción en Render ni en producción. En otros entornos, si faltan las credenciales del correo el envío no se realiza y el enlace queda invalidado. El token se coloca en el fragmento `#token=...` del enlace, que no se envía en la solicitud HTTP al servidor web.

## Endpoints públicos

- `POST /api/auth/solicitar-recuperacion` con `{ "correo": "persona@correo.com" }`.
- `POST /api/auth/restablecer-contrasena` con `{ "token": "...64 caracteres hexadecimales...", "password": "nueva contraseña" }`.

El enlace se invalida al utilizarse, al expirar, al emitirse una solicitud posterior o después de cambiar la contraseña.

## Actualización de base de datos

Antes de desplegar el backend, ejecutar el contenido de `SQL-RECUPERACION-CONTRASENA.sql` en la base `wydovibe`. El proyecto usa una base gestionada externamente; este cambio no requiere `prisma migrate`. Después, ejecutar `npx prisma generate` desde `backend` para regenerar el cliente con el nuevo modelo.

## Comprobaciones manuales

1. Solicitar recuperación con un correo registrado y otro no registrado: ambos deben recibir el mismo mensaje genérico.
2. Confirmar que solo el correo registrado recibe el mensaje y que el token almacenado en la tabla es un hash SHA-256 de 64 caracteres, no el token original.
3. Restablecer la contraseña con un enlace vigente y comprobar que el mismo enlace ya no pueda reutilizarse.
4. Intentar utilizar un token vencido o alterado: la API debe rechazarlo.
5. Verificar que las sesiones anteriores sean rechazadas después del cambio y que el usuario pueda iniciar sesión con la nueva contraseña.
6. Repetir solicitudes en menos de 60 segundos para la misma cuenta y comprobar que no se emita un enlace adicional.
