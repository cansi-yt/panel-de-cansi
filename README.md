# YouTube Strategy Hub

Tu panel de análisis de YouTube: buscá cualquier tema, analizá videos y canales, seguí a tu competencia, mirá las tendencias y armá miniaturas con más chances de clic.

Funciona en **modo híbrido**:

- **YouTube Data API v3 (gratis):** canales, videos, búsquedas, tendencias y comentarios. Tiene un cupo de 10.000 unidades por día.
- **vidIQ (créditos de tu plan):** lo que YouTube no da, como volumen y competencia de palabras clave, outliers de vidIQ, miniaturas parecidas, cambios que funcionaron, puntajes de miniatura y título, y títulos sugeridos. Siempre va detrás de un botón que dice cuánto gasta.

Si no cargás la clave de YouTube, todo sale de vidIQ como antes. Las dos claves quedan solo en el archivo `.env` de tu compu: nunca llegan al navegador ni a GitHub.

---

## Cómo usarlo (Windows)

1. Instalá **Node.js** (versión LTS) desde <https://nodejs.org>. Es una sola vez.
2. Generá tu **clave de API de vidIQ** en <https://app.vidiq.com> → **Account Settings → MCP**.
3. En esta carpeta, hacé **doble clic en `iniciar.bat`**.
   - La primera vez te pide la clave y la guarda en `.env`.
   - Se abre <http://localhost:3000> con tus datos reales.
4. Dejá abierta la ventana negra mientras uses el panel. Para cerrarlo, cerrá esa ventana.

¿Querés cambiar la clave? Borrá el archivo `.env` y volvé a abrir `iniciar.bat`, o editalo con el Bloc de notas (`VIDIQ_API_KEY=tu_clave`).

## Claves

El archivo `.env` (en la carpeta del panel, nunca se sube a GitHub) tiene una clave por línea, sin espacios ni comillas:

```
VIDIQ_API_KEY=tu_clave_de_vidiq
YT_API_KEY=tu_clave_de_youtube
```

**Clave de YouTube (opcional, gratis):**

1. Entrá a <https://console.cloud.google.com>, creá un proyecto y habilitá la **YouTube Data API v3**.
2. Andá a **APIs y servicios → Credenciales → Crear credenciales → Clave de API**.
3. En la clave, elegí **Restringir clave → YouTube Data API v3** y guardá.
4. Agregá la línea `YT_API_KEY=…` en `.env` y volvé a abrir `iniciar.bat`.

En **Ajustes → Conexión con YouTube** ves si quedó conectada y cuánto cupo usaste hoy. El cupo se renueva a la medianoche hora del Pacífico.

Para probar la conexión con vidIQ sin abrir el panel: `node server/server.js --test`.

> La versión publicada en GitHub Pages (`cansi-yt.github.io/panel-de-cansi`) solo muestra **datos de ejemplo**: GitHub Pages no puede guardar tu clave de forma segura ni hablar con vidIQ. Para datos reales, usá `iniciar.bat`.

## Secciones

Cada tarjeta muestra de dónde salen sus datos: **«YouTube · gratis»**, **«vidIQ · X créditos»** o **«desde caché»**.

| Sección | Qué hace | Con YouTube (unidades) | Solo vidIQ (créditos) |
| --- | --- | --- | --- |
| **Inicio** | Tendencias de hoy, tus competidores y tus búsquedas | 1 (+2 por competidor) | 5 (+5 por competidor) |
| **Buscar tema** | Videos del tema, puntaje del tema y palabras relacionadas | 102 | 5 |
| ↳ opcional | Palabras clave y outliers de vidIQ | — | 5 cada uno |
| **Video** | Estadísticas, mediana del canal, tags, SEO, comentarios y **análisis profundo** | 5 | 10 (+5 comentarios) |
| **Miniaturas** | Galería, patrones de color y simulador | igual que la fuente de la galería | 5 por consulta |
| ↳ opcional | Parecidas, cambios que funcionaron, puntaje | — | 5 cada uno |
| **Canal** | Ficha, últimos 50 videos, patrones, tu último video, relanzar y comparar | 3 (+3 el canal a comparar) | 10 (+10) |
| **Competencia** | Hasta 10 canales, sus últimos videos y sus outliers | 1 + 2 por canal | 5 por canal |
| **Tendencias** | Lo más popular del país (categorías reales de YouTube) y de tu nicho | 1 · nicho 102 | 5 · nicho 5 |

