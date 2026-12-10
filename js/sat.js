/* Módulo satelital: pérdida de cobertura (Hansen/UMD vía GFW), comparación Sentinel-2 (EOX)
   y detección de caídas de NDVI con escenas Sentinel-2 L2A (Earth Search / AWS). Todo gratuito y sin claves. */
'use strict';
window.SAT = (function () {
  const V = window.__VISOR; if (!V) return {};
  const { S, D, map, fmt, esc, dn, rn } = V;
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
  const GFW_ENC = (z, x, y) => `https://tiles.globalforestwatch.org/umd_tree_cover_loss/latest/tcd_30/${z}/${x}/${y}.png`;
  const GFW_MIN = 2001, GFW_MAX = 2025;
  const EOX_YEARS = [2016, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
  const eoxLayer = y => y === 2016 ? 's2cloudless_3857' : `s2cloudless-${y}_3857`;
  const eoxUrl = y => `https://tiles.maps.eox.at/wmts/1.0.0/${eoxLayer(y)}/default/g/{z}/{y}/{x}.jpg`;
  const eoxAttr = y => `Sentinel-2 cloudless ${y} – s2maps.eu, EOX IT Services GmbH (contiene datos Copernicus Sentinel modificados)`;
  const STAC = 'https://earth-search.aws.element84.com/v1/search';
  const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  const netMsg = e => /fetch|network|NetworkError/i.test(String(e && e.message)) ? 'No se pudo conectar con el servicio de imágenes. Verifique la conexión a internet o si la red institucional bloquea earth-search.aws.element84.com, sentinel-cogs.s3.us-west-2.amazonaws.com o tiles.globalforestwatch.org.' : (e.message || String(e));
  function prog(id, frac, txt) {
    const el = $(id); el.hidden = frac == null;
    if (frac == null) return;
    el.querySelector('div').style.width = Math.round(frac * 100) + '%'; el.querySelector('span').textContent = txt || '';
  }
  async function pool(items, n, fn) {
    let i = 0; const run = async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } };
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
  }
  async function decodePNG(url) {
    const r = await fetch(url); if (!r.ok) { if (r.status === 404) return null; throw new Error('HTTP ' + r.status); }
    const bmp = await createImageBitmap(await r.blob());
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
    return { w: bmp.width, h: bmp.height, d: x.getImageData(0, 0, bmp.width, bmp.height).data };
  }

  // =====================================================================
  // 1. Hansen/UMD – pérdida anual de cobertura arbórea
  // =====================================================================
  function initGFW() {
    const yrs = []; for (let y = GFW_MIN; y <= GFW_MAX; y++) yrs.push(`<option>${y}</option>`);
    $('#gfwY0').innerHTML = yrs.join(''); $('#gfwY1').innerHTML = yrs.join('');
    $('#gfwY0').value = Math.max(GFW_MIN, Math.min(S.y0, GFW_MAX)); $('#gfwY1').value = GFW_MAX;
    S.gfwYears = [+$('#gfwY0').value, +$('#gfwY1').value];
    const onYears = () => {
      let a = +$('#gfwY0').value, b = +$('#gfwY1').value; if (a > b) { b = a; $('#gfwY1').value = b; }
      S.gfwYears = [a, b];
      if (map.getSource('gfw')) map.getSource('gfw').setTiles([V.gfwUrl()]);
      if (S.loss) { S.loss.y0 = a; S.loss.y1 = b; V.aggregateLoss(); V.refresh(true); renderGFW(); }
    };
    $('#gfwY0').onchange = onYears; $('#gfwY1').onchange = onYears;
    $('#gfwShow').onchange = () => map.getLayer('gfw') && map.setLayoutProperty('gfw', 'visibility', $('#gfwShow').checked ? 'visible' : 'none');
    $('#gfwOp').oninput = () => map.getLayer('gfw') && map.setPaintProperty('gfw', 'raster-opacity', +$('#gfwOp').value);
    $('#gfwCalc').onclick = planGFW;
  }

  // Regiones del norte, con poca cobertura arbórea (formaciones xerofíticas): Hansen aporta poco
  const NORTE = new Set([15, 1, 2, 3, 4]);
  const GFW_Z = 11, GFW_N = 2 ** GFW_Z, SEG_TESELA = 0.45, CONC = 6;
  const tX = lon => Math.floor((lon + 180) / 360 * GFW_N);
  const tY = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * GFW_N); };
  const tLat = t => Math.atan(Math.sinh(Math.PI * (1 - 2 * t / GFW_N))) * 180 / Math.PI;
  const comFeat = c => S.comunas && S.comunas.features.find(f => f.properties.com === c);
  const IDBK = reg => 'gfw-z11-reg-' + reg;
  const tiempo = s => s < 90 ? Math.round(s) + ' s' : (s / 60).toFixed(1).replace('.', ',') + ' min';

  /** Teselas z11 que tocan las comunas en alcance, agrupadas por región (una tesela de borde puede estar en dos). */
  function gfwPlan() {
    const porReg = new Map(), todas = new Set();
    S.scope.coms.forEach(c => {
      const f = comFeat(c); if (!f) return;
      const b = f._bbox || (f._bbox = GEO.bboxOf(f.geometry)), reg = V.regOfCom(c), polys = GEO.polysOf(f.geometry);
      const set = porReg.get(reg) || porReg.set(reg, new Set()).get(reg);
      for (let x = tX(b[0]); x <= tX(b[2]); x++) for (let y = tY(b[3]); y <= tY(b[1]); y++) {
        // Se descartan las teselas de la caja envolvente que no tocan el polígono (mar, otras comunas)
        const lon0 = x / GFW_N * 360 - 180, lon1 = (x + 1) / GFW_N * 360 - 180, la0 = tLat(y + 1), la1 = tLat(y);
        const esq = [[(lon0 + lon1) / 2, (la0 + la1) / 2], [lon0, la0], [lon1, la0], [lon0, la1], [lon1, la1]];
        const toca = esq.some(p => GEO.pipGeom(p, f.geometry)) || polys.some(pl => pl[0].some(q => q[0] >= lon0 && q[0] <= lon1 && q[1] >= la0 && q[1] <= la1));
        if (toca) { set.add(x + '/' + y); todas.add(x + '/' + y); }
      }
    });
    return { porReg, todas };
  }

  /** Paso 1: muestra cuántas teselas hay que descargar y cuánto tardará, antes de empezar. */
  async function planGFW() {
    if (!S.comunas) { $('#gfwRes').innerHTML = '<p class="hint">Se requieren los límites comunales.</p>'; return; }
    $('#gfwRes').innerHTML = '<p class="hint">Calculando las teselas necesarias…</p>';
    const plan = gfwPlan(), regs = [...plan.porReg.keys()], cache = {};
    for (const r of regs) { const c = await GEO.IDB.get(IDBK(r)); cache[r] = c && c.tiles ? c : { tiles: {} }; }
    let enCache = 0; plan.todas.forEach(k => { if (regs.some(r => cache[r].tiles[k])) enCache++; });
    const faltan = plan.todas.size - enCache, seg = faltan * SEG_TESELA;
    const norte = regs.filter(r => NORTE.has(r));
    $('#gfwRes').innerHTML = `<div class="plan">
      <p><strong>Alcance:</strong> ${esc(V.scopeTitle())}<br>
      <strong>${fmt(plan.todas.size)}</strong> teselas (z11, ≈ 30 m) · ${fmt(enCache)} ya guardadas en este navegador · <strong>${fmt(faltan)}</strong> por descargar${faltan ? ' (≈ ' + tiempo(seg) + ')' : ''}.</p>
      ${norte.length ? `<p class="hint">⚠ ${norte.map(r => esc(rn(r))).join(', ')}: Hansen/UMD detecta mal la pérdida en formaciones xerofíticas y matorrales de baja cobertura. Úselo con cautela en el norte.</p>` : ''}
      ${S.scope.nivel === 'nacional' ? '<p class="hint">⚠ Está calculando para todo el país. Considere filtrar una o más regiones.</p>' : ''}
      <div class="chk-inline"><button class="btn accent" id="gfwGo">${faltan ? 'Descargar y calcular' : 'Calcular con los datos guardados'}</button><button class="btn" id="gfwNo">Cancelar</button></div></div>`;
    $('#gfwNo').onclick = () => { $('#gfwRes').innerHTML = ''; };
    $('#gfwGo').onclick = () => calcGFW(plan, cache);
  }

  /** Paso 2: descarga con concurrencia limitada, progreso y cancelación; guarda por región en IndexedDB. */
  async function calcGFW(plan, cache) {
    const btn = $('#gfwCalc'); btn.disabled = true;
    const ctl = { cancel: false };
    $('#gfwRes').innerHTML = '<div class="chk-inline"><button class="btn" id="gfwStop">Cancelar descarga</button></div>';
    $('#gfwStop').onclick = () => { ctl.cancel = true; $('#gfwStop').disabled = true; $('#gfwStop').textContent = 'Cancelando…'; };
    try {
      // Máscara: píxeles dentro de alguna comuna de Chile (celdas de 0,01°, con prefiltro por caja)
      const feats = S.comunas.features;
      feats.forEach(f => { f._bbox = f._bbox || GEO.bboxOf(f.geometry); });
      const cellM = new Map();
      const enChile = (lon, lat) => {
        const k = Math.floor(lon * 100) + ',' + Math.floor(lat * 100);
        let v = cellM.get(k);
        if (v === undefined) { const c = [(Math.floor(lon * 100) + 0.5) / 100, (Math.floor(lat * 100) + 0.5) / 100]; v = feats.some(f => GEO.inBox(c, f._bbox, 0.006) && GEO.pipGeom(c, f.geometry)); cellM.set(k, v); }
        return v;
      };
      const regsDe = {}; plan.porReg.forEach((set, r) => set.forEach(k => { (regsDe[k] = regsDe[k] || []).push(r); }));
      const faltan = [...plan.todas].filter(k => !regsDe[k].some(r => cache[r].tiles[k]));
      let done = 0, fails = 0; const t0 = performance.now();
      if (faltan.length) prog('#gfwProg', 0, `Descargando ${faltan.length} teselas…`);
      await pool(faltan, CONC, async k => {
        if (ctl.cancel) return;
        const [x, y] = k.split('/').map(Number);
        try {
          const img = await decodePNG(GFW_ENC(GFW_Z, x, y));
          const LON = [], LAT = [], HA = [], YR = [];
          if (img) {
            const { w, h, d } = img;
            for (let py = 0; py < h; py++) {
              const Y = (y + (py + 0.5) / h) / GFW_N, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * Y))) * 180 / Math.PI;
              const px_m = 2 * Math.PI * 6378137 * Math.cos(lat * Math.PI / 180) / (GFW_N * w), pxHa = px_m * px_m / 1e4;
              for (let px = 0; px < w; px++) {
                const o = (py * w + px) * 4, B = d[o + 2], R = d[o], A = d[o + 3];
                if (!A || !B || !R || B > 40) continue;
                const lon = (x + (px + 0.5) / w) / GFW_N * 360 - 180;
                if (!enChile(lon, lat)) continue;
                LON.push(lon); LAT.push(lat); HA.push(pxHa * R / 255); YR.push(2000 + B);
              }
            }
          }
          const t = { lon: Float32Array.from(LON), lat: Float32Array.from(LAT), ha: Float32Array.from(HA), year: Uint16Array.from(YR) };
          regsDe[k].forEach(r => { cache[r].tiles[k] = t; });
        } catch (e) { fails++; console.warn('GFW', x, y, e); }
        done++;
        const el = (performance.now() - t0) / 1000;
        prog('#gfwProg', done / faltan.length, `Teselas ${done}/${faltan.length} · quedan ≈ ${tiempo(el / done * (faltan.length - done))}`);
      });
      // Se guarda por región también si se canceló: lo descargado no se pierde
      if (faltan.length) for (const r of plan.porReg.keys()) { cache[r].fecha = new Date().toISOString().slice(0, 10); await GEO.IDB.set(IDBK(r), cache[r]); }
      if (ctl.cancel) throw new Error('Descarga cancelada. Las teselas ya descargadas quedaron guardadas; vuelva a calcular para completar.');
      // Unir las teselas del alcance (las de borde, una sola vez)
      const parts = [];
      plan.todas.forEach(k => { const r = regsDe[k].find(r => cache[r].tiles[k]); if (r != null) parts.push(cache[r].tiles[k]); });
      const n = parts.reduce((a, t) => a + t.lon.length, 0);
      if (!n) throw new Error(fails ? 'No se pudieron descargar las teselas de Global Forest Watch.' : 'No se detectaron píxeles de pérdida en el alcance.');
      const L = { n, lon: new Float32Array(n), lat: new Float32Array(n), ha: new Float32Array(n), year: new Uint16Array(n) };
      let o = 0; parts.forEach(t => { L.lon.set(t.lon, o); L.lat.set(t.lat, o); L.ha.set(t.ha, o); L.year.set(t.year, o); o += t.lon.length; });
      S.loss = Object.assign(L, { y0: S.gfwYears[0], y1: S.gfwYears[1], partial: fails > 0, tiles: plan.todas.size, fails, coms: new Set(S.scope.coms) });
      V.aggregateLoss(); V.refresh(true);
      prog('#gfwProg', null);
      renderGFW();
    } catch (e) {
      prog('#gfwProg', null); $('#gfwRes').innerHTML = `<p class="hint">✕ ${esc(netMsg(e))}</p>`;
    } finally { btn.disabled = false; }
  }

  let gfwChart = null;
  function renderGFW() {
    const A = S.lossAgg;
    if (!A) { if (S.loss) $('#gfwRes').innerHTML = '<p class="hint">La pérdida se calculó para otro alcance. Vuelva a calcularla para las comunas filtradas (lo ya descargado se reutiliza).</p>'; return; }
    const st = S.stats, years = []; for (let y = S.loss.y0; y <= S.loss.y1; y++) years.push(y);
    const tot = years.reduce((a, y) => a + (A.byYear[y] || 0), 0);
    let noRec = 0, secNoRec = 0; st.forEach((x, i) => { if (x.scope && x.n === 0) noRec += x.loss; if (x.lossNoRec) secNoRec++; });
    const coms = Object.entries(A.byCom).sort((a, b) => b[1] - a[1]);
    $('#gfwRes').innerHTML = `
      <div class="res-kpi"><div><b>${fmt(tot, 0)} ha</b><span>pérdida ${S.loss.y0}–${S.loss.y1}</span></div>
      <div><b>${fmt(tot ? noRec / tot * 100 : 0)} %</b><span>ocurre en sectores sin registros</span></div>
      <div><b>${fmt(noRec, 0)} ha</b><span>en sectores sin fiscalizaciones</span></div>
      <div><b>${secNoRec}</b><span>sectores sin registros con ≥ ${S.lossMinHa || 2} ha</span></div></div>
      ${S.loss.partial ? `<p class="hint">⚠ ${S.loss.fails} de ${S.loss.tiles} teselas no se descargaron; resultados parciales.</p>` : ''}
      <div class="mini-chart"><canvas id="gfwChart"></canvas></div>
      <table class="tbl"><thead><tr><th>Comuna</th><th>Pérdida (ha)</th><th>Sin registros (ha)</th></tr></thead><tbody>
      ${coms.slice(0, 40).map(([c, ha]) => `<tr><td>${dn(c)}</td><td>${fmt(ha, 0)}</td><td>${fmt(S.comStats[c] ? S.comStats[c].lossNoRecHa : 0, 0)}</td></tr>`).join('')}</tbody></table>
      <div class="chk-inline" style="margin-top:8px"><button class="btn" id="gfwColor">Colorear sectores por pérdida</button><button class="btn" id="gfwList">Ver sectores sin registros</button></div>
      <p class="hint">Superficie estimada desde las teselas de GFW (≈30 m). Incluye cosechas de plantaciones, incendios y otras causas: no distingue legalidad.</p>`;
    if (gfwChart) gfwChart.destroy();
    gfwChart = new Chart($('#gfwChart'), { type: 'bar', data: { labels: years.map(String), datasets: [{ label: 'Pérdida (ha)', data: years.map(y => Math.round(A.byYear[y] || 0)), backgroundColor: '#e24d8b', borderRadius: 3, borderSkipped: 'start', maxBarThickness: 16 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => fmt(c.raw) + ' ha' } } }, scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } }, y: { beginAtZero: true, grid: { color: '#26313d' } } } } });
    $('#gfwColor').onclick = () => { $('#hexColor').value = 'loss'; $('#hexColor').dispatchEvent(new Event('change')); };
    $('#gfwList').onclick = () => { V.switchTab('prioridad'); setTimeout(() => $('#listLoss').scrollIntoView({ behavior: 'smooth' }), 50); };
  }

  // =====================================================================
  // 2. Comparación Sentinel-2 cloudless (deslizador)
  // =====================================================================
  function ensureEox(year, m, prefix) {
    year = +year; const id = prefix + 'eox-' + year;
    if (m.getLayer(id)) return id;
    if (!m.getSource('src-eox-' + year)) m.addSource('src-eox-' + year, { type: 'raster', tiles: [eoxUrl(year)], tileSize: 256, attribution: eoxAttr(year), maxzoom: 17 });
    const before = m.getLayer('hillshade') ? 'hillshade' : (m.getLayer('com-fill') ? 'com-fill' : undefined);
    m.addLayer({ id, type: 'raster', source: 'src-eox-' + year, layout: { visibility: 'none' } }, before);
    return id;
  }
  let map2 = null, swOn = false, swPos = 0.5, prevBase = null;
  function initSwipe() {
    const opts = EOX_YEARS.map(y => `<option value="${y}">${y}</option>`).join('');
    $('#swA').innerHTML = opts; $('#swB').innerHTML = opts; $('#swA').value = 2018; $('#swB').value = 2025;
    $('#swToggle').onclick = () => swOn ? stopSwipe() : startSwipe();
    $('#swA').onchange = () => swOn && setSwipeA(); $('#swB').onchange = () => swOn && setSwipeB();
    const h = $('#swipe .swipe-handle');
    h.addEventListener('pointerdown', e => {
      h.setPointerCapture(e.pointerId);
      const mv = ev => { const r = $('.mapwrap').getBoundingClientRect(); swPos = Math.min(0.98, Math.max(0.02, (ev.clientX - r.left) / r.width)); placeSwipe(); };
      const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); };
      h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
    });
  }
  function placeSwipe() { $('#swipe').style.left = swPos * 100 + '%'; $('#map2').style.clipPath = `inset(0 0 0 ${swPos * 100}%)`; }
  function setSwipeA() {
    const id = ensureEox($('#swA').value, map, 'sw-');
    map.getStyle().layers.filter(l => l.id.startsWith('sw-')).forEach(l => map.setLayoutProperty(l.id, 'visibility', l.id === id ? 'visible' : 'none'));
    $('#swLabA').textContent = '◀ ' + $('#swA').value;
  }
  function setSwipeB() {
    const y = +$('#swB').value;
    if (map2.getSource('eox')) { map2.getSource('eox').setTiles([eoxUrl(y)]); }
    $('#swLabB').textContent = y + ' ▶';
  }
  const syncMap2 = () => map2 && map2.jumpTo({ center: map.getCenter(), zoom: map.getZoom() });
  function startSwipe(yA, yB) {
    if (yA) $('#swA').value = yA; if (yB) $('#swB').value = yB;
    prevBase = $('#basemap').value;
    map.getStyle().layers.filter(l => l.id.startsWith('bm-')).forEach(l => map.setLayoutProperty(l.id, 'visibility', 'none'));
    setSwipeA();
    $('#map2').hidden = false; $('#swipe').hidden = false;
    if (!map2) {
      map2 = new maplibregl.Map({
        container: 'map2', interactive: false, attributionControl: false, preserveDrawingBuffer: true,
        style: { version: 8, sources: { eox: { type: 'raster', tiles: [eoxUrl(+$('#swB').value)], tileSize: 256, maxzoom: 17 }},
          layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0d1218' } }, { id: 'eox', type: 'raster', source: 'eox' }] },
        center: map.getCenter(), zoom: map.getZoom()
      });
      map2.on('load', syncMap2); map2.on('error', () => {});
      map.on('move', syncMap2);
    } else { setSwipeB(); syncMap2(); setTimeout(() => map2.resize(), 0); }
    $('#swLabB').textContent = $('#swB').value + ' ▶';
    placeSwipe(); swOn = true; $('#swToggle').textContent = 'Desactivar comparación';
  }
  function stopSwipe() {
    $('#map2').hidden = true; $('#swipe').hidden = true; swOn = false;
    map.getStyle().layers.filter(l => l.id.startsWith('sw-')).forEach(l => map.setLayoutProperty(l.id, 'visibility', 'none'));
    V.setBasemap(prevBase || 'dark'); $('#swToggle').textContent = 'Activar comparación';
  }

  // =====================================================================
  // 3. Detección de caídas de NDVI con Sentinel-2 L2A
  // =====================================================================
  let ND = null; // último resultado
  function initNDVI() {
    const ys = []; for (let y = 2017; y <= 2026; y++) ys.push(`<option value="${y}">${y}</option>`);
    $('#ndA').innerHTML = ys.join(''); $('#ndB').innerHTML = ys.join(''); $('#ndA').value = 2019; $('#ndB').value = 2026;
    $('#ndRun').onclick = runNDVI;
    $('#ndGain').onchange = () => ND && drawOverlay();
    const yl = () => { $('#ndA').title = $('#ndB').title = seasonLabel(+$('#ndA').value); };
    $('#ndSeason').onchange = yl; yl();
  }
  function seasonRange(year) {
    const s = $('#ndSeason').value;
    if (s === '12-3') return [`${year - 1}-12-01T00:00:00Z`, `${year}-03-31T23:59:59Z`];
    if (s === '1-2') return [`${year}-01-01T00:00:00Z`, `${year}-02-28T23:59:59Z`];
    return [`${year - 1}-11-01T00:00:00Z`, `${year}-04-30T23:59:59Z`];
  }
  function seasonLabel(year) { const r = seasonRange(year); const f = d => MESES_L[+d.slice(5, 7) - 1].slice(0, 3) + ' ' + d.slice(0, 4); return `${f(r[0])} – ${f(r[1])}`; }

  function analysisArea() {
    const c = map.getCenter(), z = map.getZoom(), el = map.getCanvas();
    const mpp = 156543.03392 * Math.cos(c.lat * Math.PI / 180) / Math.pow(2, z);
    let hw = el.clientWidth / 2 * mpp * 0.9, hh = el.clientHeight / 2 * mpp * 0.9;
    const MAX = 15000; hw = Math.min(hw, MAX); hh = Math.min(hh, MAX);
    return { c: [c.lng, c.lat], hw, hh };
  }
  async function stacSearch(bboxLL, range, cloud) {
    const body = { collections: ['sentinel-2-l2a'], bbox: bboxLL, datetime: range.join('/'), limit: 40, query: { 'eo:cloud_cover': { lt: cloud } }, sortby: [{ field: 'properties.eo:cloud_cover', direction: 'asc' }] };
    const r = await fetch(STAC, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error('Búsqueda de escenas falló (HTTP ' + r.status + ')');
    const j = await r.json(); return j.features || [];
  }
  const bandInfo = a => { const b = (a['raster:bands'] || [])[0] || {}; return { scale: b.scale ?? 0.0001, offset: b.offset ?? 0 }; };
  const tiffCache = new Map();
  const openTiff = url => { if (!tiffCache.has(url)) tiffCache.set(url, GeoTIFF.fromUrl(url)); return tiffCache.get(url); };

  async function composite(grid, items, label, p0, p1) {
    const { W, H, res, x0, y1 } = grid, ndvi = new Float32Array(W * H).fill(NaN), used = [];
    let need = W * H;
    for (let k = 0; k < items.length && need > W * H * 0.01; k++) {
      const it = items[k];
      prog('#ndProg', p0 + (p1 - p0) * k / items.length, `${label}: escena ${k + 1}/${items.length} (${it.properties.datetime.slice(0, 10)}, nubes ${fmt(it.properties['eo:cloud_cover'])} %)`);
      try {
        const [tR, tN, tS] = await Promise.all([openTiff(it.assets.red.href), openTiff(it.assets.nir.href), openTiff(it.assets.scl.href)]);
        const ib = (await tR.getImage()).getBoundingBox();
        const c0 = Math.max(0, Math.ceil((ib[0] - x0) / res)), c1 = Math.min(W, Math.floor((ib[2] - x0) / res));
        const r0 = Math.max(0, Math.ceil((y1 - ib[3]) / res)), r1 = Math.min(H, Math.floor((y1 - ib[1]) / res));
        if (c1 - c0 < 2 || r1 - r0 < 2) continue;
        let pending = 0; for (let r = r0; r < r1; r += 4) for (let c = c0; c < c1; c += 4) if (isNaN(ndvi[r * W + c])) pending++;
        if (!pending) continue;
        const bbox = [x0 + c0 * res, y1 - r1 * res, x0 + c1 * res, y1 - r0 * res], w = c1 - c0, h = r1 - r0;
        const opt = { bbox, width: w, height: h, resampleMethod: 'nearest' };
        const [R, N, Sc] = await Promise.all([tR.readRasters(opt), tN.readRasters(opt), tS.readRasters(opt)]);
        const br = bandInfo(it.assets.red), bn = bandInfo(it.assets.nir), red = R[0], nir = N[0], scl = Sc[0];
        let filled = 0;
        for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
          const o = (r0 + r) * W + (c0 + c); if (!isNaN(ndvi[o])) continue;
          const q = r * w + c, s = scl[q];
          if (!(s === 4 || s === 5 || s === 7) || !red[q] || !nir[q]) continue;
          const rr = Math.max(1e-4, red[q] * br.scale + br.offset), nn = Math.max(1e-4, nir[q] * bn.scale + bn.offset);
          ndvi[o] = (nn - rr) / (nn + rr); filled++;
        }
        need -= filled;
        if (filled) used.push({ id: it.id, date: it.properties.datetime.slice(0, 10), cloud: it.properties['eo:cloud_cover'], pct: filled / (W * H) });
      } catch (e) { console.warn('Escena', it.id, e); }
    }
    return { ndvi, used, valid: 1 - need / (W * H) };
  }

  async function runNDVI() {
    const btn = $('#ndRun'); btn.disabled = true; $('#ndRes').innerHTML = '';
    try {
      if (typeof GeoTIFF === 'undefined') throw new Error('No se cargó el lector GeoTIFF.');
      const yA = +$('#ndA').value, yB = +$('#ndB').value; if (yA === yB) throw new Error('Elija temporadas distintas.');
      const area = analysisArea(), zone = GEO.utmZone(area.c[0]), epsg = 32700 + zone; // 12 Pascua, 17 Juan Fernández, 18/19 continente
      const utm = `+proj=utm +zone=${zone} +south +datum=WGS84 +units=m +no_defs`;
      const cu = proj4('EPSG:4326', utm, area.c);
      let x0 = cu[0] - area.hw, x1 = cu[0] + area.hw, y0 = cu[1] - area.hh, y1 = cu[1] + area.hh;
      const res = Math.max(10, Math.ceil(Math.max(x1 - x0, y1 - y0) / 1600 / 10) * 10);
      x0 = Math.floor(x0 / res) * res; y1 = Math.ceil(y1 / res) * res;
      const W = Math.round((x1 - x0) / res), H = Math.round((y1 - y0) / res);
      const grid = { W, H, res, x0, y1, utm, epsg };
      const corners = [[x0, y1], [x0 + W * res, y1], [x0 + W * res, y1 - H * res], [x0, y1 - H * res]].map(p => proj4(utm, 'EPSG:4326', p));
      const bboxLL = [Math.min(...corners.map(p => p[0])), Math.min(...corners.map(p => p[1])), Math.max(...corners.map(p => p[0])), Math.max(...corners.map(p => p[1]))];
      drawBox(corners);
      const cloud = +$('#ndCloud').value;
      prog('#ndProg', 0.02, 'Buscando escenas Sentinel-2…');
      const [iA, iB] = await Promise.all([stacSearch(bboxLL, seasonRange(yA), cloud), stacSearch(bboxLL, seasonRange(yB), cloud)]);
      const fA = iA.filter(i => i.properties['proj:epsg'] === epsg).slice(0, 8), fB = iB.filter(i => i.properties['proj:epsg'] === epsg).slice(0, 8);
      if (!fA.length || !fB.length) throw new Error(`No hay escenas con nubosidad < ${cloud} % para ${!fA.length ? 'la temporada ' + yA : 'la temporada ' + yB}. Pruebe otra temporada o más nubosidad.`);
      const A = await composite(grid, fA, `Temporada ${yA}`, 0.05, 0.5);
      const B = await composite(grid, fB, `Temporada ${yB}`, 0.5, 0.92);
      prog('#ndProg', 0.95, 'Clasificando cambios…');
      const tm = +$('#ndTm').value, ts = +$('#ndTs').value, minHa = +$('#ndMin').value, pxHa = res * res / 1e4;
      const cls = new Uint8Array(W * H); // 0 sin dato, 1 sin cambio, 2 moderada, 3 severa, 4 aumento
      let both = 0, haM = 0, haS = 0;
      for (let i = 0; i < W * H; i++) {
        const a = A.ndvi[i], b = B.ndvi[i]; if (isNaN(a) || isNaN(b)) continue; both++;
        const d = b - a;
        if (a >= 0.45 && d <= -ts) { cls[i] = 3; haS += pxHa; }
        else if (a >= 0.45 && d <= -tm) { cls[i] = 2; haM += pxHa; }
        else if (d >= tm && b >= 0.45) cls[i] = 4; else cls[i] = 1;
      }
      // Parches (conectividad 8)
      const lab = new Int32Array(W * H), patches = []; let nl = 0;
      const stack = new Int32Array(W * H);
      for (let i = 0; i < W * H; i++) {
        if (lab[i] || (cls[i] !== 2 && cls[i] !== 3)) continue;
        nl++; let sp = 0; stack[sp++] = i; lab[i] = nl;
        let cnt = 0, sev = 0, sx = 0, sy = 0, sd = 0, sa = 0, sb = 0;
        while (sp) {
          const k = stack[--sp], r = (k / W) | 0, c = k - r * W;
          cnt++; if (cls[k] === 3) sev++; sx += c; sy += r; sd += B.ndvi[k] - A.ndvi[k]; sa += A.ndvi[k]; sb += B.ndvi[k];
          for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue;
            const j = rr * W + cc; if (!lab[j] && (cls[j] === 2 || cls[j] === 3)) { lab[j] = nl; stack[sp++] = j; }
          }
        }
        const ha = cnt * pxHa; if (ha < minHa) continue;
        const ll = proj4(utm, 'EPSG:4326', [x0 + (sx / cnt + 0.5) * res, y1 - (sy / cnt + 0.5) * res]);
        patches.push({ id: patches.length + 1, lon: ll[0], lat: ll[1], ha, sev: sev / cnt, dndvi: sd / cnt, ndviA: sa / cnt, ndviB: sb / cnt });
      }
      // Cruce con fiscalizaciones
      const maxD = +$('#ndDist').value, [kx, ky] = GEO.mPerDeg(area.c[1]);
      const dLon = (area.hw + 30000) / kx, dLat = (area.hh + 30000) / ky;
      const recs = D.filter(r => r._has && Math.abs(r.lon - area.c[0]) <= dLon && Math.abs(r.lat - area.c[1]) <= dLat);
      patches.forEach(p => {
        let best = null, bd = Infinity;
        recs.forEach(r => { const dx = (r.lon - p.lon) * kx, dy = (r.lat - p.lat) * ky, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = r; } });
        p.near = best; p.dist = best ? GEO.haversine([p.lon, p.lat], [best.lon, best.lat]) : Infinity;
        p.hasRec = !!best && p.dist <= maxD && best.y >= yA - 1;
        const si = V.sectorOfLL(p.lon, p.lat); p.sec = si; p.secName = si >= 0 ? S.sectors[si].name : ''; p.h3 = si >= 0 ? S.sectors[si].h3 || '' : '';
        p.com = si >= 0 ? S.sectors[si].com : (best ? best.com : '');
      });
      patches.sort((a, b) => b.ha - a.ha);
      ND = { grid, corners, cls, A, B, yA, yB, patches, haM, haS, valid: both / (W * H), res, season: $('#ndSeason').value, tm, ts, minHa, maxD };
      drawOverlay(); drawPatches(); renderNDVI();
      prog('#ndProg', null);
    } catch (e) {
      console.error(e); prog('#ndProg', null); $('#ndRes').innerHTML = `<p class="hint">✕ ${esc(netMsg(e))}</p>`;
    } finally { btn.disabled = false; }
  }

  function drawBox(corners) {
    const fc = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [corners.concat([corners[0]])] } }] };
    if (map.getSource('nd-box')) map.getSource('nd-box').setData(fc);
    else { map.addSource('nd-box', { type: 'geojson', data: fc }); map.addLayer({ id: 'nd-box', type: 'line', source: 'nd-box', paint: { 'line-color': '#ffffff', 'line-width': 1.5, 'line-dasharray': [3, 2] } }); }
  }
  function drawOverlay() {
    const { grid, cls, corners } = ND, { W, H } = grid, gain = $('#ndGain').checked;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d'), im = cx.createImageData(W, H), d = im.data;
    for (let i = 0; i < W * H; i++) {
      const c = cls[i], o = i * 4;
      if (c === 3) { d[o] = 217; d[o + 1] = 56; d[o + 2] = 30; d[o + 3] = 235; }
      else if (c === 2) { d[o] = 255; d[o + 1] = 180; d[o + 2] = 94; d[o + 3] = 215; }
      else if (c === 4 && gain) { d[o] = 10; d[o + 1] = 172; d[o + 2] = 35; d[o + 3] = 150; }
    }
    cx.putImageData(im, 0, 0);
    const url = cv.toDataURL('image/png');
    if (map.getSource('nd-ov')) map.getSource('nd-ov').updateImage({ url, coordinates: corners });
    else {
      map.addSource('nd-ov', { type: 'image', url, coordinates: corners });
      map.addLayer({ id: 'nd-ov', type: 'raster', source: 'nd-ov', paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, map.getLayer('pts') ? 'pts' : undefined);
    }
  }
  function drawPatches() {
    const fc = { type: 'FeatureCollection', features: ND.patches.map((p, k) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { k, ha: p.ha, rec: p.hasRec ? 1 : 0 } })) };
    if (map.getSource('nd-patches')) map.getSource('nd-patches').setData(fc);
    else {
      map.addSource('nd-patches', { type: 'geojson', data: fc });
      map.addLayer({ id: 'loss-pt', type: 'circle', source: 'nd-patches', paint: {
        'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'ha']], 0, 5, 3, 9, 8, 16],
        'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 2.5,
        'circle-stroke-color': ['case', ['==', ['get', 'rec'], 1], '#c9d1dc', '#e24d8b'], 'circle-pitch-alignment': 'map' } });
      map.on('click', 'loss-pt', e => { const k = e.features[0].properties.k; patchPopup(k); });
      map.on('mouseenter', 'loss-pt', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'loss-pt', () => { map.getCanvas().style.cursor = ''; });
    }
  }
  function nearestEox(seasonYear) { // temporada de verano "año Y" ≈ mosaico EOX del año Y-1 (dic) o Y
    const target = seasonYear - 1; let best = EOX_YEARS[0];
    EOX_YEARS.forEach(y => { if (Math.abs(y - target) < Math.abs(best - target)) best = y; }); return best;
  }
  function patchPopup(k) {
    const p = ND.patches[k], r = p.near;
    V.showPopup([p.lon, p.lat], `<div class="pop"><h4>Pérdida NDVI #${p.id}</h4>
      <span class="tag" style="background:${p.hasRec ? '#c9d1dc' : '#e24d8b'}">${p.hasRec ? 'Con fiscalización cercana' : 'Sin fiscalización cercana'}</span>
      <dl><dt>Superficie</dt><dd><strong>${fmt(p.ha, 2)} ha</strong> (${fmt(p.sev * 100)} % severa)</dd>
      <dt>NDVI</dt><dd>${fmt(p.ndviA, 2)} → ${fmt(p.ndviB, 2)} (Δ ${fmt(p.dndvi, 2)})</dd>
      <dt>Temporadas</dt><dd>${seasonLabel(ND.yA)} vs ${seasonLabel(ND.yB)}</dd>
      <dt>Sector</dt><dd>${esc(p.secName || '–')} ${p.com ? '· ' + dn(p.com) : ''}</dd>${p.h3 ? `<dt>ID H3</dt><dd class="mono">${p.h3}</dd>` : ''}
      <dt>Fiscalización más cercana</dt><dd>${r ? `${esc(r.inf)} (${r.y}) a ${fmt(p.dist / 1000, 1)} km` : '–'}</dd>
      <dt>Coordenadas</dt><dd>${fmt(p.lat, 5)}, ${fmt(p.lon, 5)}</dd></dl>
      <div class="acts"><button class="btn accent" data-sw="${k}">Comparar imágenes</button><button class="btn" data-zm="${k}">Acercar</button></div></div>`);
    const el = document.querySelector('.maplibregl-popup');
    el.querySelector('[data-sw]').onclick = () => { map.flyTo({ center: [p.lon, p.lat], zoom: 14.5, duration: 1200 }); startSwipe(nearestEox(ND.yA), nearestEox(ND.yB + 1)); };
    el.querySelector('[data-zm]').onclick = () => map.flyTo({ center: [p.lon, p.lat], zoom: 14.5, duration: 1200 });
  }
  function renderNDVI() {
    const N = ND, P = N.patches, noRec = P.filter(p => !p.hasRec);
    const scenes = (x) => x.used.map(u => `${u.date} (${fmt(u.pct * 100)} %)`).join(', ') || 'ninguna';
    $('#ndRes').innerHTML = `
      <div class="res-kpi"><div><b>${fmt((N.haM + N.haS), 1)} ha</b><span>con caída de NDVI</span></div>
      <div><b>${fmt(N.haS, 1)} ha</b><span>caída severa (Δ ≤ −${N.ts})</span></div>
      <div><b>${P.length}</b><span>parches ≥ ${N.minHa} ha</span></div>
      <div><b>${noRec.length}</b><span>sin fiscalización a ≤ ${fmt(N.maxD)} m</span></div></div>
      <p class="hint">Área ${fmt(N.grid.W * N.grid.res / 1000, 1)} × ${fmt(N.grid.H * N.grid.res / 1000, 1)} km · píxel ${N.res} m · datos válidos en ambas temporadas: ${fmt(N.valid * 100)} %.<br>
      Escenas ${N.yA}: ${scenes(N.A)}.<br>Escenas ${N.yB}: ${scenes(N.B)}.</p>
      <div class="legend-inline"><span class="dotc" style="background:#d9381e"></span>Severa <span class="dotc" style="background:#ffb45e;margin-left:8px"></span>Moderada <span class="dotc" style="border:2px solid #e24d8b;background:none;margin-left:8px"></span>Parche sin registro <span class="dotc" style="border:2px solid #c9d1dc;background:none;margin-left:8px"></span>Con registro</div>
      <div class="list-head"><h3>Parches detectados</h3><span><button class="link" id="ndCsv">CSV</button> · <button class="link" id="ndGeo">GeoJSON</button> · <button class="link" id="ndClear">Limpiar</button></span></div>
      <div class="plist">${P.slice(0, 40).map((p, k) => `<div class="pitem" data-k="${k}"><span class="sc" style="background:${p.hasRec ? '#c9d1dc' : '#e24d8b'}">${fmt(p.ha, p.ha < 10 ? 1 : 0)}</span>
        <span><div class="nm">Parche #${p.id} · ${p.com ? dn(p.com) : ''}</div><div class="mt">Δ NDVI ${fmt(p.dndvi, 2)} · ${fmt(p.sev * 100)} % severa · ${esc(p.secName)}</div></span>
        <span class="rt">${p.hasRec ? 'reg. a<br>' + fmt(p.dist) + ' m' : 'sin<br>registro'}</span></div>`).join('') || '<div class="empty">No se detectaron parches con los umbrales actuales.</div>'}</div>`;
    $$('#ndRes .pitem').forEach(el => el.onclick = () => { const p = P[+el.dataset.k]; map.flyTo({ center: [p.lon, p.lat], zoom: 14, duration: 1300 }); map.once('moveend', () => patchPopup(+el.dataset.k)); });
    $('#ndCsv').onclick = () => {
      const head = ['Parche', 'Latitud', 'Longitud', 'Superficie (ha)', '% severa', 'NDVI antes', 'NDVI después', 'Delta NDVI', 'Comuna', 'Sector', 'ID H3 sector', 'Fiscalización cercana', 'Año fiscalización', 'Distancia (m)', 'Con registro cercano', 'Temporada A', 'Temporada B'];
      const n2 = (v, d) => v == null ? '' : Number(v).toFixed(d).replace('.', ',');
      const rows = P.map(p => [p.id, n2(p.lat, 6), n2(p.lon, 6), n2(p.ha, 2), n2(p.sev * 100, 0), n2(p.ndviA, 3), n2(p.ndviB, 3), n2(p.dndvi, 3), dn(p.com), p.secName, p.h3, p.near ? p.near.inf : '', p.near ? p.near.y : '', Math.round(p.dist), p.hasRec ? 'Sí' : 'No', seasonLabel(N.yA), seasonLabel(N.yB)]);
      dl(`perdida_ndvi_${N.yA}_${N.yB}.csv`, '﻿' + [head].concat(rows).map(r => r.map(v => /[;"\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
    };
    $('#ndGeo').onclick = () => dl(`perdida_ndvi_${N.yA}_${N.yB}.geojson`, JSON.stringify({ type: 'FeatureCollection', features: P.map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { parche: p.id, superficie_ha: +p.ha.toFixed(2), pct_severa: Math.round(p.sev * 100), ndvi_antes: +p.ndviA.toFixed(3), ndvi_despues: +p.ndviB.toFixed(3), delta_ndvi: +p.dndvi.toFixed(3), comuna: dn(p.com), sector: p.secName, id_h3_sector: p.h3 || null, fiscalizacion_cercana: p.near ? p.near.inf : null, distancia_m: Math.round(p.dist), con_registro: p.hasRec } })) }), 'application/geo+json');
    $('#ndClear').onclick = () => { ['loss-pt', 'nd-ov', 'nd-box'].forEach(l => map.getLayer(l) && map.removeLayer(l)); ['nd-patches', 'nd-ov', 'nd-box'].forEach(s => map.getSource(s) && map.removeSource(s)); ND = null; $('#ndRes').innerHTML = ''; };
  }
  function dl(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------- Arranque ----------
  initGFW(); initSwipe(); initNDVI();
  return { ensureEox, startSwipe, stopSwipe, get ndvi() { return ND; } };
})();
