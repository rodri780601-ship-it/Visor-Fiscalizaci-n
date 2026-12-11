/* js/mapa.js · Mapa (MapLibre): mapa base, capas, clústeres, recuadros insulares, leyenda y minileyenda, ventanas emergentes,
   eventos del mapa, carga de cartografía BCN, controles de capas y vista, y captura del mapa para los informes. */
'use strict';
(function () {
  const V = window.VISOR;
  const {
    $, C, CAT, CHILE_BOUNDS, CM, COM_BBOX, COM_PROV, comBounds, COMUNAS, D, dn, EMPTY_MINZOOM, esc, fmt, GI,
    H3_INFO, ISLAS, prioColor, ramp, RAMP_COR, RAMP_N, RAMP_PRIO, RAMP_Y, regBounds, regOfCom, regTitle, rn, S,
    scopeBounds, selectOnly, secGeom
  } = V;

  // =====================================================================
  //  MAPA
  // =====================================================================
  let map = null, ready = false;
  const RASTER = {
    esritopo: { tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'], attribution: 'Mapa © Esri y colaboradores', maxzoom: 19 },
    esristreet: { tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'], attribution: 'Mapa © Esri y colaboradores', maxzoom: 19 },
    sat: { tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics', maxzoom: 19 },
    topo: { tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://b.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://c.tile.opentopomap.org/{z}/{x}/{y}.png'], attribution: '© OpenStreetMap, SRTM · estilo © OpenTopoMap (CC-BY-SA)', maxzoom: 17 },
    dark: { tiles: ['https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png', 'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png'], attribution: '© OpenStreetMap © CARTO', maxzoom: 19 },
    light: { tiles: ['https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png', 'https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png'], attribution: '© OpenStreetMap © CARTO', maxzoom: 19 },
    osm: { tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], attribution: '© OpenStreetMap contributors', maxzoom: 19 }
  };
  const sources = {};
  Object.entries(RASTER).forEach(([k, v]) => { sources['bm-' + k] = { type: 'raster', tiles: v.tiles, tileSize: 256, attribution: v.attribution, maxzoom: v.maxzoom }; });
  sources.hs = { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], tileSize: 256, encoding: 'terrarium', maxzoom: 14, attribution: 'Relieve: Mapzen/AWS Terrain Tiles' };
  sources.labels = { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, attribution: 'Etiquetas © Esri', maxzoom: 19 };

  /** Crea el mapa principal y sus controles; las capas se agregan al cargar el estilo (setupLayers). */
  function iniciarMapa() {
    map = V.map = new maplibregl.Map({
      container: 'map',
      style: {
        version: 8, sources,
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0d1218' } }]
          .concat(Object.keys(RASTER).map(k => ({ id: 'bm-' + k, type: 'raster', source: 'bm-' + k, layout: { visibility: k === 'osm' ? 'visible' : 'none' } })))
          .concat([{ id: 'hillshade', type: 'hillshade', source: 'hs', layout: { visibility: 'none' }, paint: { 'hillshade-exaggeration': 0.4, 'hillshade-shadow-color': '#000', 'hillshade-highlight-color': '#fff' } }])
      },
      bounds: CHILE_BOUNDS, fitBoundsOptions: { padding: 20 }, pitch: 0, bearing: 0, maxPitch: 0, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      preserveDrawingBuffer: true, attributionControl: { compact: true }
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
    map.addControl(new maplibregl.FullscreenControl(), 'top-right');
    const onReady = () => {
      if (ready || !map.isStyleLoaded()) return; ready = true;
      setupLayers();
    };
    map.on('load', onReady); map.on('styledata', () => setTimeout(onReady, 0));
    const readyPoll = setInterval(() => { onReady(); if (ready) clearInterval(readyPoll); }, 250);
  map.on('error', e => { if (e && e.error && !/fetch|tile|Failed/i.test(e.error.message || '')) console.warn('Mapa:', e.error.message || e.error); });
  map.on('idle', updateClusterMarkers);
  }
  const emptyFC = () => ({ type: 'FeatureCollection', features: [] });
  const mapaListo = () => ready;
  function cerrarPopup() { if (popup) popup.remove(); }
  function setupLayers() {
    map.addSource('regiones', { type: 'geojson', data: window.REGIONES_BCN || emptyFC(), promoteId: 'codregion' });   // coroplético nacional por feature-state
    map.addSource('comunas', { type: 'geojson', data: emptyFC(), promoteId: 'com' });   // relleno por feature-state
    map.addSource('sectors', { type: 'geojson', data: emptyFC() });
    // Dos fuentes de puntos: agrupada (alcance regional: clústeres bajo zoom 10) y sin agrupar (nacional y comunal)
    map.addSource('recs', { type: 'geojson', data: emptyFC(), cluster: true, clusterMaxZoom: 9, clusterRadius: 42 });
    map.addSource('recs-plain', { type: 'geojson', data: emptyFC() });
    map.addSource('recs-heat', { type: 'geojson', data: emptyFC() });
    map.addSource('sel', { type: 'geojson', data: emptyFC() });
    map.addLayer({ id: 'com-fill', type: 'fill', source: 'comunas', paint: { 'fill-color': ['coalesce', ['feature-state', 'col'], '#000'], 'fill-opacity': ['case', ['boolean', ['feature-state', 'has'], false], 0.45, 0] } });
    map.addLayer({ id: 'reg-fill', type: 'fill', source: 'regiones', paint: { 'fill-color': ['coalesce', ['feature-state', 'col'], '#000'], 'fill-opacity': ['case', ['boolean', ['feature-state', 'has'], false], 0.72, 0] } });
    map.addLayer({ id: 'sec-empty', type: 'fill', source: 'sectors', filter: ['==', ['get', 'on'], 0], paint: { 'fill-color': '#8a96a3', 'fill-opacity': 0.10, 'fill-outline-color': 'rgba(160,170,180,0.3)' } });
    map.addLayer({ id: 'sec-flat', type: 'fill', source: 'sectors', filter: ['==', ['get', 'on'], 1], paint: { 'fill-color': ['get', 'col'], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.75, 13, 0.5] } });
    map.addLayer({ id: 'sec-line', type: 'line', source: 'sectors', filter: ['==', ['get', 'on'], 1], paint: { 'line-color': 'rgba(13,18,24,0.55)', 'line-width': 0.6 } });
    map.addLayer({ id: 'com-line', type: 'line', source: 'comunas', minzoom: 7, paint: { 'line-color': '#f3f6f9', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.6, 11, 1.8], 'line-opacity': 0.75 } });
    map.addLayer({ id: 'reg-line', type: 'line', source: 'regiones', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.2, 8, 2.8], 'line-opacity': 0.9 } });
    map.addLayer({ id: 'sec-gap', type: 'line', source: 'sectors', filter: ['==', ['get', 'gap'], 1], paint: { 'line-color': '#ffd25e', 'line-width': 2, 'line-dasharray': [2, 1.2] } });
    map.addLayer({ id: 'heat', type: 'heatmap', source: 'recs-heat', layout: { visibility: 'none' }, paint: {
      'heatmap-weight': ['interpolate', ['linear'], ['get', 'si'], 0, 0.4, 5, 1],
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 12, 2.5],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 8, 12, 40],
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.2, '#ffe3b380', 0.45, '#ffb45e', 0.7, '#f47230', 1, '#d9381e'],
      'heatmap-opacity': 0.85 } });
    map.addLayer({ id: 'labels', type: 'raster', source: 'labels', layout: { visibility: 'none' } });
    map.addLayer({ id: 'clusters', type: 'circle', source: 'recs', filter: ['has', 'point_count'], paint: {
      'circle-color': ['step', ['get', 'point_count'], '#519ced', 50, '#338ced', 250, '#1b64be'],
      'circle-radius': ['step', ['get', 'point_count'], 12, 50, 17, 250, 23, 1000, 29],
      'circle-stroke-color': '#e3f0ff', 'circle-stroke-width': 1.5, 'circle-opacity': 0.88 } });
    map.addLayer({ id: 'pts', type: 'circle', source: 'recs', filter: ['!', ['has', 'point_count']], paint: {
      'circle-color': ['get', 'col'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, ['+', 2.5, ['*', 0.6, ['sqrt', ['get', 'si']]]], 12, ['+', 6, ['*', 1.5, ['sqrt', ['get', 'si']]]]],
      'circle-stroke-color': '#0d1218', 'circle-stroke-width': 1, 'circle-pitch-alignment': 'map' } });
    map.addLayer({ id: 'pts-plain', type: 'circle', source: 'recs-plain', paint: {
      'circle-color': ['get', 'col'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, ['+', 2.5, ['*', 0.6, ['sqrt', ['get', 'si']]]], 12, ['+', 6, ['*', 1.5, ['sqrt', ['get', 'si']]]]],
      'circle-stroke-color': '#0d1218', 'circle-stroke-width': 1, 'circle-pitch-alignment': 'map' } });
    map.addLayer({ id: 'sel-pts', type: 'circle', source: 'sel', paint: { 'circle-color': '#fff', 'circle-radius': 6, 'circle-stroke-color': '#e24d8b', 'circle-stroke-width': 3, 'circle-pitch-alignment': 'map' } });

    bindMapEvents();
    initInsets();
    initGeoFromCache().then(() => {
      V.rebuild();
      $('#loading').classList.add('hide');
    });
  }

  // ---------- Conteo de los clústeres (marcadores HTML: el estilo no usa fuentes tipográficas) ----------
  let clusterMk = {};
  function clearClusterMarkers() { Object.values(clusterMk).forEach(m => m.remove()); clusterMk = {}; }
  function updateClusterMarkers() {
    if (!map.getSource('recs') || !$('#lyPts').checked || map.getZoom() > 9.99 || nivelMapa() !== 'region') { clearClusterMarkers(); return; }
    const now = {};
    for (const f of map.querySourceFeatures('recs')) {
      const p = f.properties; if (!p.cluster) continue;
      const id = p.cluster_id + ':' + p.point_count; if (now[id]) continue;
      let mk = clusterMk[id];
      if (!mk) {
        const el = document.createElement('div'); el.className = 'clu-n';
        el.textContent = p.point_count >= 1000 ? (p.point_count / 1000).toFixed(1).replace('.', ',') + ' mil' : p.point_count;
        mk = new maplibregl.Marker({ element: el }).setLngLat(f.geometry.coordinates).addTo(map);
      }
      now[id] = mk;
    }
    for (const id in clusterMk) if (!now[id]) clusterMk[id].remove();
    clusterMk = now;
  }

  // ---------- Recuadros de Isla de Pascua y Juan Fernández ----------
  const INSETS = [
    { id: 'insetPascua', name: 'Isla de Pascua', com: 'ISLA DE PASCUA', bounds: [[-109.47, -27.21], [-109.2, -27.04]], box: [-109.6, -27.3, -109.1, -26.9] },
    { id: 'insetJF', name: 'Juan Fernández', com: 'JUAN FERNANDEZ', bounds: [[-80.84, -33.8], [-78.75, -33.6]], box: [-81.0, -34.0, -78.6, -33.4] }
  ];
  function initInsets() {
    INSETS.forEach(x => {
      const el = $('#' + x.id); if (!el) return;
      const feat = ((window.COMUNAS_BCN || {}).features || []).filter(f => f.properties.com === x.com);
      try {
        x.map = new maplibregl.Map({ container: el.querySelector('.inset-map'), interactive: false, attributionControl: false, bounds: x.bounds, fitBoundsOptions: { padding: 8 },
          style: { version: 8, sources: { bm: { type: 'raster', tiles: RASTER.sat.tiles, tileSize: 256, maxzoom: 19 }, com: { type: 'geojson', data: { type: 'FeatureCollection', features: feat } }, pts: { type: 'geojson', data: emptyFC() } },
            layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0d1218' } }, { id: 'bm', type: 'raster', source: 'bm' },
              { id: 'com', type: 'line', source: 'com', paint: { 'line-color': '#fff', 'line-width': 1.2 } },
              { id: 'pts', type: 'circle', source: 'pts', paint: { 'circle-color': ['get', 'col'], 'circle-radius': 4, 'circle-stroke-color': '#0d1218', 'circle-stroke-width': 1 } }] } });
      } catch (e) { console.warn('Recuadro ' + x.name, e); }
      el.onclick = () => map.fitBounds(x.bounds, { padding: 40, duration: 1500 });
    });
    map.on('zoomend', togInsets); $('#lyInsets').onchange = togInsets; togInsets();
  }
  /** Muestra los recuadros a escala país (zoom < 6,2) si hay registros en las islas, o siempre si el usuario lo pide. */
  function togInsets() {
    const conReg = nivelMapa() === 'nacional' && S.filtered.some(r => ISLAS.has(r.com));
    const show = map.getZoom() < 6.2 && ($('#lyInsets').checked || conReg), el = $('#insets');
    if (el.hidden === !show) return;
    el.hidden = !show;
    if (show) INSETS.forEach(x => {
      // Los minimapas se crean dentro de #insets oculto (tamaño 0): al mostrarse hay que redimensionar y volver a encuadrar
      if (x.map) { x.map.resize(); x.map.fitBounds(x.bounds, { padding: 6, duration: 0 }); }
    });
  }
  function updateInsets(feats) {
    INSETS.forEach(x => {
      if (!x.map || !x.map.getSource('pts')) return;
      const b = x.box; x.map.getSource('pts').setData({ type: 'FeatureCollection', features: feats.filter(f => { const c = f.geometry.coordinates; return c[0] >= b[0] && c[0] <= b[2] && c[1] >= b[1] && c[1] <= b[3]; }) });
      const n = S.filtered.filter(r => r.com === x.com).length;
      $('#' + x.id + ' .inset-l').textContent = x.name + (n ? ' · ' + n : '');
    });
    togInsets();
  }

  function setBasemap(k) {
    map.getStyle().layers.filter(l => l.id.startsWith('bm-')).forEach(l => map.setLayoutProperty(l.id, 'visibility', l.id === 'bm-' + k ? 'visible' : 'none'));
  }

  /** Nivel del recorrido del mapa: «nacional» (coroplético por región), «region» (comunas + sectores + clústeres) o «comuna». */
  const nivelMapa = () => (S.scope ? S.scope.nivel : 'nacional');
  /** Valor de la métrica regional elegida (N°, densidad por 1.000 km² o prioridad). */
  function regMetric(g) {
    if (S.regFill === 'dens') return g.area ? g.n / g.area * 1000 : null;
    if (S.regFill === 'prio') return g.prio;
    return g.n;
  }
  function updateMap() {
    if (!ready || !map.getSource('recs')) return;
    const recs = S.filtered, st = S.stats, nivel = nivelMapa(), nac = nivel === 'nacional';
    const verSec = $('#lyHex').checked && (!nac || $('#lyNacSec').checked);
    // Puntos
    const yr = Math.max(1, S.y1 - S.y0);
    const pf = [];
    for (const r of recs) if (r._has) pf.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
      properties: { i: r._i, si: r.si, col: S.ptColor === 'y' ? ramp(RAMP_Y, (r.y - S.y0) / yr) : ((CAT[S.ptColor] || {})[r[S.ptColor]] || C.neutral) } });
    clearClusterMarkers();
    const fcPts = { type: 'FeatureCollection', features: pf };
    map.getSource('recs').setData(nivel === 'region' ? fcPts : emptyFC());
    map.getSource('recs-plain').setData(nivel === 'region' ? emptyFC() : fcPts);
    if ($('#lyHeat').checked) map.getSource('recs-heat').setData({ type: 'FeatureCollection', features: pf });   // oculto: no se envía
    updateInsets(pf);
    // Sectores
    let mxN = 1; for (const x of st) if (x.scope && x.n > mxN) mxN = x.n;
    const feats = [], withEmpty = $('#lyEmpty').checked, gapOn = $('#lyGap').checked;
    if (verSec) S.sectors.forEach((sec, i) => {   // ocultos: no se envían al mapa
      const x = st[i]; if (!x.scope) return;
      if (x.n === 0 && !withEmpty && !x.gap) return;
      let col;
      if (S.hexColor === 'score') col = prioColor(x.score);
      else if (S.hexColor === 'n') col = ramp(RAMP_N, Math.log1p(x.n) / Math.log1p(mxN));
      else col = GI[x.gi || 'ns'][0];
      const on = x.n > 0 ? 1 : 0;
      feats.push({ type: 'Feature', id: i, geometry: secGeom(sec), properties: { i, n: x.n, on, col, gap: x.gap && gapOn ? 1 : 0 } });
    });
    map.getSource('sectors').setData({ type: 'FeatureCollection', features: feats });
    // Regiones (coroplético del alcance nacional; escala logarítmica para N° y densidad)
    if (nac && window.REGIONES_BCN) {
      const gs = Object.values(S.regStats), vals = gs.map(regMetric).filter(v => v != null);
      const mx = Math.max(1e-9, ...vals), lg = S.regFill !== 'prio';
      gs.forEach(g => {
        const v = regMetric(g);
        map.setFeatureState({ source: 'regiones', id: g.reg }, { has: v != null, col: v == null ? '#000' : S.regFill === 'prio' ? prioColor(v) : ramp(RAMP_COR, lg ? Math.log1p(v) / Math.log1p(mx) : v / mx) });
      });
    }
    // Comunas
    if (S.comunas) {
      const cs = S.comStats, vals = Object.values(cs).filter(o => o.scope);
      const metric = o => S.comFill === 'dens' ? o.dens : S.comFill === 'n' ? o.n : S.comFill === 'prio' ? o.prio : null;
      const mx = Math.max(1e-9, ...vals.map(o => metric(o) || 0));
      // La geometría (~3 MB) se envía al mapa sólo cuando cambia la capa; el color va por feature-state
      if (S._comEnviadas !== S.comunas) { map.getSource('comunas').setData(S.comunas); S._comEnviadas = S.comunas; }
      S.comunas.features.forEach(f => {
        const o = cs[f.properties.com], v = o && o.scope ? metric(o) : null;
        map.setFeatureState({ source: 'comunas', id: f.properties.com }, { has: S.comFill !== 'none' && v != null, col: v == null ? '#000' : S.comFill === 'prio' ? prioColor(v) : ramp(RAMP_COR, v / mx) });
      });
    }
    const vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    vis('pts', $('#lyPts').checked && nivel === 'region'); vis('clusters', $('#lyPts').checked && nivel === 'region');
    vis('pts-plain', $('#lyPts').checked && nivel !== 'region'); vis('heat', $('#lyHeat').checked);
    if (map.getLayer('pts-plain')) map.setLayerZoomRange('pts-plain', nac ? 10 : 0, 24);   // nacional: puntos sólo desde zoom 10
    vis('sec-flat', verSec); vis('sec-line', verSec);
    vis('reg-fill', nac); $('#lyNacOpts').hidden = !nac; $('#lySecBlock').hidden = nac && !$('#lyNacSec').checked;
    if (map.getLayer('sec-empty')) map.setLayerZoomRange('sec-empty', S.secMode === 'poly' ? 0 : (EMPTY_MINZOOM[S.h3Res] || 0), 24);
    vis('sec-empty', withEmpty && verSec); vis('sec-gap', gapOn && verSec);
    vis('com-line', $('#lyCom').checked); vis('com-fill', $('#lyCom').checked && !nac); vis('reg-line', $('#lyReg').checked);
    renderLegend();
  }

  function renderLegend() {
    const sec = [], nivel = nivelMapa(), nac = nivel === 'nacional';
    if (nac) {
      const t = { n: 'N° de fiscalizaciones', dens: 'Fiscalizaciones por 1.000 km²', prio: 'Prioridad regional' }[S.regFill];
      const g = S.regFill === 'prio' ? RAMP_PRIO.map(s => s[1] + ' ' + s[0] + '%') : RAMP_COR.map(s => s[1] + ' ' + s[0] * 100 + '%');
      sec.push(`<div class="lg-sec"><div class="lg-title">Regiones · ${t}</div><div class="ramp" style="background:linear-gradient(90deg,${g.join(',')})"></div><div class="ramp-l"><span>menor</span><span>${S.regFill === 'prio' ? '' : 'escala log.'}</span><span>mayor</span></div><div class="lg-row" style="color:var(--text-muted)">Pase el mouse para ver cifras; clic para filtrar la región</div></div>`);
    }
    if ($('#lyHex').checked && (!nac || $('#lyNacSec').checked)) {
      if (S.hexColor === 'score') sec.push(`<div class="lg-sec"><div class="lg-title">Índice de prioridad del sector</div><div class="ramp" style="background:linear-gradient(90deg,${RAMP_PRIO.map(s => s[1] + ' ' + s[0] + '%').join(',')})"></div><div class="ramp-l"><span>0 · baja</span><span>20</span><span>40</span><span>60</span><span>100 · muy alta</span></div></div>`);
      else if (S.hexColor === 'n') sec.push(`<div class="lg-sec"><div class="lg-title">N° de fiscalizaciones por sector</div><div class="ramp" style="background:linear-gradient(90deg,${RAMP_N.map(s => s[1] + ' ' + s[0] * 100 + '%').join(',')})"></div><div class="ramp-l"><span>1</span><span>escala log.</span><span>máx.</span></div></div>`);
      else sec.push(`<div class="lg-sec"><div class="lg-title">Puntos calientes (Getis-Ord Gi*)</div>${['h99', 'h95', 'h90', 'ns'].map(k => `<div class="lg-row"><span class="sw" style="background:${GI[k][0]}"></span>${GI[k][1]}</div>`).join('')}</div>`);
      if (S.secMode === 'hex') sec.push(`<div class="lg-row" style="color:var(--text-muted)">Celdas H3 resolución ${S.h3Res} (≈${String(H3_INFO[S.h3Res].km2).replace('.', ',')} km²)</div>`);
      if ($('#lyGap').checked) sec.push(`<div class="lg-row"><span class="sw" style="border:2px dashed #ffd25e"></span>Brecha: sin registros junto a focos</div>`);
      if ($('#lyEmpty').checked) sec.push(`<div class="lg-row"><span class="sw" style="background:rgba(138,150,163,.35)"></span>Sector sin registros${S.secMode === 'hex' && EMPTY_MINZOOM[S.h3Res] ? ` (desde zoom ${EMPTY_MINZOOM[S.h3Res]})` : ''}</div>`);
    }
    if ($('#lyPts').checked) {
      if (S.ptColor === 'y') sec.push(`<div class="lg-sec"><div class="lg-title">Fiscalizaciones · año</div><div class="ramp" style="background:linear-gradient(90deg,${RAMP_Y.map(s => s[1] + ' ' + s[0] * 100 + '%').join(',')})"></div><div class="ramp-l"><span>${S.y0}</span><span>${S.y1}</span></div></div>`);
      else sec.push(`<div class="lg-sec"><div class="lg-title">Fiscalizaciones · ${{ ti: 'tipo de infracción', tb: 'tipo de bosque', tf: 'tipo de actividad' }[S.ptColor]}</div>${Object.entries(CAT[S.ptColor]).map(([k, v]) => `<div class="lg-row"><span class="sw dot" style="background:${v}"></span>${esc(k)}</div>`).join('')}<div class="lg-row" style="color:var(--text-muted)">Tamaño ∝ superficie infraccionada</div></div>`);
      if (nivel === 'region') sec.push(`<div class="lg-row"><span class="sw dot" style="background:#338ced;border:1.5px solid #e3f0ff"></span>Grupo de fiscalizaciones (hasta zoom 9)</div>`);
      if (nac) sec.push(`<div class="lg-row" style="color:var(--text-muted)">Puntos individuales desde zoom 10</div>`);
    }
    if (S.comunas && $('#lyCom').checked && S.comFill !== 'none' && !nac) {
      const t = { dens: 'Fiscalizaciones por 100 km²', n: 'N° de fiscalizaciones', prio: 'Prioridad comunal' }[S.comFill];
      const g = S.comFill === 'prio' ? RAMP_PRIO.map(s => s[1] + ' ' + s[0] + '%') : RAMP_COR.map(s => s[1] + ' ' + s[0] * 100 + '%');
      sec.push(`<div class="lg-sec"><div class="lg-title">Comunas · ${t}</div><div class="ramp" style="background:linear-gradient(90deg,${g.join(',')})"></div><div class="ramp-l"><span>menor</span><span>mayor</span></div></div>`);
    }
    $('#legend').innerHTML = sec.join('') || '<span class="hint">Sin capas activas</span>';
    // Mini-leyenda: sólo la capa principal del nivel actual
    const grad = (r, pct) => `linear-gradient(90deg,${r.map(s => s[1] + ' ' + (pct ? s[0] : s[0] * 100) + '%').join(',')})`;
    const mramp = (t, g, a, b) => `<span class="ml-t">${t}</span><span class="ml-a">${a}</span><i class="ml-r" style="background:${g}"></i><span class="ml-a">${b}</span>`;
    let mini = '';
    if (nac) mini = mramp('Regiones · ' + { n: 'N° fiscalizaciones', dens: 'por 1.000 km²', prio: 'prioridad' }[S.regFill], S.regFill === 'prio' ? grad(RAMP_PRIO, true) : grad(RAMP_COR), 'menos', 'más');
    else if ($('#lyHex').checked && S.hexColor === 'score') mini = mramp('Sectores · prioridad', grad(RAMP_PRIO, true), '0', '100');
    else if ($('#lyHex').checked && S.hexColor === 'n') mini = mramp('Sectores · N°', grad(RAMP_N), '1', 'máx.');
    else if ($('#lyHex').checked) mini = '<span class="ml-t">Sectores · Gi*</span>' + ['h99', 'h95', 'h90'].map(k => `<i class="ml-s" style="background:${GI[k][0]}" title="${GI[k][1]}"></i>`).join('');
    else if ($('#lyPts').checked && S.ptColor !== 'y') mini = '<span class="ml-t">Puntos</span>' + Object.entries(CAT[S.ptColor]).map(([k, v]) => `<i class="ml-s r" style="background:${v}" title="${esc(k)}"></i>`).join('');
    $('#miniLey').innerHTML = mini;
  }

  // ---------- Popups ----------
  let popup = null;
  function showPopup(ll, html) {
    if (popup) popup.remove();
    popup = new maplibregl.Popup({ maxWidth: '340px', offset: 8 }).setLngLat(ll).setHTML(html).addTo(map);
    const el = popup.getElement();
    el.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => handleAct(b.dataset.act, b.dataset.v)));
    popup.on('close', () => map.getSource('sel').setData(emptyFC()));
  }
  function qualityNote(r) {
    if (r.q === 'huso') return `<p class="hint">⚠ Huso declarado ${r.hd ?? '–'} inconsistente con la comuna; se usó el huso ${r.hu}.</p>`;
    if (r.q === 'otra_comuna') return `<p class="hint">⚠ Las coordenadas caen en ${dn(r.cq)}, no en la comuna declarada.</p>`;
    if (r.q === 'fuera') return '<p class="hint">⚠ Las coordenadas no caen en Chile con ningún huso.</p>';
    if (r.q === 'sin') return '<p class="hint">Sin coordenadas registradas.</p>';
    return '';
  }
  function recPopup(r) {
    const pts = r.pts.filter(p => p[0] != null);
    map.getSource('sel').setData({ type: 'FeatureCollection', features: pts.map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p[0], p[1]] }, properties: {} })) });
    const sec = r._sec >= 0 ? S.sectors[r._sec] : null;
    const huso = p => (p[5] ?? p[7] ?? '') + (p[5] != null && p[7] != null && p[5] !== p[7] ? ` (decl. ${p[7]})` : '');
    return `<div class="pop"><h4>Informe ${esc(r.inf)}</h4>
      <span class="tag" style="background:${CAT.ti[r.ti] || C.neutral}">${esc(r.ti)}</span> <span class="tag" style="background:${CAT.tb[r.tb] || C.neutral}">${esc(r.tb)}</span>
      <dl><dt>Fecha</dt><dd>${r.f ? r.f.split('-').reverse().join('-') : '–'}</dd><dt>Comuna</dt><dd>${dn(r.com)} (${esc(r.prov)} · ${esc(rn(r.reg))})</dd>
      <dt>Oficina</dt><dd>${esc(r.ofi)}</dd><dt>Estado</dt><dd>${esc(r.est)}</dd>
      <dt>Actividad</dt><dd>${esc(r.tf)}${r.sub !== 'Sin subtipo' ? ' · ' + esc(r.sub) : ''}</dd><dt>Origen</dt><dd>${esc(r.ori)}</dd>
      <dt>Sup. programada</dt><dd>${fmt(r.sp, 2)} ha</dd><dt>Sup. fiscalizada</dt><dd>${fmt(r.sf, 2)} ha</dd><dt>Sup. infraccionada</dt><dd><strong>${fmt(r.si, 2)} ha</strong></dd>
      <dt>Sector</dt><dd>${sec ? esc(sec.name) : '–'}</dd>${sec && sec.h3 ? `<dt>ID H3</dt><dd class="mono">${sec.h3}</dd>` : ''}<dt>ID</dt><dd>${esc(r.id)}</dd></dl>
      ${r.pts.length ? `<table><tr><th>Punto</th><th>Este</th><th>Norte</th><th>Huso</th></tr>${r.pts.map(p => `<tr><td>${esc(p[2])}${p[6] === 'huso' ? ' ⚠' : p[6] === 'otra_comuna' ? ' ≠' : p[6] === 'fuera' ? ' ✕' : ''}</td><td>${fmt(p[3])}</td><td>${fmt(p[4])}</td><td>${huso(p)}</td></tr>`).join('')}</table>` : ''}
      ${qualityNote(r)}<div class="acts">${sec ? `<button class="btn" data-act="sector" data-v="${sec.i}">Ver sector</button>` : ''}</div></div>`;
  }
  function secPopup(i) {
    const s = S.sectors[i], x = S.stats[i];
    const tag = x.cls === 'Sin registros' ? '#8a96a3' : prioColor(x.score);
    return `<div class="pop"><h4>Sector ${esc(s.name)} · ${dn(s.com)}</h4>
      <span class="tag" style="background:${tag}">Prioridad ${esc(x.cls.toLowerCase())} · ${fmt(x.score)}</span>
      ${x.gap ? ' <span class="tag" style="background:#ffd25e">Brecha</span>' : ''}${x.old ? ' <span class="tag" style="background:#9dc8f7">Foco sin registros recientes</span>' : ''}
      <dl>${s.h3 ? `<dt>ID H3</dt><dd><span class="mono">${s.h3}</span> <button class="btn" data-act="copyH3" data-v="${s.h3}" title="Copiar ID H3">Copiar</button></dd><dt>Resolución</dt><dd>H3 res. ${S.h3Res}</dd>` : ''}<dt>Región</dt><dd>${esc(rn(regOfCom(s.com)))}</dd><dt>Fiscalizaciones</dt><dd><strong>${x.n}</strong> (${S.y0}–${S.y1})</dd>
      <dt>Últimos 3 años</dt><dd>${x.rec} · 3 años previos: ${x.prev}</dd>
      <dt>Sup. infraccionada</dt><dd>${fmt(x.si, 2)} ha</dd>
      <dt>Presión vecina</dt><dd>${fmt(x.P, 1)} registros en el entorno</dd>
      <dt>Gi*</dt><dd>z = ${fmt(x.z || 0, 2)} · ${GI[x.gi || 'ns'][1]}</dd>
      <dt>Último registro</dt><dd>${x.last ?? '—'}</dd>
      <dt>Superficie sector</dt><dd>${fmt(s.area, 1)} km²</dd>
      <dt>Centro (UTM)</dt><dd>${GEO.fmtUTM(s.c[0], s.c[1])}</dd></dl>
      <div class="acts"><button class="btn accent" data-act="secReport" data-v="${i}">Informe del sector</button><button class="btn" data-act="secRecs" data-v="${i}">Ver registros</button></div></div>`;
  }
  function comPopup(com, ll) {
    const o = S.comStats[com]; if (!o) return;
    showPopup(ll, `<div class="pop"><h4>${dn(com)}</h4><p class="hint">${esc(COM_PROV[com] || '')} · ${esc(rn(regOfCom(com), true))}</p><dl><dt>Fiscalizaciones</dt><dd>${o.n}</dd><dt>Sup. infraccionada</dt><dd>${fmt(o.si, 1)} ha</dd>
      <dt>Densidad</dt><dd>${o.dens != null ? fmt(o.dens, 1) + ' /100 km²' : '–'}</dd><dt>Tendencia</dt><dd>${o.trend != null ? (o.trend >= 0 ? '+' : '') + fmt(o.trend * 100) + ' %' : '–'}</dd>
      <dt>Sectores sin registros</dt><dd>${o.pEmpty != null ? fmt(o.pEmpty * 100) + ' %' : '–'}</dd><dt>Brechas</dt><dd>${o.gaps}</dd></dl>
      <div class="acts"><button class="btn accent" data-act="comReport" data-v="${esc(com)}">Informe comunal</button><button class="btn" data-act="comOnly" data-v="${esc(com)}">Filtrar sólo esta comuna</button><button class="btn" data-act="comZoom" data-v="${esc(com)}">Acercar</button></div></div>`);
  }

  let tip = null;
  function regTip(g) {
    const dens = g.area ? g.n / g.area * 1000 : null;
    return `<b>${esc(regTitle(g.reg))}</b><br>${fmt(g.n)} fiscalizaciones · ${fmt(g.si, 0)} ha infraccionadas<br>${dens != null ? fmt(dens, 1) : '–'} por 1.000 km² · prioridad ${fmt(g.prio)}<br><span class="h">${g.comsW} de ${g.coms} comunas con registros · clic para filtrar</span>`;
  }
  function bindMapEvents() {
    map.on('mousemove', 'reg-fill', e => {
      const f = e.features && e.features[0]; if (!f || !S.regStats) return;
      const g = S.regStats[f.properties.codregion]; if (!g) return;
      map.getCanvas().style.cursor = 'pointer';
      if (!tip) tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'tip', offset: 14, maxWidth: '300px', anchor: 'left' });
      tip.setLngLat(e.lngLat).setHTML(regTip(g)).addTo(map);
    });
    map.on('mouseleave', 'reg-fill', () => { map.getCanvas().style.cursor = ''; if (tip) tip.remove(); });
    ['pts', 'pts-plain', 'clusters', 'sec-flat', 'sec-empty', 'com-fill'].forEach(l => {
      map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; });
    });
    map.on('click', e => {
      const layers = ['clusters', 'pts', 'pts-plain', 'sec-flat', 'sec-empty', 'com-fill', 'reg-fill'].filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none');
      const f = map.queryRenderedFeatures(e.point, { layers });
      if (!f.length) return;
      const byL = l => f.find(x => x.layer.id === l);
      const cl = byL('clusters');
      if (cl) {
        const go = z => map.easeTo({ center: cl.geometry.coordinates, zoom: Math.min(z, 12), duration: 800 });
        const r = map.getSource('recs').getClusterExpansionZoom(cl.properties.cluster_id, (err, z) => { if (!err) go(z); });
        if (r && r.then) r.then(go).catch(() => {});
        return;
      }
      const p = byL('pts') || byL('pts-plain');
      if (p) { const r = D[p.properties.i]; showPopup([r.lon, r.lat], recPopup(r)); return; }
      const s = byL('sec-flat') || byL('sec-empty');
      if (s) { showPopup(e.lngLat, secPopup(s.properties.i)); return; }
      const c = byL('com-fill'); if (c) { comPopup(c.properties.com, e.lngLat); return; }
      const g = byL('reg-fill'); if (g) { if (tip) tip.remove(); selectOnly('reg', +g.properties.codregion); }
    });
  }

  function flyToSector(i) {
    const s = S.sectors[i];
    map.flyTo({ center: s.c, zoom: S.secMode === 'poly' ? 11 : H3_INFO[S.h3Res].zoom, duration: 1600 });
    map.once('moveend', () => showPopup(s.c, secPopup(i)));
  }
  function fitScope() { map.fitBounds(scopeBounds(), { padding: 40, duration: 1400, maxZoom: 11 }); }

  function handleAct(act, v) {
    if (act === 'sector') flyToSector(+v);
    else if (act === 'copyH3') { const ok = () => { const b = document.querySelector('[data-act="copyH3"]'); if (b) b.textContent = '¡Copiado!'; }; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(ok, () => { const t = document.createElement('textarea'); t.value = v; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); ok(); } catch (e) { } t.remove(); }); }
    else if (act === 'secReport') REPORT.open({ type: 'sector', i: +v }, V.ctx());
    else if (act === 'secRecs') { S.regSector = +v; V.switchTab('registros'); V.renderRecords(); }
    else if (act === 'comReport') REPORT.open({ type: 'comuna', com: v }, V.ctx());
    else if (act === 'regReport') REPORT.open({ type: 'region', reg: +v }, V.ctx());
    else if (act === 'comZoom') map.fitBounds(comBounds(v), { padding: 50, duration: 1500 });
    else if (act === 'regZoom') map.fitBounds(regBounds(v), { padding: 40, duration: 1500 });
    else if (act === 'comOnly') selectOnly('com', v);
    else if (act === 'regOnly') selectOnly('reg', +v);
    else if (act === 'rec') { const r = D[+v]; if (!r._has) return; map.flyTo({ center: [r.lon, r.lat], zoom: 13, duration: 1500 }); map.once('moveend', () => showPopup([r.lon, r.lat], recPopup(r))); }
  }

  // ---------- Cartografía BCN ----------
  async function initGeoFromCache() {
    const c = await GEO.IDB.get('comunas');
    S.comunas = (c && c.features) ? c : (window.COMUNAS_BCN || null);
    const s = await GEO.IDB.get('sectores'); if (s && s.features) S.sectorFC = s;
    if (S.comunas) map.getSource('comunas').setData(S.comunas);
    Object.keys(COM_BBOX).forEach(k => delete COM_BBOX[k]);
  }
  let dlgMode = 'comunas';
  function openDlg(mode) {
    dlgMode = mode;
    $('#dlgTitle').textContent = mode === 'comunas' ? 'Límites comunales · Mapoteca BCN' : 'Capa de sectores (polígonos)';
    $('#dlgStep2').innerHTML = mode === 'comunas' ? 'Descargue la capa <strong>División comunal</strong> (archivo .zip con el shapefile).'
      : 'Descargue una capa poligonal con subdivisiones de las comunas (por ejemplo, distritos censales o localidades). Cada polígono se tratará como un sector de análisis.';
    $('#dlgMsg').textContent = mode === 'comunas' ? 'El visor reconoce automáticamente las comunas de Chile y guarda la capa en este navegador para las próximas sesiones.'
      : 'Se conservan sólo los polígonos que caen dentro de una comuna reconocida. Requiere los límites comunales si la capa no trae el nombre de la comuna.';
    $('#dlgBCN').showModal();
  }
  async function handleGeoFile(file) {
    const msg = $('#dlgMsg');
    msg.textContent = 'Leyendo ' + file.name + '…';
    try {
      const fc = await GEO.readGeoFile(file);
      if (dlgMode === 'comunas') {
        const out = GEO.extractComunas(fc, COMUNAS, CM); out._src = file.name;
        S.comunas = out; await GEO.IDB.set('comunas', out);
        Object.keys(COM_BBOX).forEach(k => delete COM_BBOX[k]);
        map.getSource('comunas').setData(out);
        msg.textContent = `✔ ${out.features.length} comunas reconocidas (campo «${out._field}»).`;
        V.rebuild();
        fitScope();
      } else {
        const out = GEO.extractSectors(fc, S.comunas, COMUNAS); out._src = file.name;
        S.sectorFC = out; await GEO.IDB.set('sectores', out);
        msg.textContent = `✔ ${out.features.length} sectores reconocidos (nombre: campo «${out._field}»). Actívelos en Prioridades › Unidad de análisis.`;
        V.renderBCNStatus();
      }
      setTimeout(() => $('#dlgBCN').close(), 1600);
    } catch (e) { console.error(e); msg.textContent = '✕ ' + (e.message || e); }
  }
  $('#btnBCN').onclick = () => openDlg('comunas'); $('#btnBCN2').onclick = () => openDlg('comunas'); $('#bannerLoad').onclick = () => openDlg('comunas');
  $('#btnSect').onclick = () => openDlg('sectores');
  $('#btnClearGeo').onclick = async () => { await GEO.IDB.del('comunas'); await GEO.IDB.del('sectores'); S.comunas = window.COMUNAS_BCN || null; S.sectorFC = null; S.secMode = 'hex'; $('#secMode').value = 'hex'; $('#h3Res').disabled = false; Object.keys(COM_BBOX).forEach(k => delete COM_BBOX[k]); map.getSource('comunas').setData(S.comunas || emptyFC()); V.rebuild(); };
  $('#fileGeo').onchange = e => { if (e.target.files[0]) handleGeoFile(e.target.files[0]); e.target.value = ''; };
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) handleGeoFile(f); });

  // ---------- Controles de capas y vista ----------
  ['lyHex', 'lyPts', 'lyHeat', 'lyCom', 'lyReg', 'lyEmpty', 'lyGap'].forEach(id => $('#' + id).onchange = () => { updateMap(); if (id === 'lyPts') updateClusterMarkers(); });
  $('#hexColor').onchange = e => { S.hexColor = e.target.value; updateMap(); };
  $('#ptColor').onchange = e => { S.ptColor = e.target.value; updateMap(); };
  $('#comFill').onchange = e => { S.comFill = e.target.value; updateMap(); };
  $('#regFill').onchange = e => { S.regFill = e.target.value; updateMap(); };
  $('#lyNacSec').onchange = () => updateMap();
  $('#secMode').onchange = e => { S.secMode = e.target.value; $('#h3Res').disabled = S.secMode === 'poly'; V.rebuild(); };
  $('#h3Res').onchange = e => { S.h3Res = +e.target.value; V.rebuild(); };
  $('#basemap').onchange = e => setBasemap(e.target.value);
  $('#btnCapas').onclick = () => { const c = $('#layersCard').classList.toggle('collapsed'); $('#btnCapas').setAttribute('aria-expanded', String(!c)); };
  $('#btnLabels').onclick = () => { const on = $('#btnLabels').getAttribute('aria-pressed') !== 'true'; $('#btnLabels').setAttribute('aria-pressed', on); $('#btnLabels').textContent = 'Etiquetas: ' + (on ? 'sí' : 'no'); map.setLayoutProperty('labels', 'visibility', on ? 'visible' : 'none'); };
  $('#btnShade').onclick = () => { const on = $('#btnShade').getAttribute('aria-pressed') !== 'true'; $('#btnShade').setAttribute('aria-pressed', on); $('#btnShade').textContent = 'Sombreado: ' + (on ? 'sí' : 'no'); map.setLayoutProperty('hillshade', 'visibility', on ? 'visible' : 'none'); };
  $('#btnHome').onclick = () => fitScope();

  async function captureMap(bounds) {
    if (!$('#repMap').checked) return null;
    const cam = { center: map.getCenter(), zoom: map.getZoom() };
    if (popup) popup.remove();
    map.fitBounds(bounds, { padding: 50, duration: 0 });
    await new Promise(res => { let done = false; const fin = () => { if (!done) { done = true; res(); } }; map.once('idle', fin); setTimeout(fin, 9000); });
    let img = null; try { img = map.getCanvas().toDataURL('image/jpeg', 0.86); } catch (e) { console.warn('No se pudo capturar el mapa', e); }
    map.jumpTo(cam);
    return img;
  }

  Object.assign(V, {
    iniciarMapa, cerrarPopup, setupLayers, clearClusterMarkers, updateClusterMarkers, initInsets, togInsets,
    updateInsets, setBasemap, regMetric, updateMap, renderLegend, showPopup, qualityNote, recPopup, secPopup,
    comPopup, regTip, bindMapEvents, flyToSector, fitScope, handleAct, initGeoFromCache, openDlg, handleGeoFile,
    captureMap, RASTER, emptyFC, mapaListo, INSETS, nivelMapa
  });
})();