Todo queda en caché en `server/cache.json`: YouTube 6 a 12 h (tendencias 1 h, categorías 7 días) y vidIQ 12 a 24 h. Repetir una consulta no gasta.

## Análisis profundo

Por defecto todo se calcula **gratis** con los datos que ya se cargaron (reglas en `js/diagnostico.js`). Lo que usa vidIQ va detrás de un botón que dice cuántos créditos gasta, y si la respuesta ya está en caché aparece sola con «Desde caché (0 créditos)».

**En Video**

| Tarjeta | Gratis | Opcional con vidIQ |
| --- | --- | --- |
| **Diagnóstico** | Veredicto 0–100 (rendimiento, velocidad y engagement contra el canal), causas con evidencia y prioridad, y las 5 acciones de mayor impacto. Los videos de menos de 72 h no se penalizan. | Competencia de la palabra clave (5) |
| **Títulos mejores** | 10 títulos con plantillas y puntaje local | Títulos de vidIQ + puntaje del actual (10), puntuar uno (5) |
| **Hashtags y tags** | 3 hashtags, 10–15 tags y descripción sugerida | Ordenar por volumen y competencia (5) |
| **Miniatura recomendada** | Tipo, texto, paleta, composición, boceto y colores de tu miniatura | Outliers del tema (5), puntaje (5), parecidas (5), cambios que funcionaron (5) |
| **Comentarios** | — | Lee 100 comentarios y los separa en preguntas, quejas y elogios (5) |

**Análisis completo** carga todo lo opcional en orden (unos 25 créditos, menos lo que esté en caché) y antes de empezar te muestra el costo y los créditos que te quedan. **Copiar informe** arma un resumen en texto para pegar en tus notas.

**En Canal:** «Lo mejor de tu último video» (ideas para el próximo con vidIQ: 5), «Relanzar videos» con «Guardar para medir» (anota las vistas por hora de hoy para comparar a los 7 días) y «Comparar con un competidor» (si el otro canal no está en caché: 10).

**Caché:** el servidor guarda las respuestas en `server/cache.json` (ver arriba). En **Ajustes** ves los créditos de vidIQ que te quedan y el cupo de YouTube usado hoy.

**Probar mi miniatura** (en Miniaturas) funciona 100 % en tu navegador: tu imagen no se sube a ningún lado.

## Para usuarios avanzados

- Sin `iniciar.bat`: `node server/server.js` y abrí <http://localhost:3000>.
- Opciones en `.env`: `YT_API_KEY=…` (YouTube, opcional), `PORT=3001`, `VIDIQ_MCP_URL=…`, `VIDIQ_AUTH_HEADER=…` (si vidIQ te indica un encabezado distinto de `Authorization: Bearer`).
- El servidor solo permite herramientas de **lectura** de vidIQ (nada que publique, edite o suba).
- `GET /api/tools/schema/<herramienta>` devuelve los parámetros que acepta cada herramienta (no gasta créditos). El panel lo usa para mandar solo parámetros válidos, y la primera vez que usa cada herramienta muestra la respuesta cruda en la consola (F12).
- Modo de prueba sin gastar: `VIDIQ_OFFLINE=1` en `.env` hace que el servidor responda solo desde la caché.

## Estructura

- `iniciar.bat`: arranca todo con doble clic.
- `server/server.js`: servidor local sin dependencias. Sirve la página y hace de puente con vidIQ y con YouTube (`/api/yt/<endpoint>`, solo lectura: search, videos, channels, playlistItems, videoCategories y commentThreads).
- `js/yt.js`: cliente de YouTube (mismo formato de video y canal que vidIQ).
- `index.html`, `styles.css`: página y diseño (tema oscuro).
- `js/vidiq.js`: llamadas a vidIQ y normalización de datos.
- `js/diagnostico.js`: reglas y puntajes del análisis profundo (funciones puras, con cada umbral comentado).
- `js/data.js`: arma los datos de cada sección (o datos de ejemplo sin conexión).
- `js/vistas/*.js`: una pantalla por sección.
- `.env`: tu clave (no se sube a GitHub).
