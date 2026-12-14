# YouTube Strategy Hub

Tu panel de análisis de YouTube con **datos de vidIQ**: buscá cualquier tema, analizá videos y canales, seguí a tu competencia, mirá las tendencias y armá miniaturas con más chances de clic.

No usa IA ni claves de Google. Los datos salen de tu cuenta de vidIQ a través de su servidor MCP (`https://mcp.vidiq.com/mcp`). Tu clave de vidIQ queda solo en el archivo `.env` de tu compu: nunca llega al navegador ni a GitHub.

---

## Cómo usarlo (Windows)

1. Instalá **Node.js** (versión LTS) desde <https://nodejs.org>. Es una sola vez.
2. Generá tu **clave de API de vidIQ** en <https://app.vidiq.com> → **Account Settings → MCP**.
3. En esta carpeta, hacé **doble clic en `iniciar.bat`**.
   - La primera vez te pide la clave y la guarda en `.env`.
   - Se abre <http://localhost:3000> con tus datos reales.
4. Dejá abierta la ventana negra mientras uses el panel. Para cerrarlo, cerrá esa ventana.

¿Querés cambiar la clave? Borrá el archivo `.env` y volvé a abrir `iniciar.bat`, o editalo con el Bloc de notas (`VIDIQ_API_KEY=tu_clave`).

> La versión publicada en GitHub Pages (`cansi-yt.github.io/panel-de-cansi`) solo muestra **datos de ejemplo**: GitHub Pages no puede guardar tu clave de forma segura ni hablar con vidIQ. Para datos reales, usá `iniciar.bat`.

## Secciones

| Sección | Qué hace | Créditos de vidIQ |
| --- | --- | --- |
| **Inicio** | Lo que más rápido crece hoy, tus competidores y tus búsquedas | 5 (+5 por competidor) |
| **Buscar tema** | Volumen y competencia de la palabra clave, palabras relacionadas y videos outlier del tema | 10 |
| **Video** | Estadísticas, outlier contra su canal, tags, puntaje SEO y **análisis profundo** (ver abajo) | 10 + opcionales |
| **Miniaturas** | Galería de outliers/tendencias/competencia, patrones de color, miniaturas parecidas, cambios que funcionaron, puntaje de vidIQ y simulador para probar la tuya | 5 por consulta |
| **Canal** | Ficha, últimos videos, outliers, mejor día y horario, **tu último video contra los anteriores**, **relanzar videos** y **comparar con un competidor** | 10 + opcionales |
| **Competencia** | Hasta 10 canales, sus últimos videos y sus outliers; botón «Comparar con mi canal» | 5 por canal |
| **Tendencias** | Lo que más rápido suma vistas por país y tema, y tendencias de tu nicho | 5 |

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

**Caché:** el servidor guarda las respuestas (búsquedas, canales y videos de 12 a 24 h; tendencias 1 h) en `server/cache.json`. Repetir una consulta no gasta créditos. En **Ajustes** ves los créditos que te quedan.

**Probar mi miniatura** (en Miniaturas) funciona 100 % en tu navegador: tu imagen no se sube a ningún lado.

## Para usuarios avanzados

- Sin `iniciar.bat`: `node server/server.js` y abrí <http://localhost:3000>.
- Opciones en `.env`: `PORT=3001`, `VIDIQ_MCP_URL=…`, `VIDIQ_AUTH_HEADER=…` (si vidIQ te indica un encabezado distinto de `Authorization: Bearer`).
- El servidor solo permite herramientas de **lectura** de vidIQ (nada que publique, edite o suba).
- `GET /api/tools/schema/<herramienta>` devuelve los parámetros que acepta cada herramienta (no gasta créditos). El panel lo usa para mandar solo parámetros válidos, y la primera vez que usa cada herramienta muestra la respuesta cruda en la consola (F12).
- Modo de prueba sin gastar: `VIDIQ_OFFLINE=1` en `.env` hace que el servidor responda solo desde la caché.

## Estructura

- `iniciar.bat`: arranca todo con doble clic.
- `server/server.js`: servidor local sin dependencias. Sirve la página y hace de puente con vidIQ.
- `index.html`, `styles.css`: página y diseño (tema oscuro).
- `js/vidiq.js`: llamadas a vidIQ y normalización de datos.
- `js/diagnostico.js`: reglas y puntajes del análisis profundo (funciones puras, con cada umbral comentado).
- `js/data.js`: arma los datos de cada sección (o datos de ejemplo sin conexión).
- `js/vistas/*.js`: una pantalla por sección.
- `.env`: tu clave (no se sube a GitHub).
