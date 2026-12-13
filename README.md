# Panel de Cansi

Herramienta gratuita de análisis de YouTube que corre en el navegador. Con ella podés:

- **Buscar temas**: ver qué videos funcionan, el puntaje de oportunidad del tema (0 a 100), los outliers (videos con más vistas que suscriptores tiene su canal) y las palabras relacionadas.
- **Analizar cualquier video**: estadísticas, comparación contra su canal, tags copiables y puntaje SEO con checklist.
- **Analizar cualquier canal**: ritmo de subida, outliers, mejores videos, y qué días, horarios y duraciones le rinden.
- **Seguir a tu competencia**: hasta 10 canales, con tabla comparativa, feed de sus últimos videos y sus outliers.
- **Ver tendencias**: lo más popular por país y categoría, y lo más visto de la semana en tu nicho.
- **Guardar** videos, canales, temas e ideas con notas.
- **Pedirle ideas a la IA** (Gemini) en cada sección.

No tiene servidor: es una página estática en GitHub Pages. **Tus claves y tus datos quedan solo en tu navegador** (`localStorage`) y nunca se suben al repositorio. Sin claves, el panel muestra datos de ejemplo.

Página publicada: <https://cansi-yt.github.io/panel-de-cansi/>

---

## 1. Clave de API de YouTube (gratis)

1. Entrá a <https://console.cloud.google.com/> y creá un proyecto, o usá el que ya tenés.
2. Andá a **APIs y servicios → Biblioteca**, buscá **YouTube Data API v3** y tocá **Habilitar**.
3. Andá a **APIs y servicios → Credenciales → Crear credenciales → Clave de API**. Copiala: empieza con `AIza…`.
4. Tocá **Editar clave de API** y restringila. Con eso, aunque alguien la vea, no la puede usar en otro lado:
   - **Restricciones de la aplicación → Sitios web (referencias HTTP)**. Agregá estas dos:
     - `https://cansi-yt.github.io/*`
     - `http://localhost:8000/*`
   - **Restricciones de API → Restringir clave** y elegí solo **YouTube Data API v3**.
   - Guardá. Los cambios pueden tardar unos minutos en aplicarse.

Esta clave solo lee datos **públicos**: vistas, likes, comentarios, duración, fechas, tags, categoría y suscriptores. No da acceso a tu cuenta, así que no muestra CTR, retención ni impresiones.

## 2. Clave de Gemini (gratis, opcional)

1. Entrá a <https://aistudio.google.com/apikey> y tocá **Crear clave de API**.
2. Copiala.

El modelo por defecto es `gemini-flash-latest`, que siempre apunta al modelo Flash más nuevo con plan gratis. Lo podés cambiar en Ajustes.

> En el plan gratis, Google puede usar lo que le mandás para mejorar sus productos. Si no querés eso, activá la facturación en AI Studio.

## 3. Cargarlas en el panel

1. Abrí el panel y tocá el engranaje (**Ajustes**).
2. Pegá la clave de YouTube y tocá **Probar** (gasta 1 unidad). Hacé lo mismo con la de Gemini.
3. Tocá **Guardar claves**.
4. Opcional: completá la **Ficha de tu canal** (nicho, audiencia, pilares). La IA la usa para adaptar las recomendaciones a vos.

## 4. Usarlo en tu compu

Necesitás un servidor local, porque abrir el `index.html` con doble clic no funciona. Elegí una opción:

- **Sin instalar nada (Windows):** en la carpeta del proyecto, click derecho en `servir.ps1` → **Ejecutar con PowerShell**. También podés correr en una terminal:
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\servir.ps1
  ```
- **Con Python:** `python -m http.server 8000`
- **Con VS Code:** la extensión **Live Server**. Usa otro puerto, normalmente `http://127.0.0.1:5500`, así que agregá `http://127.0.0.1:5500/*` a las referencias HTTP de tu clave.

Después entrá a <http://localhost:8000>.

## 5. Cupo gratis: cuánto gasta cada cosa

YouTube da **10.000 unidades por día** por proyecto. El cupo se renueva a la medianoche, hora del Pacífico (04:00 o 05:00 en Argentina). En **Ajustes** ves cuánto usaste hoy.

| Función | Unidades | Detalle |
| --- | --- | --- |
| Buscar un tema | ≈ 102 | `search.list` (100) + `videos.list` (1) + `channels.list` (1) |
| Tendencias de tu nicho | ≈ 102 | Es una búsqueda de los últimos 7 días |
| Análisis de video | ≈ 4 | Video, su canal y sus últimos 50 videos (para la mediana) |
| Canal | ≈ 3 | `channels.list` + `playlistItems.list` + `videos.list` |
| Competencia | ≈ 1 + 2 por canal | Con 10 competidores, unas 21 |
| Tendencias del país | 1 | `videos.list` con `chart=mostPopular` |
| Agregar un competidor | 1 | Si es un link `/c/…` viejo, 100 (necesita una búsqueda) |
| Probar la clave | 1 | |

Unas **90 búsquedas de tema por día** y todo lo demás casi sin límite.

**Caché:** las búsquedas y los canales se guardan 6 horas y las tendencias 1 hora, así que repetir una consulta no gasta cupo. Cada sección tiene la opción **Actualizar** en el menú `···` para forzar datos nuevos.

## 6. Copias de seguridad

En **Ajustes** (o en **Guardados**):

- **Descargar copia** baja un `.json` con tus guardados, competidores, búsquedas recientes, ficha y respuestas de la IA. **No incluye tus claves.**
- **Restaurar copia** lo vuelve a cargar, en este navegador o en otro. También acepta copias de la primera versión del panel.

Si borrás los datos del navegador, se pierde todo lo que no tenga copia.

## 7. Cómo se calculan los puntajes

- **Outlier** = vistas del video ÷ suscriptores del canal. Verde fuerte desde 3×, verde desde 1×.
- **Puntaje del tema** (0–100): combina la demanda (vistas medianas de los resultados), la competencia (suscriptores medianos de los canales que aparecen), cuántos canales grandes (+1 M) hay y cuántos videos superan los suscriptores de su canal. Desde 65 es **Alta oportunidad**, desde 40 **Media**, y abajo de 40 **Saturado**.
- **Puntaje SEO** (0–100): largo del título, palabra clave en título, descripción y tags, cantidad de tags, largo de la descripción, capítulos, hashtags y links.
- **Outlier de canal**: un video que supera 2× la mediana de vistas de los últimos 50 videos de su canal.
- **Shorts**: videos de hasta 3 minutos, que es el límite actual de YouTube.

---

### Estructura

```
index.html          Estructura de la página
styles.css          Diseño (tema oscuro)
js/app.js           Arranque y navegación
js/store.js         Guardado, caché, cupo y copias
js/yt.js            YouTube Data API v3
js/gemini.js        IA (Gemini)
js/data.js          Arma los datos de cada sección (o los de ejemplo)
js/analisis.js      Puntajes, outliers, SEO y patrones
js/ui.js            Componentes y gráficos
js/demo.js          Datos de ejemplo
js/vistas/*.js      Una sección por archivo
servir.ps1          Servidor local para Windows
```

Sin frameworks ni dependencias: HTML, CSS y JavaScript. Solo se cargan de afuera la fuente Inter (Google Fonts), las miniaturas de YouTube y el reproductor de `youtube-nocookie.com`.
