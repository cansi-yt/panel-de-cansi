/* Panel de Cansi: toda la lógica de la app. Sin dependencias. */
(function () {
  "use strict";

  /* =========================================================
     Constantes
     ========================================================= */
  var STORE_KEY = "panel-de-cansi-v1";
  var DEFAULT_MODEL = "gemini-flash-latest";
  var SCOPES = "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly";
  var REFRESH_MS = 15 * 60 * 1000;
  var YT = "https://www.googleapis.com/youtube/v3/";
  var YTA = "https://youtubeanalytics.googleapis.com/v2/reports";
  var STAGES = ["Idea", "Guion", "Grabación", "Edición", "Programado", "Publicado"];
  var VIEWS = ["panel", "videos", "ideas", "canal"];
  var PRIORITY = ["poco_clic", "distribucion", "ganadora", "empaque", "convierte", "temprano", "retiene", "revisar"];

  /* =========================================================
     Estado y guardado
     ========================================================= */
  function defaults() {
    return {
      config: { clientId: "", geminiKey: "", model: DEFAULT_MODEL, period: 28 },
      ficha: { nombre: "", frecuencia: "", nicho: "", audiencia: "", propuesta: "", pilares: "", objetivos: "", savedAt: 0 },
      ideas: [],
      recs: {},
      strategy: null,
      videos: [],
      sync: null
    };
  }

  function loadState() {
    var base = defaults();
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return base;
      var s = JSON.parse(raw);
      if (!s || typeof s !== "object") return base;
      return {
        config: Object.assign(base.config, s.config || {}),
        ficha: Object.assign(base.ficha, s.ficha || {}),
        ideas: Array.isArray(s.ideas) ? s.ideas : [],
        recs: s.recs && typeof s.recs === "object" ? s.recs : {},
        strategy: s.strategy || null,
        videos: Array.isArray(s.videos) ? s.videos : [],
        sync: s.sync || null
      };
    } catch (e) {
      return base;
    }
  }

  var state = loadState();

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      toast("No se pudo guardar en este navegador (¿modo privado o sin espacio?).");
      return false;
    }
  }

  // El token vive solo en memoria.
  var auth = { token: null, expiresAt: 0 };
  var tokenClient = null;
  var tokenClientId = "";
  var pendingToken = null;
  var busy = { sync: false, strategy: false, rec: {}, idea: {} };

  /* =========================================================
     Utilidades
     ========================================================= */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  var nf0 = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nfc = new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 });

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function fmtInt(v) { return isNum(v) ? nf0.format(v) : "—"; }
  function fmtCompact(v) { return isNum(v) ? (Math.abs(v) < 10000 ? nf0.format(v) : nfc.format(v)) : "—"; }
  function fmtPct(v) { return isNum(v) ? nf1.format(v) + "%" : "—"; }
  function fmtRatio(v) { return isNum(v) ? nf1.format(v) + "×" : "—"; }
  function fmtDur(sec) {
    if (!isNum(sec)) return "—";
    sec = Math.round(sec);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var ss = (s < 10 ? "0" : "") + s;
    if (h) return h + ":" + (m < 10 ? "0" : "") + m + ":" + ss;
    return m + ":" + ss;
  }
  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d)) return "—";
    return d.toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" });
  }
  function ago(ts) {
    if (!ts) return "";
    var diff = Math.max(0, Date.now() - ts);
    var min = Math.round(diff / 60000);
    if (min < 1) return "hace instantes";
    if (min < 60) return "hace " + min + " min";
    var h = Math.round(min / 60);
    if (h < 24) return "hace " + h + " h";
    var d = Math.round(h / 24);
    if (d < 30) return "hace " + d + (d === 1 ? " día" : " días");
    var mo = Math.round(d / 30);
    if (mo < 12) return "hace " + mo + (mo === 1 ? " mes" : " meses");
    var y = Math.round(d / 365);
    return "hace " + y + (y === 1 ? " año" : " años");
  }
  function ymd(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function sum(arr, f) { return arr.reduce(function (a, x) { var v = f(x); return a + (isNum(v) ? v : 0); }, 0); }
  function mean(vals) { vals = vals.filter(isNum); return vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null; }
  function median(vals) {
    vals = vals.filter(isNum).sort(function (a, b) { return a - b; });
    if (!vals.length) return null;
    var mid = Math.floor(vals.length / 2);
    return vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
  }
  function list(arr) { return Array.isArray(arr) ? arr.filter(function (x) { return x != null && String(x).trim(); }) : []; }
  function pilares() {
    return String(state.ficha.pilares || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("is-on"); }, 3800);
  }

  function setLoading(btn, on, label) {
    if (!btn) return;
    btn.classList.toggle("is-loading", !!on);
    btn.disabled = !!on;
    btn.setAttribute("aria-busy", on ? "true" : "false");
    if (label) $(".btn-label", btn).textContent = label;
  }

  function showNotice(html, kind) {
    var el = $("#notice");
    if (!html) { el.hidden = true; el.innerHTML = ""; return; }
    el.className = "notice" + (kind === "info" ? " is-info" : "");
    el.innerHTML = html;
    el.hidden = false;
  }

  /* =========================================================
     Datos de ejemplo
     ========================================================= */
  function sampleVideos() {
    var day = 86400000, now = Date.now();
    function d(n) { return new Date(now - n * day).toISOString(); }
    return [
      { id: "demo-1", title: "Armé mi setup completo con menos de 300 dólares", published: d(5), views: 18450, watchMin: 61200, avd: 199, avp: 46.2, subs: 412, likes: 1320, comments: 214, impressions: 196000, ctr: 9.4, totalViews: 18450 },
      { id: "demo-2", title: "Lo que nadie te dice antes de empezar un canal", published: d(12), views: 6240, watchMin: 24900, avd: 239, avp: 51.8, subs: 96, likes: 540, comments: 88, impressions: 142000, ctr: 4.4, totalViews: 6240 },
      { id: "demo-3", title: "Probé editar 7 días solo con el celular", published: d(19), views: 9870, watchMin: 21400, avd: 130, avp: 31.5, subs: 120, likes: 760, comments: 97, impressions: 98000, ctr: 10.1, totalViews: 11020 },
      { id: "demo-4", title: "5 errores de iluminación que arruinan tus videos", published: d(26), views: 7310, watchMin: 23800, avd: 195, avp: 44.9, subs: 158, likes: 610, comments: 61, impressions: 104000, ctr: 7.0, totalViews: 9340 },
      { id: "demo-5", title: "Reaccionando a mis primeros videos (qué vergüenza)", published: d(33), views: 3920, watchMin: 8100, avd: 124, avp: 28.7, subs: 31, likes: 290, comments: 45, impressions: 81000, ctr: 4.8, totalViews: 8650 },
      { id: "demo-6", title: "Cómo grabo audio limpio en un cuarto sin tratar", published: d(40), views: 5150, watchMin: 19700, avd: 229, avp: 55.3, subs: 141, likes: 480, comments: 52, impressions: 72000, ctr: 7.2, totalViews: 12780 }
    ];
  }

  function isDemo() { return !state.videos.length; }
  function videos() { return isDemo() ? sampleVideos() : state.videos; }
  function findVideo(id) { return videos().filter(function (v) { return v.id === id; })[0] || null; }

  /* =========================================================
     Análisis
     ========================================================= */
  function stats(vs) {
    var active = vs.filter(function (v) { return v.views > 0; });
    var withCtr = active.filter(function (v) { return isNum(v.ctr); });
    var totViews = sum(active, function (v) { return v.views; });
    var totSubs = sum(active, function (v) { return v.subs; });
    var totMin = sum(active, function (v) { return v.watchMin; });
    var totImpr = sum(withCtr, function (v) { return v.impressions; });
    return {
      count: active.length,
      med: median(active.map(function (v) { return v.views; })),
      avg: {
        views: mean(active.map(function (v) { return v.views; })),
        ctr: mean(withCtr.map(function (v) { return v.ctr; })),
        avp: mean(active.map(function (v) { return v.avp; })),
        avd: mean(active.map(function (v) { return v.avd; })),
        subs: mean(active.map(function (v) { return v.subs; })),
        spv: totViews ? totSubs / totViews : null
      },
      totals: {
        views: totViews,
        hours: totMin / 60,
        subs: totSubs,
        ctr: totImpr ? sum(withCtr, function (v) { return v.impressions * v.ctr; }) / totImpr : mean(withCtr.map(function (v) { return v.ctr; })),
        avp: totViews ? sum(active, function (v) { return v.avp * v.views; }) / totViews : null,
        avd: totViews ? (totMin * 60) / totViews : null
      },
      hasCtr: withCtr.length > 0
    };
  }

  var DIAG = {
    poco_clic: { title: "Buen contenido, poco clic", text: "La gente que entra se queda, pero pocos tocan. Cambiá el título y la miniatura." },
    distribucion: { title: "Poca distribución para lo bueno que es", text: "Retiene muy bien y tiene pocas vistas. Renová el empaque y sacá shorts que lleven a este video." },
    ganadora: { title: "Fórmula ganadora", text: "Atrae y retiene arriba del promedio. Hacé una secuela o una variación." },
    empaque: { title: "El empaque promete más de lo que da", text: "Muchos clics y la gente se va. Revisá el gancho de los primeros 30 segundos." },
    convierte: { title: "Convierte en suscriptores", text: "Suma suscriptores mucho más que el resto. Fijalo en la página del canal y mandá tráfico desde otros videos." },
    temprano: { title: "Se van temprano", text: "La retención está bastante abajo del promedio. Acortá la intro y cumplí la promesa antes." },
    retiene: { title: "Retiene muy bien", text: "La retención está bien arriba del promedio. Tomalo como modelo de ritmo y estructura." },
    revisar: { title: "Tema o enfoque a revisar", text: "CTR y retención bajos a la vez. Repensá el tema o el ángulo antes de repetirlo." }
  };

  function diagnose(v, S) {
    var A = S.avg, out = [];
    if (!(v.views > 0)) return out;
    var hasCtr = isNum(v.ctr) && isNum(A.ctr) && A.ctr > 0;
    var hasAvp = isNum(v.avp) && isNum(A.avp) && A.avp > 0;
    if (hasCtr && hasAvp) {
      if (v.ctr < 0.85 * A.ctr && v.avp >= A.avp) out.push("poco_clic");
      if (v.ctr >= 1.1 * A.ctr && v.avp < 0.85 * A.avp) out.push("empaque");
      if (v.ctr >= A.ctr && v.avp >= A.avp) out.push("ganadora");
      if (v.ctr < 0.85 * A.ctr && v.avp < 0.85 * A.avp) out.push("revisar");
    } else if (hasAvp) {
      if (v.avp >= 1.1 * A.avp) out.push("retiene");
      if (v.avp < 0.85 * A.avp) out.push("temprano");
    }
    if (hasAvp && isNum(S.med) && v.avp >= 1.1 * A.avp && v.views < S.med) out.push("distribucion");
    if (isNum(A.spv) && A.spv > 0 && v.subs / v.views > 1.4 * A.spv) out.push("convierte");
    out.sort(function (a, b) { return PRIORITY.indexOf(a) - PRIORITY.indexOf(b); });
    return out;
  }

  function topActions(vs, S, n) {
    // Un solo diagnóstico por video (el más prioritario), para no repetir videos.
    var all = [];
    vs.forEach(function (v) {
      var d = diagnose(v, S);
      if (d.length) all.push({ key: d[0], video: v });
    });
    all.sort(function (a, b) {
      var p = PRIORITY.indexOf(a.key) - PRIORITY.indexOf(b.key);
      return p || (b.video.views - a.video.views);
    });
    return all.slice(0, n);
  }

  /* =========================================================
     Navegación
     ========================================================= */
  function currentView() {
    var h = (location.hash || "").replace("#", "");
    return VIEWS.indexOf(h) >= 0 ? h : "panel";
  }

  function route() {
    var v = currentView();
    $all(".view").forEach(function (el) { el.hidden = el.getAttribute("data-view") !== v; });
    $all(".tabs a").forEach(function (a) {
      if (a.getAttribute("data-view") === v) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  /* =========================================================
     Render: encabezado
     ========================================================= */
  function renderHeader() {
    var st = $("#status");
    if (isDemo()) {
      st.textContent = "Datos de ejemplo · conectá tu canal para ver los tuyos";
    } else {
      var s = state.sync || {};
      var parts = [state.videos.length + " videos"];
      if (s.channel) parts.push(s.channel);
      parts.push("últimos " + (s.period || state.config.period) + " días");
      if (s.at) parts.push("actualizado " + ago(s.at));
      st.textContent = parts.join(" · ");
    }
    $("#period").value = String(state.config.period);
    var btn = $("#syncBtn");
    if (!busy.sync) $(".btn-label", btn).textContent = state.sync && state.sync.at ? "Actualizar" : "Conectar YouTube";
  }

  /* =========================================================
     Render: panel
     ========================================================= */
  function renderPanel() {
    var vs = videos(), S = stats(vs), demo = isDemo();
    var period = demo ? 28 : ((state.sync && state.sync.period) || state.config.period);
    var demoTag = demo ? '<span class="tag-demo">Datos de ejemplo</span>' : "";

    // Titular
    var best = null;
    vs.forEach(function (v) { if (v.views > 0 && (!best || v.views > best.views)) best = v; });
    var hl = $("#headline");
    if (!best || !isNum(S.med) || S.med <= 0) {
      hl.innerHTML = '<div class="eyebrow">' + demoTag + "</div><h2>Todavía no hay vistas en este período</h2>" +
        "<p>Probá con un período más largo o tocá Actualizar.</p>";
    } else {
      var r = best.views / S.med;
      var sub;
      if (S.count < 2) sub = "Es tu único video con vistas en los últimos " + period + " días.";
      else {
        sub = "Sumó " + fmtInt(best.views) + " vistas en los últimos " + period + " días; la mediana del canal es " + fmtInt(S.med) + ".";
        var d = diagnose(best, S);
        if (d.length) sub += " Diagnóstico: " + DIAG[d[0]].title.toLowerCase() + ".";
      }
      hl.innerHTML = '<div class="eyebrow"><span>Hallazgo principal</span>' + demoTag + "</div>" +
        "<h2>“" + esc(best.title) + "” rinde <span class=\"x\">" + esc(fmtRatio(r)) + "</span> la mediana de tu canal</h2>" +
        "<p>" + esc(sub) + "</p>";
    }

    // KPIs
    var T = S.totals;
    var subsTotal = !demo && state.sync && isNum(state.sync.subsTotal) ? "Total del canal: " + fmtCompact(state.sync.subsTotal) : "En el período";
    var kpis = [
      { l: "Vistas", v: fmtCompact(T.views), s: "Últimos " + period + " días", hero: true },
      { l: "Horas vistas", v: fmtCompact(Math.round(T.hours)), s: "Tiempo de visualización" },
      { l: "Suscriptores", v: (T.subs > 0 ? "+" : "") + fmtCompact(T.subs), s: subsTotal },
      { l: "CTR promedio", v: S.hasCtr ? fmtPct(T.ctr) : "—", s: S.hasCtr ? "Clics sobre impresiones" : "No disponible" },
      { l: "Retención", v: fmtPct(T.avp), s: "Porcentaje medio visto" },
      { l: "Duración media", v: fmtDur(T.avd), s: "Vista por reproducción" }
    ];
    $("#kpis").innerHTML = kpis.map(function (k) {
      return '<div class="card kpi' + (k.hero ? " is-hero" : "") + '"><div class="k-label">' + esc(k.l) +
        '</div><div class="k-value">' + esc(k.v) + '</div><div class="k-sub">' + esc(k.s) + "</div></div>";
    }).join("");

    // Barras
    var recent = vs.slice().sort(function (a, b) { return new Date(b.published) - new Date(a.published); }).slice(0, 15);
    var max = Math.max.apply(null, recent.map(function (v) { return v.views || 0; }).concat([S.med || 0, 1]));
    var medPct = isNum(S.med) ? (S.med / max) * 100 : null;
    $("#barsHint").textContent = "Últimos " + recent.length + " videos · vistas en " + period + " días";
    $("#bars").innerHTML = recent.length ? recent.map(function (v) {
      var w = ((v.views || 0) / max) * 100;
      var up = isNum(S.med) && v.views > S.med;
      return '<button type="button" class="bar-row" data-video="' + esc(v.id) + '" aria-label="' +
        esc(v.title + ": " + fmtInt(v.views) + " vistas. Ver detalle") + '">' +
        '<span class="bar-title">' + esc(v.title) + "</span>" +
        '<span class="bar-track"><span class="bar-fill' + (up ? " is-up" : "") + '" style="width:' + w.toFixed(2) + '%"></span>' +
        (medPct != null ? '<span class="bar-med" style="left:' + medPct.toFixed(2) + '%"></span>' : "") + "</span>" +
        '<span class="bar-val">' + esc(fmtCompact(v.views)) + "</span></button>";
    }).join("") + '<div class="bars-legend"><span><i class="lg-sw lg-up"></i>Arriba de la mediana</span>' +
      '<span><i class="lg-sw lg-down"></i>Abajo</span><span><i class="lg-sw lg-med"></i>Mediana: ' + esc(fmtInt(S.med)) + " vistas</span></div>"
      : '<p class="empty">No hay videos para mostrar.</p>';

    // Qué hacer ahora
    var acts = topActions(vs, S, 5);
    $("#todo").innerHTML = acts.length ? acts.map(function (a) {
      var D = DIAG[a.key];
      return '<li><button type="button" data-video="' + esc(a.video.id) + '"><span>' +
        '<span class="t-tag">' + esc(D.title) + "</span>" +
        '<span class="t-video">' + esc(a.video.title) + "</span>" +
        '<span class="t-do">' + esc(D.text) + "</span></span></button></li>";
    }).join("") : '<li class="empty">Nada urgente: tus videos rinden parecido entre sí. Probá con un período más largo.</li>';

    renderStrategy();
  }

  function renderStrategy() {
    var btn = $("#strategyBtn");
    var demo = isDemo();
    if (!busy.strategy) {
      btn.disabled = demo;
      $(".btn-label", btn).textContent = state.strategy ? "Generar de nuevo" : "Generar estrategia";
    }
    var meta = $("#strategyMeta");
    if (demo) meta.textContent = "Conectá YouTube para generar una estrategia con tus datos reales.";
    else if (state.strategy) meta.textContent = "Generada " + ago(state.strategy.at) + ". Plan de 4 semanas a partir de tus datos, tu ficha y tus ideas.";
    else meta.textContent = "Un plan de 4 semanas a partir de tus datos, tu ficha y tus ideas.";

    var s = state.strategy && state.strategy.data;
    if (!s) { $("#strategy").innerHTML = ""; return; }
    $("#strategy").innerHTML =
      (s.resumen ? '<p class="ai-lead">' + esc(s.resumen) + "</p>" : "") +
      '<div class="ai-grid">' +
      section("Prioridades", list(s.prioridades), "ol") +
      section("Próximos videos", list(s.proximos), "ol", "titles") +
      section("Dejá de hacer", list(s.dejar), "ul") +
      "</div>";
  }

  function section(title, items, tag, cls) {
    if (!items.length) return "";
    tag = tag || "ul";
    return "<div><h4>" + esc(title) + "</h4><" + tag + (cls ? ' class="' + cls + '"' : "") + ">" +
      items.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</" + tag + "></div>";
  }

  /* =========================================================
     Render: videos
     ========================================================= */
  function renderVideos() {
    var vs = videos(), S = stats(vs);
    var rows = vs.slice().sort(function (a, b) { return new Date(b.published) - new Date(a.published); });
    var head = $("#view-videos .section-head .hint");
    head.innerHTML = (isDemo() ? '<span class="tag-demo">Datos de ejemplo</span> ' : "") +
      "Tocá un video para ver el detalle y pedir recomendaciones.";
    $("#vtbody").innerHTML = rows.map(function (v) {
      var r = isNum(S.med) && S.med > 0 ? v.views / S.med : null;
      return '<tr data-video="' + esc(v.id) + '">' +
        '<td data-label="Video"><span class="cell"><button type="button" class="v-open" data-video="' + esc(v.id) + '"><span class="v-title">' + esc(v.title) + "</span></button></span></td>" +
        '<td data-label="Publicado"><span class="cell">' + esc(fmtDate(v.published)) + "</span></td>" +
        '<td data-label="Vistas" class="num"><span class="cell">' + esc(fmtInt(v.views)) + "</span></td>" +
        '<td data-label="CTR" class="num"><span class="cell">' + esc(fmtPct(v.ctr)) + "</span></td>" +
        '<td data-label="Retención" class="num"><span class="cell">' + esc(fmtPct(v.avp)) + "</span></td>" +
        '<td data-label="Suscriptores" class="num"><span class="cell">' + esc(fmtInt(v.subs)) + "</span></td>" +
        '<td data-label="Rinde" class="num"><span class="cell">' + (r == null ? "—" :
          '<span class="ratio ' + (r >= 1 ? "up" : "down") + '">' + esc(fmtRatio(r)) + "</span>") + "</span></td></tr>";
    }).join("") || '<tr><td colspan="7"><span class="cell empty">No hay videos.</span></td></tr>';
  }

  /* =========================================================
     Detalle de video
     ========================================================= */
  var openVideoId = null;

  function openDetail(id) {
    var v = findVideo(id);
    if (!v) return;
    openVideoId = id;
    renderDetail();
    var dlg = $("#detail");
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }

  function renderDetail() {
    var v = findVideo(openVideoId);
    if (!v) return;
    var vs = videos(), S = stats(vs), A = S.avg, demo = isDemo();
    $("#detailTitle").textContent = v.title;

    var chips = [
      "Publicado el " + fmtDate(v.published),
      "Impresiones: " + fmtInt(v.impressions),
      "Likes: " + fmtInt(v.likes),
      "Comentarios: " + fmtInt(v.comments)
    ].map(function (c) { return '<span class="chip">' + esc(c) + "</span>"; }).join("");
    if (!demo) chips += '<a class="chip" href="https://www.youtube.com/watch?v=' + encodeURIComponent(v.id) + '" target="_blank" rel="noopener">Ver en YouTube ↗</a>';
    else chips += '<span class="tag-demo">Datos de ejemplo</span>';

    var metrics = [
      { l: "Vistas", v: v.views, a: A.views, f: fmtCompact },
      { l: "CTR", v: v.ctr, a: A.ctr, f: fmtPct },
      { l: "Retención", v: v.avp, a: A.avp, f: fmtPct },
      { l: "Duración vista", v: v.avd, a: A.avd, f: fmtDur },
      { l: "Suscriptores", v: v.subs, a: A.subs, f: fmtCompact }
    ];
    var cmp = metrics.map(function (m) {
      if (!isNum(m.v) || !isNum(m.a) || m.a <= 0) {
        return '<div class="cmp-row"><span class="cmp-label">' + esc(m.l) + '</span><span class="cmp-track"></span><span class="cmp-val"><b>' + esc(m.f(m.v)) + "</b><small>sin dato</small></span></div>";
      }
      var max = Math.max(m.v, m.a) * 1.15;
      var low = m.v < 0.9 * m.a;
      var diff = (m.v / m.a - 1) * 100;
      var diffTxt = (diff >= 0 ? "+" : "−") + nf0.format(Math.abs(diff)) + "% vs prom.";
      return '<div class="cmp-row"><span class="cmp-label">' + esc(m.l) + "</span>" +
        '<span class="cmp-track" role="img" aria-label="' + esc(m.l + ": " + m.f(m.v) + ", promedio " + m.f(m.a)) + '">' +
        '<span class="cmp-fill' + (low ? " is-low" : "") + '" style="width:' + ((m.v / max) * 100).toFixed(2) + '%"></span>' +
        '<span class="cmp-avg" style="left:' + ((m.a / max) * 100).toFixed(2) + '%"></span></span>' +
        '<span class="cmp-val"><b>' + esc(m.f(m.v)) + '</b><small class="' + (low ? "is-low" : "") + '">' + esc(diffTxt) + "</small></span></div>";
    }).join("");

    var d = diagnose(v, S);
    var diags = d.length ? d.map(function (k) {
      return '<div class="diag"><b>' + esc(DIAG[k].title) + "</b><span>" + esc(DIAG[k].text) + "</span></div>";
    }).join("") : '<p class="empty">Rinde en línea con el promedio del canal. No hay alertas.</p>';

    var rec = state.recs[v.id];
    var loading = !!busy.rec[v.id];
    var aiBtnLabel = rec ? "Recomendar de nuevo" : "Recomendar mejoras";
    var aiHint = demo ? "Disponible cuando conectes tu canal." : rec ? "Generada " + ago(rec.at) + "." : "Títulos alternativos, miniatura, gancho y próximos pasos.";

    $("#detailBody").innerHTML =
      '<div class="chips">' + chips + "</div>" +
      '<div class="block card"><div class="block-row"><h3>Contra el promedio del canal</h3>' +
      '<span class="cmp-legend"><i></i>Promedio</span></div><div class="compare">' + cmp + "</div></div>" +
      '<div class="block"><h3>Diagnóstico</h3><div class="diags">' + diags + "</div></div>" +
      '<div class="block card"><div class="block-row"><div><h3>Recomendaciones <span class="tag-ai">IA</span></h3>' +
      '<p class="hint">' + esc(aiHint) + "</p></div>" +
      '<button type="button" class="btn btn-primary' + (loading ? " is-loading" : "") + '" data-action="rec" data-video="' + esc(v.id) + '"' +
      (demo || loading ? " disabled" : "") + '><span class="spinner" aria-hidden="true"></span><span class="btn-label">' +
      (loading ? "Pensando…" : aiBtnLabel) + "</span></button></div>" +
      '<div class="ai-out">' + (rec ? renderRec(rec.data) : "") + "</div></div>";
  }

  function renderRec(r) {
    if (!r) return "";
    return (r.diagnostico ? '<div><h4>Diagnóstico</h4><p>' + esc(r.diagnostico) + "</p></div>" : "") +
      '<div class="ai-grid">' +
      section("Títulos alternativos", list(r.titulos), "ol", "titles") +
      section("Acciones", list(r.acciones), "ol") +
      (r.miniatura ? "<div><h4>Miniatura</h4><p>" + esc(r.miniatura) + "</p></div>" : "") +
      (r.gancho ? "<div><h4>Gancho</h4><p>" + esc(r.gancho) + "</p></div>" : "") +
      "</div>" +
      (r.siguiente ? "<div><h4>Próximo video</h4><p class=\"ai-lead\">" + esc(r.siguiente) + "</p></div>" : "");
  }

  /* =========================================================
     Ideas
     ========================================================= */
  var confirmingIdea = null;

  function renderPilarSelect() {
    var sel = $("#ideaPilar"), cur = sel.value;
    var ps = pilares();
    sel.innerHTML = '<option value="">Sin pilar</option>' + ps.map(function (p) {
      return '<option value="' + esc(p) + '">' + esc(p) + "</option>";
    }).join("");
    if (ps.indexOf(cur) >= 0) sel.value = cur;
  }

  function renderIdeas() {
    renderPilarSelect();
    var cols = STAGES.map(function (name, i) {
      var items = state.ideas.filter(function (it) { return (it.stage || 0) === i; });
      items.sort(function (a, b) {
        var pr = { alta: 0, media: 1, baja: 2 };
        return (pr[a.prio] - pr[b.prio]) || (b.created - a.created);
      });
      return '<section class="col" aria-label="' + esc(name) + '"><div class="col-head"><h3>' + esc(name) +
        '</h3><span class="col-count">' + items.length + "</span></div>" +
        (items.length ? items.map(ideaCard).join("") : '<p class="col-empty">Vacío</p>') + "</section>";
    });
    $("#board").innerHTML = cols.join("");
  }

  function ideaCard(it) {
    var st = it.stage || 0;
    var loading = !!busy.idea[it.id];
    var meta = '<span class="chip prio-' + esc(it.prio) + '">Prioridad ' + esc(it.prio) + "</span>" +
      (it.pilar ? '<span class="chip">' + esc(it.pilar) + "</span>" : "");
    var actions;
    if (confirmingIdea === it.id) {
      actions = '<div class="confirm" role="group" aria-label="Confirmar borrado">¿Seguro?' +
        '<button type="button" class="btn btn-secondary btn-danger" data-action="idea-del-yes" data-id="' + esc(it.id) + '">Sí, borrar</button>' +
        '<button type="button" class="btn btn-ghost" data-action="idea-del-no" data-id="' + esc(it.id) + '">No</button></div>';
    } else {
      actions = '<div class="idea-actions">' +
        '<button type="button" class="btn btn-secondary btn-icon" data-action="idea-prev" data-id="' + esc(it.id) + '" aria-label="Mover a ' + esc(STAGES[st - 1] || "") + '"' + (st === 0 ? " disabled" : "") + ">←</button>" +
        '<button type="button" class="btn btn-secondary btn-icon" data-action="idea-next" data-id="' + esc(it.id) + '" aria-label="Mover a ' + esc(STAGES[st + 1] || "") + '"' + (st === STAGES.length - 1 ? " disabled" : "") + ">→</button>" +
        '<button type="button" class="btn btn-ghost btn-danger" data-action="idea-del" data-id="' + esc(it.id) + '">Borrar</button>' +
        '<button type="button" class="btn btn-secondary' + (loading ? " is-loading" : "") + '" data-action="idea-dev" data-id="' + esc(it.id) + '"' + (loading ? " disabled" : "") + '><span class="spinner" aria-hidden="true"></span>' + (loading ? "Pensando…" : "Desarrollar (IA)") + "</button></div>";
    }
    var dev = "";
    if (it.dev && it.dev.data) {
      var d = it.dev.data;
      dev = "<details><summary>Desarrollo de la IA · " + esc(ago(it.dev.at)) + '</summary><div class="ai-out">' +
        section("Títulos", list(d.titulos), "ol", "titles") +
        (d.gancho ? "<div><h4>Gancho</h4><p>" + esc(d.gancho) + "</p></div>" : "") +
        section("Estructura", list(d.estructura), "ol") +
        (d.miniatura ? "<div><h4>Miniatura</h4><p>" + esc(d.miniatura) + "</p></div>" : "") +
        "</div></details>";
    }
    return '<article class="idea prio-' + esc(it.prio) + '" data-id="' + esc(it.id) + '">' +
      '<p class="idea-text">' + esc(it.text) + '</p><div class="idea-meta">' + meta + "</div>" + dev + actions + "</article>";
  }

  function ideaById(id) { return state.ideas.filter(function (x) { return x.id === id; })[0]; }

  /* =========================================================
     Ficha
     ========================================================= */
  var FICHA_FIELDS = ["nombre", "frecuencia", "nicho", "audiencia", "propuesta", "pilares", "objetivos"];

  function renderFicha() {
    var f = $("#fichaForm");
    FICHA_FIELDS.forEach(function (k) { f.elements[k].value = state.ficha[k] || ""; });
    $("#fichaMeta").textContent = state.ficha.savedAt ? "Guardada " + ago(state.ficha.savedAt) + "." : "Todavía no la guardaste.";
  }

  function fichaForAI() {
    var o = {};
    FICHA_FIELDS.forEach(function (k) { o[k] = state.ficha[k] || ""; });
    if (!o.nombre && state.sync && state.sync.channel) o.nombre = state.sync.channel;
    return o;
  }

  /* =========================================================
     Render general
     ========================================================= */
  function renderAll() {
    renderHeader();
    renderPanel();
    renderVideos();
    renderIdeas();
    renderFicha();
    if ($("#detail").open) renderDetail();
  }

  /* =========================================================
     YouTube: autenticación (Google Identity Services)
     ========================================================= */
  function tokenValid() { return !!auth.token && Date.now() < auth.expiresAt - 60000; }

  function gisReady() { return !!(window.google && google.accounts && google.accounts.oauth2); }

  function waitForGis(ms) {
    return new Promise(function (resolve, reject) {
      var t0 = Date.now();
      (function check() {
        if (gisReady()) return resolve();
        if (Date.now() - t0 > ms) return reject(new Error("No cargó el inicio de sesión de Google. Revisá tu conexión o si un bloqueador de anuncios frena accounts.google.com."));
        setTimeout(check, 150);
      })();
    });
  }

  function ensureTokenClient() {
    var cid = (state.config.clientId || "").trim();
    if (!cid || !gisReady()) return null;
    if (tokenClient && tokenClientId === cid) return tokenClient;
    tokenClientId = cid;
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: cid,
      scope: SCOPES,
      callback: function (resp) {
        var p = pendingToken; pendingToken = null;
        if (!p) return;
        if (resp && resp.access_token) {
          auth.token = resp.access_token;
          auth.expiresAt = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
          p.resolve(auth.token);
        } else {
          var code = resp && resp.error;
          p.reject(new Error(code === "access_denied" ? "No diste permiso para leer tu canal. Volvé a tocar Conectar y aceptá los permisos." :
            "Google no devolvió acceso (" + (code || "error desconocido") + ")."));
        }
      },
      error_callback: function (err) {
        var p = pendingToken; pendingToken = null;
        if (!p) return;
        var t = err && err.type;
        if (t === "popup_failed_to_open") p.reject(new Error("El navegador bloqueó la ventana de Google. Permití ventanas emergentes para este sitio y volvé a intentar."));
        else if (t === "popup_closed") p.reject(new Error("Cerraste la ventana de Google antes de terminar. Volvé a tocar Conectar."));
        else p.reject(new Error("No se pudo iniciar sesión con Google (" + (t || "error desconocido") + ")."));
      }
    });
    return tokenClient;
  }

  // Se llama directo desde el clic para que el navegador no bloquee la ventana.
  function requestToken() {
    if (tokenValid()) return Promise.resolve(auth.token);
    var tc = ensureTokenClient();
    if (!tc) {
      return waitForGis(8000).then(function () {
        var c = ensureTokenClient();
        if (!c) throw new Error("Falta el ID de cliente OAuth. Pegalo en Ajustes.");
        return askToken(c);
      });
    }
    return askToken(tc);
  }

  function askToken(tc) {
    return new Promise(function (resolve, reject) {
      if (pendingToken) pendingToken.reject(new Error("Se reemplazó el pedido de acceso."));
      pendingToken = { resolve: resolve, reject: reject };
      try {
        tc.requestAccessToken({ prompt: "" });
      } catch (e) {
        pendingToken = null;
        reject(new Error("No se pudo abrir el inicio de sesión de Google: " + e.message));
      }
    });
  }

  /* =========================================================
     YouTube: llamadas a la API
     ========================================================= */
  function ApiError(msg, status, kind) {
    var e = new Error(msg);
    e.status = status; e.kind = kind;
    return e;
  }

  function apiGet(url, apiName) {
    return fetch(url, { headers: { Authorization: "Bearer " + auth.token } }).then(function (res) {
      if (res.ok) return res.json();
      return res.json().catch(function () { return {}; }).then(function (body) {
        throw explainYtError(res.status, body, apiName);
      });
    }, function () {
      throw ApiError("No hay conexión con Google. Revisá internet y volvé a intentar.", 0, "network");
    });
  }

  function explainYtError(status, body, apiName) {
    var err = (body && body.error) || {};
    var reasons = (err.errors || []).map(function (x) { return x.reason; });
    (err.details || []).forEach(function (d) { if (d && d.reason) reasons.push(d.reason); });
    var msg = String(err.message || "");
    var r = reasons.join(" ") + " " + msg;
    if (status === 401) {
      auth.token = null; auth.expiresAt = 0;
      return ApiError("Tu sesión de Google venció. Tocá Actualizar para volver a entrar.", 401, "auth");
    }
    if (status === 403 && /accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(r)) {
      return ApiError("La " + apiName + " no está activada en tu proyecto de Google Cloud. Activala en APIs y servicios → Biblioteca y volvé a intentar en un par de minutos.", 403, "api");
    }
    if (status === 403 && /quota|dailyLimit|rateLimit|RATE_LIMIT/i.test(r)) {
      return ApiError("Se agotó el cupo gratis de la " + apiName + " (10.000 unidades por día). Se renueva a la medianoche, hora del Pacífico.", 403, "quota");
    }
    if (status === 403 && /insufficient|scope|PERMISSION/i.test(r)) {
      auth.token = null; auth.expiresAt = 0;
      return ApiError("Faltan permisos para leer tu canal. Tocá Actualizar y aceptá todos los permisos que pide Google.", 403, "scope");
    }
    if (status === 403 && /forbidden|channel/i.test(r)) {
      return ApiError("Google no deja leer las estadísticas de esta cuenta. Revisá que entraste con la cuenta dueña del canal.", 403, "forbidden");
    }
    return ApiError("Error " + status + " de la " + apiName + (msg ? ": " + msg : "."), status, "other");
  }

  function qs(o) {
    return Object.keys(o).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(o[k]); }).join("&");
  }

  function analyticsRows(data) {
    var heads = (data.columnHeaders || []).map(function (h) { return h.name; });
    var map = {};
    (data.rows || []).forEach(function (row) {
      var o = {};
      heads.forEach(function (h, i) { o[h] = row[i]; });
      if (o.video) map[o.video] = o;
    });
    return map;
  }

  function fetchChannelData(period) {
    var DATA = "YouTube Data API v3", ANA = "YouTube Analytics API";
    var end = new Date(), start = new Date();
    start.setDate(start.getDate() - period);
    var out = {};

    return apiGet(YT + "channels?" + qs({ part: "snippet,contentDetails,statistics", mine: "true" }), DATA)
      .then(function (ch) {
        var c = ch.items && ch.items[0];
        if (!c) throw ApiError("Tu cuenta de Google no tiene un canal de YouTube. Entrá con la cuenta (o la cuenta de marca) que es dueña del canal.", 404, "nochannel");
        out.channel = c.snippet && c.snippet.title;
        out.subsTotal = c.statistics && !c.statistics.hiddenSubscriberCount ? Number(c.statistics.subscriberCount) : null;
        var uploads = c.contentDetails && c.contentDetails.relatedPlaylists && c.contentDetails.relatedPlaylists.uploads;
        if (!uploads) return { items: [] };
        return apiGet(YT + "playlistItems?" + qs({ part: "contentDetails", playlistId: uploads, maxResults: 50 }), DATA)
          .catch(function (e) { if (e.status === 404) return { items: [] }; throw e; });
      })
      .then(function (pl) {
        var ids = (pl.items || []).map(function (it) { return it.contentDetails && it.contentDetails.videoId; }).filter(Boolean);
        if (!ids.length) return { items: [] };
        return apiGet(YT + "videos?" + qs({ part: "snippet,statistics,contentDetails", id: ids.join(","), maxResults: 50 }), DATA);
      })
      .then(function (vd) {
        out.items = vd.items || [];
        var base = { ids: "channel==MINE", startDate: ymd(start), endDate: ymd(end), dimensions: "video", sort: "-views", maxResults: 200 };
        return apiGet(YTA + "?" + qs(Object.assign({}, base, {
          metrics: "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,likes,comments"
        })), ANA).then(function (main) {
          out.main = analyticsRows(main);
          return apiGet(YTA + "?" + qs(Object.assign({}, base, {
            metrics: "videoThumbnailImpressions,videoThumbnailImpressionsClickRate"
          })), ANA).then(function (imp) {
            out.imp = analyticsRows(imp);
            out.ctrOk = true;
          }, function (e) {
            if (e.kind === "auth" || e.kind === "network") throw e;
            out.imp = {};
            out.ctrOk = false;
          });
        });
      })
      .then(function () { return merge(out); });
  }

  function merge(out) {
    var imp = out.imp || {}, main = out.main || {};
    var ctrVals = Object.keys(imp).map(function (k) { return Number(imp[k].videoThumbnailImpressionsClickRate); }).filter(isNum);
    var fraction = ctrVals.length > 0 && ctrVals.every(function (x) { return x <= 1; });
    var hasImp = out.ctrOk && Object.keys(imp).length > 0;
    var vids = out.items.map(function (it) {
      var m = main[it.id] || {}, i = imp[it.id] || {};
      var ctr = Number(i.videoThumbnailImpressionsClickRate);
      var impressions = Number(i.videoThumbnailImpressions);
      return {
        id: it.id,
        title: (it.snippet && it.snippet.title) || "(sin título)",
        published: (it.snippet && it.snippet.publishedAt) || "",
        views: Number(m.views) || 0,
        watchMin: Number(m.estimatedMinutesWatched) || 0,
        avd: isNum(Number(m.averageViewDuration)) && m.averageViewDuration != null ? Number(m.averageViewDuration) : null,
        avp: isNum(Number(m.averageViewPercentage)) && m.averageViewPercentage != null ? Number(m.averageViewPercentage) : null,
        subs: Number(m.subscribersGained) || 0,
        likes: Number(m.likes) || 0,
        comments: Number(m.comments) || 0,
        impressions: hasImp ? (isNum(impressions) ? impressions : 0) : null,
        ctr: hasImp && i.videoThumbnailImpressionsClickRate != null && isNum(ctr) ? (fraction ? ctr * 100 : ctr) : null,
        totalViews: it.statistics ? Number(it.statistics.viewCount) || 0 : null
      };
    });
    return { channel: out.channel, subsTotal: out.subsTotal, ctrOk: !!hasImp, videos: vids };
  }

  /* =========================================================
     Sincronización
     ========================================================= */
  function sync(interactive) {
    if (busy.sync) return;
    var cid = (state.config.clientId || "").trim();
    if (!cid) {
      if (interactive) openSettings("Para conectar YouTube, pegá tu <strong>ID de cliente OAuth</strong>. La guía paso a paso está en el README del proyecto.", "cfgClientId");
      return;
    }
    if (!interactive && !tokenValid()) return;
    var btn = $("#syncBtn");
    busy.sync = true;
    setLoading(btn, true, tokenValid() ? "Actualizando…" : "Conectando…");
    var period = Number(state.config.period) || 28;
    var tokenP = requestToken(); // en el mismo clic, antes de cualquier espera

    tokenP.then(function () {
      $(".btn-label", btn).textContent = "Actualizando…";
      return fetchChannelData(period);
    }).then(function (res) {
      state.videos = res.videos;
      state.sync = { at: Date.now(), channel: res.channel, subsTotal: res.subsTotal, period: period, ctrOk: res.ctrOk };
      if (!state.ficha.nombre && res.channel) state.ficha.nombre = res.channel;
      save();
      if (!res.videos.length) showNotice("Tu canal no tiene videos subidos todavía. Mientras tanto, se muestran datos vacíos.", "info");
      else if (!res.ctrOk) showNotice("Las impresiones y el CTR no están disponibles para tu cuenta en la API de YouTube Analytics. El resto de las métricas funciona igual.", "info");
      else showNotice("");
      if (interactive) toast("Datos actualizados: " + res.videos.length + " videos.");
    }).catch(function (e) {
      showNotice("<strong>No se pudieron traer los datos.</strong> " + esc(e.message));
      if (!interactive) return;
      toast("No se pudieron traer los datos.");
    }).then(function () {
      busy.sync = false;
      setLoading(btn, false);
      renderAll();
    });
  }

  // Refresco automático cada 15 minutos mientras el token sirva y la pestaña esté visible.
  function maybeAutoRefresh() {
    if (document.hidden || busy.sync || !tokenValid() || isDemo()) return;
    var last = state.sync && state.sync.at ? state.sync.at : 0;
    if (Date.now() - last >= REFRESH_MS) sync(false);
  }

  /* =========================================================
     Gemini
     ========================================================= */
  function callGemini(prompt) {
    var key = (state.config.geminiKey || "").trim();
    var model = (state.config.model || "").trim() || DEFAULT_MODEL;
    if (!key) {
      openSettings("Para usar la IA, pegá tu <strong>clave de Gemini</strong>. Es gratis: se crea en aistudio.google.com/apikey.", "cfgGeminiKey");
      return Promise.reject(Object.assign(new Error("Falta la clave de Gemini."), { silent: true }));
    }
    var url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model).replace(/%2F/g, "/") + ":generateContent";
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) throw explainGeminiError(res.status, body, model);
        return body;
      });
    }, function () {
      throw new Error("No hay conexión con Gemini. Revisá internet y volvé a intentar.");
    }).then(function (body) {
      var c = body.candidates && body.candidates[0];
      var text = c && c.content && (c.content.parts || []).map(function (p) { return p.text || ""; }).join("");
      if (!text) {
        var why = (body.promptFeedback && body.promptFeedback.blockReason) || (c && c.finishReason) || "respuesta vacía";
        throw new Error("Gemini no devolvió texto (" + why + "). Probá de nuevo.");
      }
      return parseJSON(text);
    });
  }

  function explainGeminiError(status, body, model) {
    var msg = String((body && body.error && body.error.message) || "");
    var st = String((body && body.error && body.error.status) || "");
    if (status === 429) return new Error("Llegaste al límite gratis de Gemini por ahora. Esperá un minuto (o hasta mañana si es el límite diario) y volvé a probar.");
    if (status === 404 || /not found|is not supported/i.test(msg)) return new Error("El modelo “" + model + "” no existe o no está disponible. Cambialo en Ajustes (por ejemplo, gemini-flash-latest).");
    if (/API key not valid|API_KEY_INVALID|invalid api key/i.test(msg) || (status === 400 && /key/i.test(msg)) || status === 401 || (status === 403 && /PERMISSION_DENIED/.test(st))) {
      return new Error("La clave de Gemini no es válida o no tiene permiso. Revisala en Ajustes.");
    }
    if (status >= 500) return new Error("Gemini está con problemas en este momento (error " + status + "). Probá de nuevo en un rato.");
    return new Error("Error " + status + " de Gemini" + (msg ? ": " + msg : "."));
  }

  function parseJSON(text) {
    var a = text.indexOf("{"), b = text.lastIndexOf("}");
    if (a < 0 || b <= a) throw new Error("La respuesta de la IA no vino en el formato esperado. Probá de nuevo.");
    try {
      return JSON.parse(text.slice(a, b + 1));
    } catch (e) {
      throw new Error("La respuesta de la IA vino cortada o mal formada. Probá de nuevo.");
    }
  }

  var PREAMBLE = "Sos un estratega de YouTube experto en crecimiento de canales. Respondés en español rioplatense, concreto, sin relleno, con recomendaciones accionables y específicas para este canal. Respondé SOLO con JSON válido, sin texto antes ni después.\n\n";

  function avgForAI(S) {
    var A = S.avg;
    return {
      vistas_promedio: A.views && Math.round(A.views),
      vistas_mediana: S.med && Math.round(S.med),
      ctr_promedio_pct: A.ctr && +A.ctr.toFixed(2),
      retencion_promedio_pct: A.avp && +A.avp.toFixed(1),
      duracion_vista_promedio_seg: A.avd && Math.round(A.avd),
      suscriptores_promedio: A.subs && +A.subs.toFixed(1),
      periodo_dias: (state.sync && state.sync.period) || state.config.period
    };
  }

  function videoForAI(v) {
    return {
      titulo: v.title, publicado: (v.published || "").slice(0, 10), vistas_periodo: v.views,
      ctr_pct: isNum(v.ctr) ? +v.ctr.toFixed(2) : null, retencion_pct: isNum(v.avp) ? +v.avp.toFixed(1) : null,
      duracion_vista_seg: isNum(v.avd) ? Math.round(v.avd) : null, suscriptores: v.subs, likes: v.likes,
      comentarios: v.comments, impresiones: v.impressions, vistas_totales: v.totalViews
    };
  }

  function topTitles(vs, n) {
    return vs.slice().sort(function (a, b) { return b.views - a.views; }).slice(0, n).map(function (v) { return v.title; });
  }

  function promptVideo(v) {
    var vs = videos(), S = stats(vs);
    return PREAMBLE +
      "Ficha del canal:\n" + JSON.stringify(fichaForAI()) + "\n\n" +
      "Promedios del canal:\n" + JSON.stringify(avgForAI(S)) + "\n\n" +
      "Los 5 videos con más vistas:\n" + JSON.stringify(topTitles(vs, 5)) + "\n\n" +
      "Video a analizar:\n" + JSON.stringify(videoForAI(v)) + "\n\n" +
      "Diagnóstico automático: " + (diagnose(v, S).map(function (k) { return DIAG[k].title; }).join(", ") || "en línea con el promedio") + "\n\n" +
      "Analizá este video contra el promedio del canal y decime qué mejorar. Respondé con este JSON exacto:\n" +
      '{"diagnostico":"2-3 oraciones sobre qué está pasando y por qué","titulos":["3 títulos alternativos, sin clickbait engañoso"],"miniatura":"qué mostrar en la miniatura: elementos, texto corto y emoción","gancho":"guion de los primeros 15-30 segundos","acciones":["3 a 5 acciones concretas, en orden de impacto"],"siguiente":"título y ángulo del próximo video a hacer en base a este"}';
  }

  function promptStrategy() {
    var vs = videos(), S = stats(vs);
    var vids = vs.slice().sort(function (a, b) { return new Date(b.published) - new Date(a.published); }).slice(0, 40).map(function (v) {
      var o = videoForAI(v); o.diagnostico = diagnose(v, S).map(function (k) { return DIAG[k].title; }); return o;
    });
    var pend = state.ideas.filter(function (i) { return (i.stage || 0) < STAGES.length - 1; }).map(function (i) {
      return { idea: i.text, pilar: i.pilar || null, prioridad: i.prio, etapa: STAGES[i.stage || 0] };
    });
    return PREAMBLE +
      "Ficha del canal:\n" + JSON.stringify(fichaForAI()) + "\n\n" +
      "Promedios del canal:\n" + JSON.stringify(avgForAI(S)) + "\n\n" +
      "Videos recientes (hasta 40):\n" + JSON.stringify(vids) + "\n\n" +
      "Ideas pendientes:\n" + JSON.stringify(pend) + "\n\n" +
      "Armá una estrategia para las próximas 4 semanas, basada en lo que funciona y lo que no en estos datos. Respondé con este JSON exacto:\n" +
      '{"resumen":"2-3 oraciones con el diagnóstico general del canal y el foco del mes","prioridades":["3 a 4 prioridades concretas, en orden"],"proximos":["4 títulos de videos listos para grabar, uno por semana"],"dejar":["1 a 3 cosas que conviene dejar de hacer"]}';
  }

  function promptIdea(it) {
    return PREAMBLE +
      "Ficha del canal:\n" + JSON.stringify(fichaForAI()) + "\n\n" +
      "Los 5 videos con más vistas del canal:\n" + JSON.stringify(isDemo() ? [] : topTitles(videos(), 5)) + "\n\n" +
      "Idea a desarrollar:\n" + JSON.stringify({ idea: it.text, pilar: it.pilar || null, prioridad: it.prio }) + "\n\n" +
      "Convertí esta idea en un video listo para producir. Respondé con este JSON exacto:\n" +
      '{"titulos":["3 títulos, sin clickbait engañoso"],"gancho":"guion de los primeros 15-30 segundos","estructura":["5 a 7 bloques del video, en orden, cada uno con qué pasa"],"miniatura":"qué mostrar en la miniatura: elementos, texto corto y emoción"}';
  }

  function aiFail(e) {
    if (e && e.silent) return;
    toast(e.message || "Algo falló con la IA.");
  }

  function runRec(id) {
    var v = findVideo(id);
    if (!v || isDemo() || busy.rec[id]) return;
    busy.rec[id] = true;
    renderDetail();
    callGemini(promptVideo(v)).then(function (data) {
      state.recs[id] = { data: data, at: Date.now() };
      save();
      toast("Recomendaciones listas.");
    }).catch(aiFail).then(function () {
      delete busy.rec[id];
      if (openVideoId === id) renderDetail();
    });
  }

  function runStrategy() {
    if (busy.strategy || isDemo()) return;
    var btn = $("#strategyBtn");
    busy.strategy = true;
    setLoading(btn, true, "Pensando…");
    callGemini(promptStrategy()).then(function (data) {
      state.strategy = { data: data, at: Date.now() };
      save();
      toast("Estrategia lista.");
    }).catch(aiFail).then(function () {
      busy.strategy = false;
      setLoading(btn, false);
      renderStrategy();
    });
  }

  function runIdeaDev(id) {
    var it = ideaById(id);
    if (!it || busy.idea[id]) return;
    busy.idea[id] = true;
    renderIdeas();
    callGemini(promptIdea(it)).then(function (data) {
      var cur = ideaById(id);
      if (cur) { cur.dev = { data: data, at: Date.now() }; save(); }
      toast("Idea desarrollada.");
    }).catch(aiFail).then(function () {
      delete busy.idea[id];
      renderIdeas();
      var det = $('.idea[data-id="' + id + '"] details');
      if (det) det.open = true;
    });
  }

  /* =========================================================
     Ajustes y copias
     ========================================================= */
  function openSettings(msgHtml, focusId) {
    var dlg = $("#settings");
    $("#cfgClientId").value = state.config.clientId || "";
    $("#cfgGeminiKey").value = state.config.geminiKey || "";
    $("#cfgModel").value = state.config.model || DEFAULT_MODEL;
    $("#originHint").textContent = location.origin && location.origin !== "null" ? location.origin : "https://<tu-usuario>.github.io";
    var m = $("#settingsMsg");
    if (msgHtml) { m.innerHTML = msgHtml; m.hidden = false; } else { m.hidden = true; m.innerHTML = ""; }
    if (!dlg.open) dlg.showModal();
    if (focusId) setTimeout(function () { var el = document.getElementById(focusId); if (el) el.focus(); }, 30);
  }

  function saveSettings(ev) {
    ev.preventDefault();
    var prevCid = state.config.clientId;
    state.config.clientId = $("#cfgClientId").value.trim();
    state.config.geminiKey = $("#cfgGeminiKey").value.trim();
    state.config.model = $("#cfgModel").value.trim() || DEFAULT_MODEL;
    if (prevCid !== state.config.clientId) { auth.token = null; auth.expiresAt = 0; tokenClient = null; }
    if (save()) toast("Ajustes guardados.");
    $("#settings").close();
    ensureTokenClient();
    renderHeader();
  }

  function downloadBackup() {
    var data = {
      app: "panel-de-cansi", version: 1, exportedAt: new Date().toISOString(),
      ficha: state.ficha, ideas: state.ideas, recs: state.recs, strategy: state.strategy
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "panel-de-cansi-copia-" + ymd(new Date()) + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast("Copia descargada.");
  }

  function restoreBackup(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var d = JSON.parse(String(reader.result));
        if (!d || d.app !== "panel-de-cansi") throw new Error("formato");
        if (d.ficha && typeof d.ficha === "object") state.ficha = Object.assign(defaults().ficha, d.ficha);
        if (Array.isArray(d.ideas)) {
          state.ideas = d.ideas.filter(function (i) { return i && typeof i.text === "string"; }).map(function (i) {
            return {
              id: String(i.id || uid()), text: i.text, pilar: String(i.pilar || ""),
              prio: ["alta", "media", "baja"].indexOf(i.prio) >= 0 ? i.prio : "media",
              stage: Math.min(STAGES.length - 1, Math.max(0, Number(i.stage) || 0)),
              created: Number(i.created) || Date.now(), dev: i.dev || null
            };
          });
        }
        if (d.recs && typeof d.recs === "object") state.recs = d.recs;
        if ("strategy" in d) state.strategy = d.strategy || null;
        save();
        renderAll();
        toast("Copia restaurada.");
      } catch (e) {
        toast("Ese archivo no es una copia válida del Panel de Cansi.");
      }
    };
    reader.onerror = function () { toast("No se pudo leer el archivo."); };
    reader.readAsText(file);
  }

  function logout() {
    if (auth.token && gisReady() && google.accounts.oauth2.revoke) {
      try { google.accounts.oauth2.revoke(auth.token, function () {}); } catch (e) { /* nada */ }
    }
    auth.token = null; auth.expiresAt = 0;
    state.videos = []; state.sync = null;
    save();
    showNotice("");
    $("#settings").close();
    renderAll();
    toast("YouTube desconectado.");
  }

  /* =========================================================
     Eventos
     ========================================================= */
  function bind() {
    window.addEventListener("hashchange", function () { route(); window.scrollTo(0, 0); });

    $("#syncBtn").addEventListener("click", function () { sync(true); });
    $("#settingsBtn").addEventListener("click", function () { openSettings(); });

    $("#period").addEventListener("change", function () {
      state.config.period = Number(this.value) || 28;
      save();
      if (tokenValid()) sync(true);
      else if (!isDemo()) toast("Tocá Actualizar para traer los últimos " + state.config.period + " días.");
    });

    // Abrir detalle desde barras, "qué hacer" y tabla
    document.addEventListener("click", function (ev) {
      var t = ev.target.closest("[data-video]");
      if (!t || t.closest("#detail")) return;
      if (t.closest("#bars, #todo, #vtbody")) openDetail(t.getAttribute("data-video"));
    });

    // Cerrar diálogos
    $all("dialog").forEach(function (dlg) {
      dlg.addEventListener("click", function (ev) {
        if (ev.target === dlg || ev.target.closest("[data-close]")) dlg.close();
      });
    });
    $("#detail").addEventListener("close", function () { openVideoId = null; });

    $("#detailBody").addEventListener("click", function (ev) {
      var b = ev.target.closest('[data-action="rec"]');
      if (b) runRec(b.getAttribute("data-video"));
    });

    $("#strategyBtn").addEventListener("click", runStrategy);

    // Ideas
    $("#ideaForm").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var text = $("#ideaText").value.trim();
      if (!text) return;
      state.ideas.push({ id: uid(), text: text, pilar: $("#ideaPilar").value, prio: $("#ideaPrio").value, stage: 0, created: Date.now(), dev: null });
      save();
      $("#ideaText").value = "";
      renderIdeas();
      toast("Idea agregada.");
      $("#ideaText").focus();
    });

    $("#board").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-action]");
      if (!b) return;
      var id = b.getAttribute("data-id"), it = ideaById(id), act = b.getAttribute("data-action");
      if (!it) return;
      var refocus = null;
      if (act === "idea-prev" || act === "idea-next") {
        it.stage = Math.min(STAGES.length - 1, Math.max(0, (it.stage || 0) + (act === "idea-next" ? 1 : -1)));
        save();
        refocus = act;
      } else if (act === "idea-del") {
        confirmingIdea = id; refocus = "idea-del-no";
      } else if (act === "idea-del-no") {
        confirmingIdea = null; refocus = "idea-del";
      } else if (act === "idea-del-yes") {
        state.ideas = state.ideas.filter(function (x) { return x.id !== id; });
        confirmingIdea = null;
        save();
        toast("Idea borrada.");
      } else if (act === "idea-dev") {
        runIdeaDev(id);
        return;
      }
      renderIdeas();
      if (refocus) {
        var nb = $('.idea[data-id="' + id + '"] [data-action="' + refocus + '"]');
        if (nb && !nb.disabled) nb.focus();
        else { var any = $('.idea[data-id="' + id + '"] button:not(:disabled)'); if (any) any.focus(); }
      }
    });

    // Ficha
    $("#fichaForm").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var f = ev.currentTarget;
      FICHA_FIELDS.forEach(function (k) { state.ficha[k] = f.elements[k].value.trim(); });
      state.ficha.savedAt = Date.now();
      if (save()) toast("Ficha guardada.");
      renderFicha();
      renderPilarSelect();
    });

    // Ajustes
    $("#settingsForm").addEventListener("submit", saveSettings);
    $("#backupBtn").addEventListener("click", downloadBackup);
    $("#restoreInput").addEventListener("change", function () {
      restoreBackup(this.files && this.files[0]);
      this.value = "";
    });
    $("#logoutBtn").addEventListener("click", logout);

    // Refresco
    setInterval(function () { maybeAutoRefresh(); renderHeader(); }, 60000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { maybeAutoRefresh(); renderHeader(); } });

    // Preparar el cliente de Google apenas cargue, para que el clic abra la ventana sin demora.
    waitForGis(15000).then(ensureTokenClient, function () { /* se reintenta al tocar Conectar */ });
  }

  /* =========================================================
     Inicio
     ========================================================= */
  bind();
  route();
  renderAll();
  if (state.sync && state.sync.at && state.videos.length && state.sync.ctrOk === false) {
    showNotice("Las impresiones y el CTR no están disponibles para tu cuenta en la API de YouTube Analytics. El resto de las métricas funciona igual.", "info");
  }
})();
