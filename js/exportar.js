/* js/exportar.js · Exportaciones (CSV y GeoJSON de fiscalizaciones y sectores) y contexto que reciben los informes (js/report.js). */
'use strict';
(function () {
  const V = window.VISOR;
  const {
    $, abrOf, CAT, CHILE_BOUNDS, CM, comBounds, COMUNAS, D, dn, esc, fmt, GI, H3_INFO, MESES, MESES_L, META,
    prioColor, REG, REG_ORDER, regBounds, regOfCom, regTitle, rn, S, scopeBounds, scopeTitle, filterSummary,
    secGeom, captureMap
  } = V;

  // ---------- Exportaciones ----------
  function download(name, text, type) {
    const blob = new Blob([text], { type }); const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const csvCell = v => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csvNum = (v, d = 2) => v == null ? '' : Number(v).toFixed(d).replace('.', ',');
  const qTxt = { ok: 'En su comuna', huso: 'Huso corregido', otra_comuna: 'Otra comuna', fuera: 'Fuera de Chile', sin: 'Sin coordenadas' };
  $('#expCSV').onclick = () => {
    const head = ['N° informe', 'ID fiscalización', 'Fecha', 'Año', 'Región', 'Provincia', 'Comuna', 'Oficina', 'Estado', 'Tipo de fiscalización', 'Subtipo', 'Origen', 'Tipo de infracción', 'Tipo de bosque', 'Sup. programada (ha)', 'Sup. fiscalizada (ha)', 'Sup. infraccionada (ha)', 'Longitud', 'Latitud', 'Calidad coord.', 'Comuna según coordenadas', 'Huso declarado', 'Huso usado', 'Sector', 'ID H3 sector', 'Prioridad sector'];
    const rows = S.filtered.map(r => { const s = r._sec >= 0 ? S.sectors[r._sec] : null; return [r.inf, r.id, r.f, r.y, rn(r.reg), r.prov, dn(r.com), r.ofi, r.est, r.tf, r.sub, r.ori, r.ti, r.tb, csvNum(r.sp), csvNum(r.sf), csvNum(r.si), csvNum(r.lon, 5), csvNum(r.lat, 5), qTxt[r.q] || r.q, r.cq ? dn(r.cq) : '', r.hd ?? '', r.hu ?? '', s ? s.name : '', s && s.h3 ? s.h3 : '', s ? csvNum(S.stats[r._sec].score, 1) : '']; });
    download(`fiscalizaciones_filtradas_${S.y0}-${S.y1}.csv`, '﻿' + [head].concat(rows).map(r => r.map(csvCell).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  };
  $('#expGeo').onclick = () => {
    const fc = { type: 'FeatureCollection', features: S.filtered.filter(r => r._has).map(r => { const s = r._sec >= 0 ? S.sectors[r._sec] : null; return { type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] }, properties: { informe: r.inf, id: r.id, fecha: r.f, anio: r.y, region: rn(r.reg, true), comuna: dn(r.com), tipo_fiscalizacion: r.tf, subtipo: r.sub, origen: r.ori, infraccion: r.ti, bosque: r.tb, sup_fiscalizada_ha: r.sf, sup_infraccionada_ha: r.si, estado: r.est, calidad_coord: r.q, sector: s ? s.name : null, id_h3_sector: s && s.h3 ? s.h3 : null } }; }) };
    download(`fiscalizaciones_filtradas_${S.y0}-${S.y1}.geojson`, JSON.stringify(fc), 'application/geo+json');
  };
  const sectorRowsSorted = () => S.sectors.map((s, i) => [s, S.stats[i]]).filter(([, x]) => x.scope).sort((a, b) => b[1].score - a[1].score);
  $('#expSectors').onclick = () => {
    const head = ['Sector', 'ID H3', 'Resolución H3', 'Región', 'Comuna', 'Índice prioridad', 'Clase', 'N° fiscalizaciones', 'Últimos 3 años', '3 años previos', 'Sup. infraccionada (ha)', 'Presión vecina', 'Gi* z', 'Punto caliente', 'Brecha', 'Foco sin registros recientes', 'Último año', 'Longitud centro', 'Latitud centro', 'Este UTM', 'Norte UTM', 'Huso UTM', 'Área (km²)'];
    const rows = sectorRowsSorted().map(([s, x]) => {
      const u = GEO.toUTM(s.c[0], s.c[1]) || [];
      return [s.name, s.h3 || '', s.h3 ? S.h3Res : '', rn(regOfCom(s.com)), dn(s.com), csvNum(x.score, 1), x.cls, x.n, x.rec, x.prev, csvNum(x.si), csvNum(x.P, 1), csvNum(x.z || 0), GI[x.gi || 'ns'][1], x.gap ? 'Sí' : 'No', x.old ? 'Sí' : 'No', x.last ?? '', csvNum(s.c[0], 6), csvNum(s.c[1], 6), u[0] ? Math.round(u[0]) : '', u[1] ? Math.round(u[1]) : '', u[2] || '', csvNum(s.area, 2)];
    });
    download(`sectores_prioridad_${S.y0}-${S.y1}.csv`, '﻿' + [head].concat(rows).map(r => r.map(csvCell).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  };
  $('#expSectorsGeo').onclick = () => {
    const fc = { type: 'FeatureCollection', features: sectorRowsSorted().map(([s, x]) => ({
      type: 'Feature', geometry: secGeom(s), properties: {
        sector: s.name, id_h3: s.h3 || null, resolucion_h3: s.h3 ? S.h3Res : null, region: rn(regOfCom(s.com), true), comuna: dn(s.com), indice_prioridad: +x.score.toFixed(1), clase: x.cls,
        n_fiscalizaciones: x.n, ultimos_3_anios: x.rec, previos_3_anios: x.prev, sup_infraccionada_ha: +x.si.toFixed(2), presion_vecina: +x.P.toFixed(1),
        gi_z: +(x.z || 0).toFixed(2), punto_caliente: GI[x.gi || 'ns'][1], brecha: !!x.gap, foco_sin_registros_recientes: !!x.old, ultimo_anio: x.last ?? null,
        lon_centro: +s.c[0].toFixed(6), lat_centro: +s.c[1].toFixed(6), area_km2: +s.area.toFixed(3) } })) };
    download(`sectores_prioridad_${S.y0}-${S.y1}.geojson`, JSON.stringify(fc), 'application/geo+json');
  };

  const ctx = () => ({ S, D, COMUNAS, CM, REG, REG_ORDER, dn, rn, regTitle, regOfCom, abrOf, fmt, esc, GI, CAT, prioColor, MESES, MESES_L, filterSummary, captureMap, comBounds, regBounds, scopeBounds, CHILE_BOUNDS, scopeTitle, META, GEO, H3_INFO, opts: { sectors: $('#repSectors').checked, detail: $('#repDetail').checked } });
  $('#btnReport').onclick = () => {
    const v = $('#repScope').value;
    REPORT.open(v === '__nacional' ? { type: 'nacional' } : v.startsWith('__reg:') ? { type: 'region', reg: +v.slice(6) } : { type: 'comuna', com: v }, ctx());
  };

  Object.assign(V, {
    download, csvNum, qTxt, sectorRowsSorted, ctx, csvCell
  });
})();
