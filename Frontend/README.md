# Wydovibe — Frontend

Interfaz web de Wydovibe construida con Astro, TypeScript y Tailwind CSS. El frontend consume la API NestJS del directorio `../backend`.

## Requisitos

- Node.js `>=22.23.4` (coincide con `engines` del proyecto).
- npm incluido con Node.js.
- Backend Wydovibe iniciado y una base MySQL/MariaDB configurada.

## Configuración

Copia `.env.example` a `.env` y configura la URL del backend:

```env
PUBLIC_API_URL=http://localhost:3013/api
PUBLIC_STUN_URL=stun:stun.l.google.com:19302
```

`PUBLIC_API_URL` se incluye en el navegador; nunca pongas secretos, contraseñas ni claves de Google en variables `PUBLIC_*`. Las credenciales del proveedor de traducción pertenecen exclusivamente al `.env` del backend.

## Instalación y ejecución

```bash
npm ci
npm run dev
```

Astro inicia normalmente en `http://localhost:4321`. Para generar y revisar la compilación de producción:

```bash
npm run build
npm run preview
```

## Pruebas automáticas

El frontend incluye pruebas contractuales y unitarias ligeras basadas en el ejecutor nativo `node:test`; no requieren dependencias adicionales:

```bash
npm test
```

Las pruebas cubren las reglas del nombre de usuario/perfil y los selectores que impiden enviar contenido privado a la traducción global. Las pruebas de navegador y evaluación con usuarios deben complementarlas antes de publicar.

## Estructura

- `src/pages/`: páginas públicas y privadas de la aplicación.
- `src/layouts/`: layouts compartidos de autenticación y aplicación.
- `src/components/`: componentes reutilizables, incluida la barra global de accesibilidad.
- `src/services/`: comunicación con la API y servicios de interfaz.
- `src/stores/`: estado compartido.
- `src/styles/`: estilos globales y temas.
- `src/utils/`: validaciones y utilidades compartidas.
- `public/`: recursos estáticos y SDK que se sirven directamente.
- `tests/`: pruebas automáticas ejecutadas con `npm test`.

## Rutas principales

- `/`: inicio público.
- `/login/` y `/registro/`: autenticación.
- `/app/mensajes/`, `/app/contactos/`, `/app/comunidades/`: comunicación.
- `/app/meet/`: reuniones.
- `/app/perfil/`, `/app/configuracion/`, `/app/notificaciones/`: preferencias y actividad.
- `/app/administracion/`: administración.

## Integración con backend

La URL base local es `http://localhost:3013/api` y se configura en `PUBLIC_API_URL`. Los orígenes permitidos se configuran en `backend/.env` mediante `FRONTEND_URL`. Para detalles de API e integración externa consulta los documentos del directorio `../docs/`.
