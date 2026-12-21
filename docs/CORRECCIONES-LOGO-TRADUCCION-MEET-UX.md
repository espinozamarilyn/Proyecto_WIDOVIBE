# Correcciones de logo, traducción, Meet y estados UX

## 1. Logo de inicio de sesión

Se conserva el componente `BrandLogo` dentro de `AuthLayout.astro`. El área de marca se centra mediante `.auth-brand-stage` y `.auth-logo-centered`; las imágenes tienen fondo transparente y se muestran con `object-fit: contain`. No se eliminó el logotipo.

## 2. Traducción al quechua Cusco-Collao

El frontend traduce por lotes los textos visibles y atributos de interfaz, observa cambios dinámicos y consulta primero el catálogo local. Los textos personales, mensajes de usuarios, nombres y campos privados permanecen protegidos para no enviar datos personales al motor automático.

El error HTTP 503 se puede producir cuando falta `JWT_SECRET`, no está sincronizado `APERTIUM_SERVICE_TOKEN`, o el contenedor Apertium no está disponible. El limitador conserva SQL como primera opción y utiliza un respaldo en memoria acotado si falta la tabla local.

Para configurar el entorno local:

1. Confirma que existe `backend/.env` y que conserva `DATABASE_URL` y las demás variables requeridas.
2. Inicia Docker Desktop.
3. Desde PowerShell, en la raíz del proyecto, ejecuta `. .\scripts\Configurar-Quechua.ps1`.
4. Reinicia NestJS desde `backend`.
5. Consulta `GET http://localhost:3013/api/traduccion/estado` en desarrollo. Los indicadores `jwtConfigurado`, `tokenConfigurado`, `apertiumDisponible`, `tokenAceptado` y `listo` deben ser `true`.

El asistente sincroniza los tokens y no imprime sus valores. No compartas `backend/.env` ni `services/apertium/.env`.

La traducción automática puede dejar nombres propios o palabras no reconocidas sin traducir. La variedad Cusco-Collao debe revisarse lingüísticamente antes de considerar validada cada frase.

## 3. Meet

Se normalizan códigos de respuesta de la API y sus envoltorios, admitiendo nombres alternativos de código y enlaces. Al iniciar una reunión se valida el código, se guarda el registro normalizado en `sessionStorage` y se genera una URL canónica con el parámetro `codigo`. La sala recupera el código desde los parámetros admitidos o el borrador local.

El gateway Socket.IO acepta el formato actual de objeto y el formato heredado de cadena para las operaciones de entrada y salida. El ACK de entrada devuelve el código y los datos de reunión. Cámara y micrófono se solicitan de forma independiente; la falta de uno no impide entrar a la sala.

La validación en navegador todavía debe comprobarse con dos cuentas, dos dispositivos/navegadores y permisos reales de cámara/micrófono.

## 4. Cinco estados UX

El servicio `Frontend/src/services/ux-state.service.ts` centraliza los estados:

- `loading`: spinner, mensaje y skeletons; mantiene el contenedor y los datos visibles.
- `error`: mensaje de error y acción de reintento cuando existe.
- `ideal`: operación correcta; elimina el aviso temporal.
- `empty`: indica que no hay contenido.
- `partial`: mantiene la información anterior e informa que la actualización fue parcial.

Se integran en listas y tablas principales de Meet, Contactos, Mensajes, Comunidades, Notificaciones y Administración. Los placeholders estáticos iniciales se marcan para que el estado compartido los sustituya y no se dupliquen los indicadores de carga.
