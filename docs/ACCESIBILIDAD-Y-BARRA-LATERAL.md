# Barra lateral de herramientas, accesibilidad y apoyo lingüístico

## Ubicación y comportamiento

La barra de herramientas está integrada en el componente `Frontend/src/components/common/GlobalAssist.astro`, montado desde `Frontend/src/layouts/Layout.astro`. Por ello aparece en todas las rutas que usan el layout base: Inicio, Login, Registro, todas las pantallas autenticadas, sala Meet y la página de prueba multimodal. En escritorio se mantiene fija en el borde derecho, en formato vertical compacto. En pantallas estrechas se transforma en un dock fijo de tres filas y cuatro columnas en la parte inferior; así todos los controles quedan visibles sin desplazamiento lateral.

Controles disponibles:

- Tema claro/oscuro y contraste alto independiente, ambos persistentes en el navegador.
- Sugerencias de búsquedas y datos de formularios seleccionados.
- Dictado por voz en el campo de texto, búsqueda, correo o área de texto que se haya enfocado previamente; los campos de contraseña quedan excluidos.
- Dictado por voz en español de Perú.
- Traducción de la interfaz completa al quechua mediante el motor local Apertium (español → quechua cusqueño), y un diccionario de consulta independiente. La traducción global no incluye mensajes de usuarios ni contenido privado.
- Sonidos y vibración multimodales.
- Lectura hablada opcional de los avisos del sistema.
- Ayuda de atajos de teclado disponible desde la barra lateral.

## Dictado y teclado

El dictado requiere un navegador compatible con `SpeechRecognition` o `webkitSpeechRecognition`, permiso explícito del micrófono y, normalmente, conexión al servicio de reconocimiento del navegador. La compatibilidad y los idiomas disponibles dependen del navegador, sistema operativo y proveedor de reconocimiento.

El dictado utiliza `es-PE` y depende del navegador y del permiso del micrófono. Ya no existe una opción de dictado en quechua: el botón Quechua traduce la interfaz, no la voz. `Alt + Shift + V` inicia/detiene el dictado; `Alt + Shift + C` alterna contraste alto; `Alt + Shift + T` cambia el tema; `Alt + Shift + Q` activa/desactiva la traducción de la interfaz; `Alt + Shift + D` abre el diccionario y `Alt + Shift + K` muestra esta ayuda. Los atajos que modifican herramientas no se ejecutan mientras se escribe en un campo. `Escape` detiene el dictado o cierra un diálogo abierto.

## Privacidad de la traducción

La traducción global se limita a texto de interfaz. Los contenedores de conversaciones, canales, notificaciones, perfiles, contactos y participantes se marcan con `data-user-content` o `data-private-content`, y el recorrido de traducción los excluye junto con cualquier elemento `data-no-translate`. No se traducen automáticamente mensajes escritos por usuarios. La caché de traducción vive en memoria durante la vista actual y no persiste textos en `localStorage`; el código retira la clave de caché persistente de la versión anterior. El endpoint backend utiliza un contador distribuido por IP con hash HMAC y requiere la tabla descrita en `docs/SQL-CORRECCIONES-INTEGRIDAD.sql`.


## Sugerencias previas y privacidad

Las sugerencias utilizan el elemento `datalist` del navegador y guardan hasta seis valores recientes por campo en `localStorage` del dispositivo. Están habilitadas inicialmente para búsquedas y para campos seleccionados de nombres/usuarios (perfil, registro, grupo y reunión). No se guardan contraseñas, correos, mensajes, contenido de áreas de texto, archivos ni credenciales de integración. Los datos no se envían al servidor ni se sincronizan entre dispositivos. El usuario puede desactivar las sugerencias desde la barra lateral; los valores guardados permanecen localmente hasta que se borre el almacenamiento del navegador.

## Respuesta a acciones y errores

Los avisos existentes conservan su firma visual y se integran con la lectura hablada cuando está activada. Los errores permanecen más tiempo, tienen un borde rojo más visible y ofrecen `Ver error` cuando se identifica un campo o aviso asociado. La validación nativa desplaza el campo inválido hacia el centro de la vista y le marca `aria-invalid`; al corregirlo, esa marca se retira. Las confirmaciones de acciones peligrosas enfocan primero el botón de cancelar para evitar una aceptación accidental; al cancelar, el sistema emite una firma táctil/sonora de cancelación si esas preferencias están activadas.

Las preferencias de sonido, vibración y respuestas habladas se guardan localmente. El sonido y la vibración siguen utilizando el servicio multimodal existente; la lectura hablada es opcional y viene desactivada por defecto.

## Diccionario de quechua

El diccionario incluido es un repertorio inicial. La herramienta de traducción local reconoce frases y palabras concretas del vocabulario incorporado; las palabras desconocidas se muestran entre corchetes para no fingir que fueron traducidas. No realiza traducción automática general, no conjuga verbos ni garantiza el orden gramatical de frases libres. Las formas pueden variar entre el quechua Chanka y el Collao y también localmente. Antes de emplearlas en contextos formales o institucionales, deben revisarse con hablantes de la variedad del público destinatario.

Referencias de vocabulario consultadas:

1. Universidad Nacional de San Cristóbal de Huamanga (2025), *Terminología en Quechua y Castellano para la farmacoterapia comunitaria y hospitalaria*, en especial el glosario español-quechua, pp. 163–165: https://oficinas.unsch.edu.pe/vri/wp-content/uploads/2025/04/Terminologia_en_Quechua2.pdf
2. Ministerio de Educación, *Guía del Educador Tradicional 1ro Básico Qhishwa Simi*, vocabulario y saludos: https://peib.mineduc.cl/wp-content/uploads/2016/06/Guia-Del-Educador-Tradicional-1ro-Basico-Qhishwa-Simi.pdf
3. Ministerio de Cultura del Perú, Base de Datos de Pueblos Indígenas u Originarios, ficha de lengua Quechua y distribución de variedades: https://bdpi.cultura.gob.pe/lenguas/quechua

## Componentes modificados

- `Frontend/src/components/common/GlobalAssist.astro`: barra fija, tema, contraste alto, dictado, idioma, sugerencias, diccionario/traductor local, atajos, accesos de voz/sonido/vibración y navegación por errores en todas las rutas.
- `Frontend/src/layouts/Layout.astro`: montaje global de las herramientas para vistas públicas y autenticadas.
- `Frontend/src/layouts/AppLayout.astro`: conserva solo el guard de autenticación y funciones propias de la sesión.
- `Frontend/src/styles/global.css`: diseño del rail/dock, modo de contraste alto, panel del diccionario/traductor, ayuda de atajos y avisos.
- `Frontend/src/services/quechua-dictionary.ts`: vocabulario local y búsqueda.
- `Frontend/src/services/multimodal-feedback.service.ts`: preferencia opcional de respuestas habladas.
- `Frontend/src/services/ui-feedback.service.ts`: avisos más visibles, duraderos y con acceso al error asociado.
- `Frontend/src/pages/app/perfil/index.astro`, `mensajes/index.astro` y `meet/index.astro`: campos seleccionados con sugerencias de valores previos.
