/* js/app.js · Arranque del visor: ciclo principal (refresh / rebuild), inicialización, precálculo en segundo plano y window.__VISOR
   (punto de acceso para pruebas y depuración). */
'use strict';
(function () {
  const V = window.VISOR;
  const {
    $, CHILE_BOUNDS, CM, comBounds, computeScope, COMUNAS, D, dn, esc, fmt, H3_INFO, META, REG, REG_ORDER,
    regBounds, regOfCom, regTitle, rn, S, scopeBounds, scopeTitle, Y_MAX, Y_MIN, initFilters, passes,
    renderActivos, renderGroups, setAlcance, updateGroupCounts, buildSectors, cellInfo, computeStats,
    comunaStats, coverCells, pickRes, regionStats, secGeom, sectorOfLL, cerrarPopup, fitScope, flyToSector,
    iniciarMapa, mapaListo, RASTER, setBasemap, showPopup, updateMap, initCharts, initWeights, renderBCNStatus,
    renderComunas, renderMigas, renderPriority, renderQuality, renderRecords, renderScopeSelect, renderSummary,
    switchTab, updateTitle
  } = V;

  // =====================================================================
  //  CICLO PRINCIPAL
  // =====================================================================
  function refresh(keepPopup) {
    const prev = S.scope, sc = computeScope(), scopeCambio = !prev || prev.key !== sc.key;
    S.scope = sc;
    if (scopeCambio) renderGroups();
    if (S.secMode === 'hex') S.h3Res = pickRes(sc, !prev || prev.nivel !== sc.nivel);
    const want = S.secMode + ':' + S.h3Res + ':' + (S.secMode === 'hex' ? sc.key : '');
    if (want !== S.builtKey) buildSectors();
    S.filtered = D.filter(passes);
    S.stats = computeStats(S.filtered);
    S.comStats = comunaStats(S.filtered, S.stats);
    S.regStats = regionStats(S.comStats);
    $('#nFiltered').textContent = fmt(S.filtered.length); $('#nTotal').textContent = fmt(D.length);
    updateGroupCounts(); renderActivos(); renderSummary(); renderPriority(); renderComunas(); renderRecords(); renderScopeSelect(); updateTitle(); renderMigas(); updateMap();
    if (!keepPopup) cerrarPopup();
    if (scopeCambio && prev && mapaListo()) fitScope();
  }
  function rebuild() { S.builtKey = null; refresh(); renderQuality(); renderBCNStatus(); }
  Object.assign(V, { refresh, rebuild });   // antes del arranque: los demás archivos los llaman como V.refresh / V.rebuild

  // ---------- Arranque ----------
  $('#subtitle').title = META.fuente || '';   // fuente completa; en la línea va la versión corta
  $('#subtitle').textContent = `${(META.fuente || 'Base SAFF').replace(/\s*\(.*\)\s*$/, '')} · ${fmt(D.length)} fiscalizaciones · ${Y_MIN}–${Y_MAX} · datos al ${(META.corte || '').split('-').reverse().join('-')}`;
  $('#metaInfo').textContent = `Archivo de origen: ${META.archivo || ''}. Fecha de corte: ${META.corte || ''}. Datos generados el ${META.generado || '–'}.`;
  iniciarMapa();
  initFilters(); initCharts(); initWeights();
  refresh();
  // Precálculo en segundo plano de la cobertura regional (res 6) y de sus vecindades, para que el primer cambio
  // de región no espere ~0,5 s. Trabaja en tramos cortos cuando el navegador está ocioso.
  (function precalentar() {
    const idle = window.requestIdleCallback || (fn => setTimeout(() => fn({ timeRemaining: () => 8 }), 50));
    const feats = (S.comunas && S.comunas.features) || []; let k = 0;
    const paso = dl => {
      while (k < feats.length && dl.timeRemaining() > 2) {
        for (const c of coverCells(feats[k++], 6)) { const cc = cellInfo(c); if (!cc.r1) { const d1 = h3.gridDisk(c, 1), s1 = new Set(d1); cc.r1 = d1.filter(x => x !== c); cc.r2 = h3.gridDisk(c, 2).filter(x => !s1.has(x)); } }
      }
      if (k < feats.length) idle(paso);
    };
    idle(paso);
  })();
  window.__VISOR = { H3_INFO, secGeom, S, D, CM, REG, REG_ORDER, map: V.map, refresh, rebuild, sectorOfLL, flyToSector, showPopup, setAlcance, dn, rn, regTitle, regOfCom, fmt, esc, comBounds, regBounds, scopeBounds, CHILE_BOUNDS, RASTER, setBasemap, switchTab, COMUNAS, updateMap, scopeTitle };

})();
