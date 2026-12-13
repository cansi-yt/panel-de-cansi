# Panel de Cansi

Tu estratega de YouTube en una página web. El panel:

- **Mide** los datos de tu canal en vivo, video por video.
- **Analiza** cada video contra el promedio de tu canal y te dice qué tocar primero.
- **Recomienda** con IA títulos, miniatura, gancho, acciones y el próximo video a hacer.
- **Te ayuda a planificar** con un banco de ideas por etapas y una ficha de tu canal.

Es gratis y no tiene servidor: todo corre en tu navegador. Tus claves y tus datos quedan guardados solo en ese navegador (en `localStorage`) y nunca se suben al repositorio.

---

## 1. Google Cloud: acceso a YouTube (gratis, sin tarjeta)

1. Entrá a <https://console.cloud.google.com/> con la cuenta de Google de tu canal.
2. Arriba, en el selector de proyectos, tocá **Proyecto nuevo**. Ponele un nombre (por ejemplo, `panel-de-cansi`) y crealo.
3. Andá a **APIs y servicios → Biblioteca** y activá estas dos APIs:
   - **YouTube Data API v3**
   - **YouTube Analytics API**
4. Andá a **APIs y servicios → Pantalla de consentimiento de OAuth** (en algunas cuentas figura como **Google Auth Platform**):
   - Tipo de usuario: **Externo**.
   - Completá el nombre de la app y tu email de contacto.
   - En **Usuarios de prueba** (o **Público → Usuarios de prueba**), agregá **tu propio email**, el de la cuenta del canal.
5. Andá a **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**:
   - Tipo de aplicación: **Aplicación web**.
   - En **Orígenes autorizados de JavaScript**, agregá estos dos:
     - `https://<tu-usuario>.github.io` (sin la carpeta del repo al final)
     - `http://localhost:8000`
   - No hace falta completar los URI de redireccionamiento.
6. Copiá el **ID de cliente**. Termina en `.apps.googleusercontent.com`.

> La primera vez que conectes, Google te va a mostrar el aviso **"Google no verificó esta app"**. Es normal: la app es tuya y está en modo de prueba. Tocá **Continuar** y aceptá los permisos de lectura.

## 2. Gemini: la IA (gratis)

1. Entrá a <https://aistudio.google.com/apikey> y tocá **Crear clave de API**.
2. Copiá la clave (empieza con `AIza…`).

> En el plan gratis, Google puede usar lo que le mandás (los datos de tus videos, tu ficha y tus ideas) para mejorar sus productos. Si no querés eso, activá la facturación en AI Studio y pasás al plan pago, que no lo hace.

El modelo por defecto es `gemini-flash-latest`, que siempre apunta al modelo Flash más nuevo con plan gratis. Lo podés cambiar en Ajustes.

## 3. Conectar

1. Abrí el panel y tocá el botón de **Ajustes** (el engranaje).
2. Pegá el **ID de cliente OAuth** y la **clave de Gemini**. Tocá **Guardar ajustes**.
3. Tocá **Conectar YouTube**, elegí la cuenta de tu canal y aceptá los permisos.

Listo: el panel trae tus últimos 50 videos. Mientras la sesión siga activa y la pestaña esté abierta, los datos se actualizan solos cada 15 minutos. La sesión de Google dura alrededor de una hora; cuando vence, tocá **Actualizar** y volvé a entrar.

## 4. Usarlo en tu compu

Abrí una terminal en la carpeta del proyecto y corré:

```bash
python -m http.server 8000
```

Después entrá a <http://localhost:8000>.

Si no tenés Python, usá la extensión **Live Server** de VS Code: click derecho sobre `index.html` → **Open with Live Server**. Live Server usa otro puerto (normalmente `http://127.0.0.1:5500`), así que agregá ese origen exacto a los **orígenes autorizados de JavaScript** del paso 1.

> Abrir `index.html` con doble clic (`file://`) no sirve: Google no permite iniciar sesión desde un archivo local.

## 5. Qué mide y cómo cuidar tus datos

**Métricas por video**, para el período que elijas (28, 90 o 365 días):

| Métrica | De dónde sale |
| --- | --- |
| Vistas, horas vistas, duración media vista, retención (% visto) | YouTube Analytics |
| Suscriptores ganados, likes, comentarios | YouTube Analytics |
| Impresiones y CTR de la miniatura | YouTube Analytics (si está disponible para tu cuenta; si no, el panel muestra "—" y sigue) |
| Título, fecha de publicación, vistas totales y suscriptores del canal | YouTube Data API |

**Cupo gratis.** La YouTube Data API da 10.000 unidades por día, y cada actualización del panel usa unas 3. Si alguna vez se agota, se renueva a la medianoche, hora del Pacífico. Gemini, en el plan gratis, tiene un límite de pedidos por minuto y por día: si lo pasás, esperá un minuto y probá de nuevo.

**Copias de seguridad.** En **Ajustes → Copia de seguridad**:

- **Descargar copia** baja un archivo `.json` con tu ficha, tus ideas, las recomendaciones y la estrategia. No incluye tus claves.
- **Restaurar copia** carga ese archivo, en este navegador o en otro.

Hacé una copia cada tanto: si borrás los datos del navegador, se pierde lo que no tenga copia.

---

### Estructura del proyecto

- `index.html`: estructura de la página.
- `styles.css`: diseño, con modo claro y oscuro automáticos.
- `app.js`: toda la lógica (YouTube, análisis, IA, ideas, guardado).
- `.nojekyll`: para que GitHub Pages sirva los archivos tal cual.
