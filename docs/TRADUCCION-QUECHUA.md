# Configuración local de traducción Quechua Cusco-Collao

1. Abre PowerShell en la raíz del proyecto.
2. Verifica que exista `backend/.env` con la configuración habitual del backend. No lo compartas ni lo incluyas en el repositorio. Ejecuta el asistente desde la raíz mediante `. .\scripts\Configurar-Quechua.ps1` (punto, espacio y ruta).
3. Asegúrate de que Docker Desktop esté iniciado. El asistente conserva las demás variables del backend, sincroniza el token privado entre `backend/.env` y `services/apertium/.env`, genera un `JWT_SECRET` local si falta o es demasiado corto, reconstruye el contenedor y comprueba `/health` y `/translate`. No muestra los secretos. El asistente no crea un `.env` de backend vacío: ese archivo debe conservar también `DATABASE_URL` y el resto de las variables que requiere la aplicación.
4. Reinicia NestJS para que vuelva a leer `backend/.env`.
5. Comprueba `GET http://localhost:3013/api/traduccion/estado` mientras NestJS está en desarrollo. Deben aparecer como `true` `jwtConfigurado`, `tokenConfigurado`, `apertiumDisponible`, `tokenAceptado` y `listo`. El diagnóstico no devuelve valores secretos. Después, en el navegador, vuelve a pulsar Traducir. El motor traduce en lotes de hasta 40 textos y 4,500 caracteres.

El rate limit utiliza la tabla MySQL `rate_limits_traduccion` cuando está disponible. Si falta la tabla o la consulta falla, el desarrollo local usa un contador en memoria por proceso para que ese detalle no bloquee el traductor. En despliegues con varias instancias se debe mantener el almacenamiento SQL/compartido.

Si el asistente falla al iniciar Apertium, revisa Docker Desktop y ejecuta `docker compose -f .\compose.apertium.yaml logs --tail 100 apertium`. No compartas los archivos `.env` ni los valores de los tokens.

El motor puede conservar palabras desconocidas y producir traducciones parciales. La traducción automática no garantiza una redacción lingüística perfecta; la interfaz debe conservar el original cuando no exista una salida utilizable y las expresiones deben validarse con una persona hablante de la variedad local.
