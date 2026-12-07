# Traducción español–quechua sureño en Wydovibe

Wydovibe utiliza primero un catálogo JSON local de equivalencias y frases exactas, y mantiene Apertium como respaldo para textos que no estén registrados. La dirección de respaldo configurada es `spa-quz` (español → Quechua Cusco). El catálogo se encuentra en `Frontend/src/i18n/quechua-cusqueno.json` y contiene términos y frases organizados por categoría, con estado de revisión, fuente y nota. El par `apertium-quz-spa` contiene ambos modos y sus datos lingüísticos; el proyecto se encuentra en el módulo de desarrollo `apertium-nursery`, por lo que la compilación puede necesitar ajustes cuando sus dependencias evolucionen.

Las equivalencias registradas en el JSON se resuelven en el navegador sin API ni consumo de caracteres. Apertium tampoco requiere una API key ni facturación por caracteres; una vez construido el contenedor, procesa las solicitudes localmente. La construcción inicial sí necesita Internet para descargar la imagen base, herramientas y datos lingüísticos. Si Apertium no está disponible, las equivalencias locales siguen funcionando y los textos no registrados se conservan en español.

## Requisitos

- Docker Desktop iniciado (o Docker Engine en Linux).
- Node.js y npm compatibles con las versiones indicadas en el README principal.
- Base de datos `chatmod` y la tabla `rate_limits_traduccion` creada mediante `docs/SQL-CORRECCIONES-INTEGRIDAD.sql`.

## Configuración en Windows PowerShell

1. Si todavía no existe `backend/.env`, créalo desde la plantilla:

```powershell
Copy-Item .\backend\.env.example .\backend\.env
```

Si ya tienes un `.env`, **no lo sobrescribas**. Conserva `DATABASE_URL`, `JWT_SECRET`, `FRONTEND_URL` y las demás variables que ya utilizas.

2. Genera dos secretos distintos, uno para las sesiones de Wydovibe y otro para el servicio interno Apertium:

```powershell
# JWT_SECRET: clave privada de sesiones, con 48 bytes aleatorios
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"

# APERTIUM_SERVICE_TOKEN: token interno del servicio, con 32 bytes aleatorios
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Guarda el primer valor en `backend/.env` como `JWT_SECRET` y el segundo como `APERTIUM_SERVICE_TOKEN`. No reutilices el mismo valor para ambos. No compartas ni publiques tu archivo `.env`.

3. Copia la plantilla de configuración del servicio local (solo si todavía no existe):

```powershell
if (-not (Test-Path .\services\apertium\.env)) { Copy-Item .\services\apertium\.env.example .\services\apertium\.env }
```

En `backend/.env` añade o confirma estas dos variables, usando el mismo token generado en el paso 2:

```env
APERTIUM_URL=http://127.0.0.1:2737
APERTIUM_SERVICE_TOKEN=PEGA_EL_TOKEN_GENERADO
```

En `services/apertium/.env` configura exactamente el mismo valor de token:

```env
APERTIUM_SERVICE_TOKEN=PEGA_EL_MISMO_TOKEN
APERTIUM_PAIR_MODE=spa-quz
APERTIUM_PORT=2737
```

No reutilices `backend/.env` como `env_file` del contenedor: el contenedor solo necesita el token interno, no los secretos de la base de datos ni `JWT_SECRET`.

4. Desde la raíz del proyecto, construye e inicia el motor:

```powershell
docker compose -f .\compose.apertium.yaml up -d --build
```

La primera construcción descarga y compila los datos lingüísticos, por lo que puede tardar y requiere conexión a Internet. Las siguientes ejecuciones reutilizan la imagen construida.

5. Comprueba que el contenedor esté saludable:

```powershell
docker compose -f .\compose.apertium.yaml ps
Invoke-RestMethod http://127.0.0.1:2737/health
```

La respuesta correcta incluye `status: ok` y `pair: spa-quz`.

6. Inicia NestJS normalmente:

```powershell
Set-Location .\backend
npm run start:dev
```

La API de Wydovibe conserva el mismo endpoint que consume Astro:

`POST /api/traduccion/quechua`

Cuerpo:

```json
{
  "textos": ["Buenos días", "Gracias por tu ayuda"]
}
```

Respuesta:

```json
{
  "traducciones": ["...", "..."],
  "omitidas": [1]
}
```

El backend adapta la solicitud al servicio privado Apertium y devuelve `traducciones` junto con `omitidas` (índices que no se pudieron traducir de forma fiable). El servicio del frontend expone `traducciones` y `exitosas` para que la interfaz no muestre salidas defectuosas.

## Catálogo JSON y prioridad de traducción

La versión incluida en esta entrega contiene **114 términos y 94 frases (208 entradas)**: 102 registradas como documentadas en sus fuentes, 58 heredadas del glosario base pendientes de validación y 48 adaptaciones de interfaz pendientes de validación. Estas cifras describen el catálogo disponible, no una cobertura total de todos los textos de la aplicación. Los textos que aún no tengan equivalencia exacta siguen la ruta de respaldo o permanecen en español.

El orden de resolución es:

1. Frase completa exacta en `frases`.
2. Término aislado exacto en `terminos`.
3. Apertium (`spa-quz`) como respaldo, solo si el servicio responde.
4. Si no existe una salida fiable, se conserva el texto español.

No se reconstruyen frases libres reemplazando cada palabra del texto. El quechua es aglutinante: los sufijos de posesión, caso, número y persona modifican la forma de las palabras y la estructura de la oración. La sustitución aislada puede producir frases incorrectas.

Cada entrada mantiene `estado`, `fuente`, `nota` y `autoTraducir`. Los estados `documentado`, `base_por_validar` y `adaptacion_por_validar` permiten distinguir la referencia léxica, el glosario heredado y las propuestas propias de la interfaz. La pantalla del diccionario muestra esa condición. Para añadir una entrada, agrega una frase completa o un término independiente al JSON, con una traducción revisada, categoría, fuente y nota. Evita marcar una propuesta como documentada sin una fuente que la respalde.

La base de referencia incluye el *Yachachinapaq simikuna – Vocabulario pedagógico quechua sureño* del Ministerio de Educación (2021) y el *Urin qichwa qillqay – Manual de escritura quechua sureño* (2021). El vocabulario sureño contempla usos de las variantes Chanka y Collao; por ello, no toda equivalencia debe presentarse como exclusiva del Cusco. Las adaptaciones de interfaz y el glosario heredado requieren revisión con hablantes de Cusco-Collao.

## Seguridad y privacidad

- El servicio de traducción publica su puerto únicamente en `127.0.0.1:2737`; no queda expuesto a otras máquinas de la red local por defecto.
- NestJS y el contenedor comparten `APERTIUM_SERVICE_TOKEN`. El microservicio rechaza solicitudes sin ese token.
- La traducción global procesa etiquetas y textos de interfaz, no el contenido de conversaciones, canales, publicaciones, perfiles ni datos personales marcados con `data-user-content`, `data-private-content` o `data-no-translate`. En notificaciones, los controles y estados genéricos se pueden traducir, mientras que el título, el cuerpo y la fecha dinámica de cada notificación quedan protegidos.
- Los campos de texto editables no se recorren para traducción global. El usuario puede utilizar el traductor del diccionario de forma explícita para enviar una frase al motor local.
- La caché de resultados automáticos vive solo en memoria y no persiste texto arbitrario en `localStorage`. La preferencia de idioma (`es`/`quz`) sí se guarda en `localStorage` para mantenerla al navegar; no almacena los textos traducidos.
- NestJS conserva el límite de 40 solicitudes por IP y ventana de 60 segundos en MySQL. La dirección IP se representa mediante HMAC-SHA-256 con `JWT_SECRET`, no se guarda en claro.
- El servicio no registra los textos recibidos ni las traducciones en sus logs.

No se necesita ninguna variable `GOOGLE_TRANSLATE_API_KEY`. Puedes eliminar esa variable obsoleta de `backend/.env` si la habías agregado anteriormente.

## Administración del contenedor

Desde la raíz del proyecto:

```powershell
# Estado del motor
docker compose -f .\compose.apertium.yaml ps

# Ver errores de construcción o ejecución
docker compose -f .\compose.apertium.yaml logs --tail 100 apertium

# Detener el motor
docker compose -f .\compose.apertium.yaml down

# Volver a construir cuando se actualicen los datos lingüísticos
docker compose -f .\compose.apertium.yaml build --no-cache apertium
docker compose -f .\compose.apertium.yaml up -d apertium
```

## Calidad lingüística y alcance

Apertium es un sistema de traducción automática basado en reglas. El identificador `quz` corresponde al quechua cusqueño en el conjunto de lenguas de Apertium y el modo `spa-quz` es la dirección español → quechua. El par está en desarrollo (`apertium-nursery`) y no debe considerarse un traductor perfecto ni una validación de que cada expresión se ajusta a todas las comunidades del Cusco. Algunos nombres propios, términos recientes, modismos o frases complejas pueden quedar sin traducir o producir resultados aproximados.

La traducción está destinada a facilitar la comprensión de la interfaz. Revisa con una persona hablante de la variedad local el vocabulario importante y todo contenido institucional, académico, legal o sensible antes de utilizarlo formalmente. El motor actual traduce textos de interfaz; no traduce automáticamente mensajes de otras personas.

## Licencia

Apertium y el par lingüístico `apertium-quz-spa` se distribuyen bajo licencias de software libre indicadas en sus repositorios (el par identifica GPL-3.0). Si redistribuyes la imagen/servicio de traducción o publicas una versión modificada, conserva avisos de licencia y cumple las obligaciones de distribución correspondientes.

## Fuentes del motor

- [Repositorio apertium-quz-spa (Cusco Quechua ↔ Spanish)](https://github.com/apertium/apertium-quz-spa)
- [Apertium-get: descarga y compilación de pares y dependencias](https://github.com/apertium/apertium-get)
- [Instalación de Apertium desde paquetes y repositorios](https://wiki.apertium.org/wiki/Install_Apertium_core_using_packaging)


Como ejemplo de trazabilidad léxica, la entrada `reunión` utiliza `huñunakuy`, registrada en el vocabulario pedagógico quechua sureño del MINEDU. La frase `Nueva reunión` se registra como adaptación composicional (`Musuq huñunakuy`) y queda pendiente de validación local; no se etiqueta como frase documentada.
