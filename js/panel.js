/* js/panel.js · Panel de análisis: pestañas, indicadores y gráficos del resumen, prioridades, tabla territorial (comunas / regiones),
   registros, calidad de las coordenadas, estado de la cartografía, selector de informes, miga de pan y título. */
'use strict';
(function () {
  const V = window.VISOR;
  const {
    $, $$, C, CAT, COMUNAS, D, debounce, dn, esc, fmt, GI, MESES, MESES_L, META, prioColor, REG_ORDER, regOfCom,
    regTitle, rn, S, scopeTitle, setAlcance, flyToSector, handleAct
  } = V;

  // =====================================================================
  //  UI: PANEL DE ANÁLISIS
  // =====================================================================
  function switchTab(t) {
    $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    $$('.tabpane').forEach(p => p.classList.toggle('active', p.id === 'tab-' + t));
    if (t === 'comunas') hintTabla();
  }
  /** Aviso «desplace para ver más columnas» cuando la tabla territorial no cabe en el panel. */
  function hintTabla() {
    const w = $('#tblCom') && $('#tblCom').parentElement, h = $('#tblHint');
    if (!$('#tab-comunas').classList.contains('active')) return;   // oculta: medir forzaría un recálculo de diseño
    if (w && h) h.hidden = !(w.scrollWidth > w.clientWidth + 2);
  }
  window.addEventListener('resize', debounce(hintTabla, 200));
  $$('.tab').forEach(b => b.onclick = () => switchTab(b.dataset.tab));

  let chYear, chMonth, chTf;
  Chart.defaults.color = '#9aa7b4'; Chart.defaults.borderColor = '#2d3946';
  Chart.defaults.font.family = getComputedStyle(document.documentElement).fontFamily; Chart.defaults.font.size = 11;
  const TF_CORTO = { 'Cumplimiento de Planes de Manejo': 'Control planes de manejo', 'Denuncias de Terceros': 'Denuncias de terceros', 'Actividades Programadas': 'Act. programadas' };
  function initCharts() {
    const base = { responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, useBorderRadius: true, borderRadius: 2 } }, tooltip: { mode: 'index', intersect: false } }, scales: { x: { grid: { display: false }, stacked: true }, y: { stacked: true, beginAtZero: true, grid: { color: '#26313d' }, ticks: { precision: 0 } } } };
    const bar = { borderRadius: { topLeft: 3, topRight: 3 }, borderSkipped: 'start', borderWidth: { top: 2 }, borderColor: '#1d2630', maxBarThickness: 22 };
    chYear = new Chart($('#chYear'), { type: 'bar', data: { labels: [], datasets: Object.entries(CAT.ti).map(([k, c]) => ({ label: k, data: [], backgroundColor: c, ...bar })) },
      options: { ...base, onClick: (e, els) => { if (!els.length) return; const y = +chYear.data.labels[els[0].index]; S.y0 = S.y1 = y; $('#y0').value = y; $('#y1').value = y; V.refresh(); } } });
    chMonth = new Chart($('#chMonth'), { type: 'bar', data: { labels: MESES, datasets: Object.entries(CAT.ti).map(([k, c]) => ({ label: k, data: [], backgroundColor: c, ...bar })) }, options: { ...base, plugins: { ...base.plugins, legend: { display: false } } } });
    chTf = new Chart($('#chTf'), { type: 'bar', data: { labels: [], datasets: Object.entries(CAT.tb).map(([k, c]) => ({ label: k, data: [], backgroundColor: c, borderRadius: 3, borderSkipped: 'start', borderColor: '#1d2630', borderWidth: { right: 2 }, maxBarThickness: 18 })) },
      options: { ...base, indexAxis: 'y', scales: { x: { stacked: true, beginAtZero: true, grid: { color: '#26313d' }, ticks: { precision: 0 } }, y: { stacked: true, grid: { display: false } } } } });
  }
  function renderSummary() {
    const R = S.filtered, n = R.length;
    let si = 0, sf = 0, den = 0, nat = 0, rec = 0, prev = 0;
    const ys = []; for (let y = S.y0; y <= S.y1; y++) ys.push(y);
    const tis = Object.keys(CAT.ti), tfs = Object.keys(CAT.tf), tbs = Object.keys(CAT.tb);
    const byY = tis.map(() => ys.map(() => 0)), byM = tis.map(() => Array(12).fill(0)), byTf = tbs.map(() => tfs.map(() => 0));
    for (const r of R) {
      si += r.si; sf += r.sf; if (r.tf === 'Denuncias de Terceros') den++; if (r.tb === 'Bosque nativo') nat++;
      if (r.y >= S.y1 - 2) rec++; else if (r.y >= S.y1 - 5) prev++;
      const t = tis.indexOf(r.ti); if (t >= 0) { byY[t][r.y - S.y0]++; if (r.m) byM[t][r.m - 1]++; }
      const b = tbs.indexOf(r.tb), f = tfs.indexOf(r.tf); if (b >= 0 && f >= 0) byTf[b][f]++;
    }
    const st = S.stats, sc = st.filter(x => x.scope), withN = sc.filter(x => x.n > 0).length, gaps = sc.filter(x => x.gap).length;
    const years = S.y1 - S.y0 + 1;
    const tr = prev ? (rec - prev) / prev : null;
    $('#kpis').innerHTML = [
      [fmt(n), 'Fiscalizaciones con infracción', `${fmt(n / years, 1)} por año en promedio`],
      [fmt(si, 1) + ' ha', 'Superficie infraccionada', `Fiscalizada: ${fmt(sf, 1)} ha`],
      [n ? fmt(den / n * 100) + ' %' : '–', 'Originadas por denuncia de terceros', `${fmt(n - den)} proactivas`],
      [n ? fmt(nat / n * 100) + ' %' : '–', 'En bosque nativo', `${fmt(n - nat)} en otros tipos de bosque`],
      [fmt(withN), 'Sectores con registros', `${fmt(sc.length ? (1 - withN / sc.length) * 100 : 0)} % de ${fmt(sc.length)} sin registros`],
      [tr == null ? '–' : (tr >= 0 ? '+' : '') + fmt(tr * 100) + ' %', `Últimos 3 años vs. 3 previos`, `${rec} vs. ${prev} · ${gaps} brechas detectadas`]
    ].map(([v, l, d]) => `<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div><div class="d">${d}</div></div>`).join('');
    chYear.data.labels = ys.map(String);
    chYear.data.datasets.forEach((ds, k) => { ds.data = byY[k]; }); chYear.update();
    chMonth.data.datasets.forEach((ds, k) => { ds.data = byM[k]; }); chMonth.update();
    chTf.data.labels = tfs.map(t => TF_CORTO[t] || t);
    chTf.data.datasets.forEach((ds, k) => { ds.data = byTf[k]; }); chTf.update();
    $('#insights').innerHTML = buildInsights(R, S.comStats, st).map(t => `<div class="insight">${t}</div>`).join('');
  }

  function buildInsights(R, cs, st) {
    const out = []; if (!R.length) return ['No hay registros con los filtros actuales.'];
    const regs = Object.values(S.regStats).filter(g => g.scope && g.n);
    const topR = regs.slice().sort((a, b) => b.n - a.n)[0];
    if (topR && regs.length > 1) out.push(`La <strong>${esc(regTitle(topR.reg))}</strong> concentra ${fmt(topR.n / R.length * 100)} % de las fiscalizaciones con infracción del filtro (${fmt(topR.n)} de ${fmt(R.length)}).`);
    const coms = Object.values(cs).filter(o => o.scope && o.n);
    const top = coms.slice().sort((a, b) => b.n - a.n)[0];
    if (top && coms.length > 1) out.push(`<strong>${dn(top.com)}</strong> es la comuna con más registros: ${fmt(top.n / R.length * 100)} % del filtro (${top.n} de ${fmt(R.length)}).`);
    const dens = coms.filter(o => o.dens != null && o.n >= 5).sort((a, b) => b.dens - a.dens)[0];
    if (dens && coms.length > 1) out.push(`Mayor densidad de infracciones: <strong>${dn(dens.com)}</strong>, ${fmt(dens.dens, 1)} por 100 km².`);
    const up = coms.filter(o => o.trend != null && o.prev >= 3).sort((a, b) => b.trend - a.trend)[0];
    if (up && up.trend > 0.2) out.push(`Mayor alza reciente: <strong>${dn(up.com)}</strong> (${up.rec} registros en ${S.y1 - 2}–${S.y1} contra ${up.prev} en los 3 años previos, +${fmt(up.trend * 100)} %).`);
    const mo = Array(12).fill(0); R.forEach(r => { if (r.m) mo[r.m - 1]++; }); const mm = mo.indexOf(Math.max(...mo));
    out.push(`Mes con más registros: <strong>${MESES_L[mm]}</strong> (${mo[mm]}). ${mo.slice(9).concat(mo.slice(0, 3)).reduce((a, b) => a + b, 0) > R.length / 2 ? 'Más de la mitad ocurre entre octubre y marzo.' : ''}`);
    const reac = coms.filter(o => o.n >= 10 && o.pPro != null).sort((a, b) => a.pPro - b.pPro)[0];
    if (reac && reac.pPro < 0.4) out.push(`En <strong>${dn(reac.com)}</strong> sólo ${fmt(reac.pPro * 100)} % de los hallazgos proviene de actividades proactivas; la detección depende de denuncias.`);
    const g = st.filter(x => x.gap).length; if (g) out.push(`${g} sectores sin registros están rodeados de focos de infracción (brechas). Revise la pestaña «Prioridades».`);
    return out;
  }

  function sectorItem(i, right) {
    const s = S.sectors[i], x = S.stats[i];
    return `<div class="pitem" data-sec="${i}"><span class="sc" style="background:${x.n || x.score ? prioColor(x.score) : '#8a96a3'}">${fmt(x.score)}</span>
      <span><div class="nm">${esc(s.name)} · ${dn(s.com)}</div><div class="mt">${x.n} registros · ${fmt(x.si, 1)} ha · vecinos ${fmt(x.P, 1)}</div></span>
      <span class="rt">${right}</span></div>`;
  }
  function renderPriority() {
    const st = S.stats, idx = st.map((_, i) => i).filter(i => st[i].scope);
    const top = idx.filter(i => st[i].n > 0).sort((a, b) => st[b].score - st[a].score).slice(0, 25);
    $('#listTop').innerHTML = top.map(i => sectorItem(i, `${st[i].cls}<br>${st[i].rec} recientes`)).join('') || '<div class="empty">Sin sectores</div>';
    const gaps = idx.filter(i => st[i].gap).sort((a, b) => st[b].P - st[a].P).slice(0, 20);
    $('#listGap').innerHTML = gaps.map(i => sectorItem(i, `${st[i].nbHits} vecinos<br>con registros`)).join('') || '<div class="empty">No se detectan brechas con los filtros actuales.</div>';
    const old = idx.filter(i => st[i].old).sort((a, b) => st[b].n - st[a].n).slice(0, 20);
    $('#listOld').innerHTML = old.map(i => sectorItem(i, `último<br>${st[i].last}`)).join('') || `<div class="empty">${S.y1 - S.y0 + 1 < 6 ? 'Requiere un período de al menos 6 años.' : 'No se detectan.'}</div>`;
    const hot = idx.filter(i => st[i].gi && st[i].gi[0] === 'h' && st[i].n > 0).sort((a, b) => st[b].z - st[a].z).slice(0, 20);
    $('#listHot').innerHTML = hot.map(i => sectorItem(i, `z ${fmt(st[i].z, 2)}<br>${GI[st[i].gi][1]}`)).join('') || '<div class="empty">Sin puntos calientes significativos.</div>';
    $$('#tab-prioridad .pitem').forEach(el => el.onclick = () => flyToSector(+el.dataset.sec));
  }
  function initWeights() {
    const lab = { rec: 'Recurrencia', sup: 'Superficie infraccionada', pre: 'Presión vecina', act: 'Actividad reciente' };
    $('#weights').innerHTML = Object.keys(S.w).map(k => `<div class="wrow"><span>${lab[k]}</span><input type="range" min="0" max="100" step="5" value="${S.w[k]}" data-w="${k}"><output>${S.w[k]}</output></div>`).join('');
    $$('#weights input').forEach(i => i.oninput = debounce(() => { S.w[i.dataset.w] = +i.value; i.nextElementSibling.textContent = i.value; V.refresh(true); }, 120));
  }

  const trendTd = t => `<td class="${t > 0.1 ? 'up' : t < -0.1 ? 'down' : ''}">${t != null ? (t > 0 ? '▲' : t < 0 ? '▼' : '') + fmt(Math.abs(t * 100)) + '%' : '–'}</td>`;
  const pct = v => v != null ? fmt(v * 100) + '%' : '–';
  function sortRows(rows, [k, dir], nameOf) {
    return rows.sort((a, b) => { const va = k === 'com' || k === 'nombre' ? nameOf(a) : a[k] ?? -1e9, vb = k === 'com' || k === 'nombre' ? nameOf(b) : b[k] ?? -1e9; return (typeof va === 'string' ? va.localeCompare(vb, 'es') : (va > vb ? 1 : va < vb ? -1 : 0)) * dir; });
  }
  function renderComunas() {
    $$('#tblMode button').forEach(b => b.classList.toggle('on', b.dataset.m === S.tblMode));
    if (S.tblMode === 'reg') return renderRegiones();
    const cs = Object.values(S.comStats).filter(o => o.scope && (o.n || o.secs));
    const multi = S.scope && S.scope.regs.size > 1;
    sortRows(cs, S.comSort, o => dn(o.com));
    const [k, dir] = S.comSort;
    const cols = [['com', 'Comuna']].concat(multi ? [['reg', 'Región']] : []).concat([['n', 'N°'], ['si', 'Sup. inf. (ha)'], ['dens', '/100 km²'], ['trend', 'Tend.'], ['pPro', 'Proactiva'], ['pEmpty', 'Sect. sin reg.'], ['gaps', 'Brechas']]).concat([['prio', 'Prioridad']]);
    $('#tblCom').innerHTML = `<thead><tr>${cols.map(([c, l]) => `<th data-k="${c}">${l}${c === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}<th></th></tr></thead><tbody>${cs.map(o => `<tr>
      <td>${dn(o.com)}</td>${multi ? `<td>${esc(rn(o.reg))}</td>` : ''}<td>${o.n}</td><td>${fmt(o.si, 1)}</td><td>${o.dens != null ? fmt(o.dens, 1) : '–'}</td>
      ${trendTd(o.trend)}<td>${pct(o.pPro)}</td><td>${pct(o.pEmpty)}</td><td>${o.gaps}</td>
      <td><span class="dotc" style="background:${prioColor(o.prio)}"></span>${fmt(o.prio)}</td>
      <td class="acts"><button class="link" data-z="${esc(o.com)}">Ver</button><button class="link" data-r="${esc(o.com)}">Informe</button></td></tr>`).join('')}</tbody>`;
    $$('#tblCom th[data-k]').forEach(th => th.onclick = () => { const c = th.dataset.k; S.comSort = [c, S.comSort[0] === c ? -S.comSort[1] : (c === 'com' ? 1 : -1)]; renderComunas(); });
    $$('#tblCom [data-z]').forEach(b => b.onclick = () => handleAct('comZoom', b.dataset.z));
    $$('#tblCom [data-r]').forEach(b => b.onclick = () => handleAct('comReport', b.dataset.r));
    hintTabla();
  }
  function renderRegiones() {
    const rs = Object.values(S.regStats);
    sortRows(rs, S.regSort, g => g.nombre);
    const [k, dir] = S.regSort;
    const cols = [['orden', 'Región'], ['n', 'N°'], ['si', 'Sup. inf. (ha)'], ['dens', '/100 km²'], ['trend', 'Tend.'], ['pPro', 'Proactiva'], ['comsW', 'Comunas c/ reg.'], ['gaps', 'Brechas'], ['hot', 'Pto. caliente']].concat([['prio', 'Prioridad']]);
    $('#tblCom').innerHTML = `<thead><tr>${cols.map(([c, l]) => `<th data-k="${c}">${l}${c === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}<th></th></tr></thead><tbody>${rs.map(g => `<tr class="${g.scope ? '' : 'dim'}">
      <td><button class="link" data-only="${g.reg}" title="Filtrar sólo esta región">${esc(g.nombre)}</button></td><td>${fmt(g.n)}</td><td>${fmt(g.si, 1)}</td><td>${g.dens != null ? fmt(g.dens, 2) : '–'}</td>
      ${trendTd(g.trend)}<td>${pct(g.pPro)}</td><td>${g.comsW} / ${g.coms}</td><td>${g.gaps}</td><td>${g.hot}</td>
      <td>${g.scope ? `<span class="dotc" style="background:${prioColor(g.prio)}"></span>${fmt(g.prio)}` : '–'}</td>
      <td class="acts"><button class="link" data-z="${g.reg}">Ver</button><button class="link" data-r="${g.reg}">Informe</button></td></tr>`).join('')}</tbody>`;
    $$('#tblCom th[data-k]').forEach(th => th.onclick = () => { const c = th.dataset.k; S.regSort = [c, S.regSort[0] === c ? -S.regSort[1] : (c === 'orden' ? 1 : -1)]; renderComunas(); });
    $$('#tblCom [data-only]').forEach(b => b.onclick = () => handleAct('regOnly', b.dataset.only));
    $$('#tblCom [data-z]').forEach(b => b.onclick = () => handleAct('regZoom', b.dataset.z));
    $$('#tblCom [data-r]').forEach(b => b.onclick = () => handleAct('regReport', b.dataset.r));
    hintTabla();
  }
  $$('#tblMode button').forEach(b => b.onclick = () => { S.tblMode = b.dataset.m; renderComunas(); });

  function renderRecords() {
    let R = S.filtered;
    if (S.regSector != null) R = R.filter(r => r._sec === S.regSector);
    R = R.slice().sort((a, b) => (b.f || '').localeCompare(a.f || ''));
    $('#regTitle').innerHTML = S.regSector != null ? `Registros del sector ${esc(S.sectors[S.regSector].name)} (${R.length}) <button class="link" id="regAll">ver todos</button>` : `Registros (${fmt(R.length)})`;
    if ($('#regAll')) $('#regAll').onclick = () => { S.regSector = null; renderRecords(); };
    $('#regList').innerHTML = R.slice(0, S.regShown).map(r => `<div class="reg" data-i="${r._i}"><div class="r1"><strong>${esc(r.inf)}</strong><span>${r.f ? r.f.split('-').reverse().join('-') : ''}</span></div>
      <div class="r2"><span class="dotc" style="background:${CAT.ti[r.ti] || C.neutral}"></span>${esc(r.ti)} · ${esc(r.tb)} · ${dn(r.com)} · ${fmt(r.si, 2)} ha${r._has ? '' : ' · sin ubicación'}</div></div>`).join('') || '<div class="empty">Sin registros</div>';
    $('#regMore').hidden = R.length <= S.regShown;
    $$('#regList .reg').forEach(el => el.onclick = () => handleAct('rec', el.dataset.i));
  }
  $('#regMore').onclick = () => { S.regShown += 150; renderRecords(); };

  // ---------- Calidad de las coordenadas («Registros y calidad» › «Calidad y fuentes») ----------
  function renderQuality() {
    const q = {}; D.forEach(r => { q[r.q] = (q[r.q] || 0) + 1; });
    const CQ = META.calidad || {};
    const tp = { ok: 0, huso: 0, otra_comuna: 0, fuera: 0 };
    const rows = REG_ORDER.map(cod => {
      const c = CQ[cod] || { puntos: {}, registros: {} }, p = c.puntos || {}, rr = c.registros || {};
      Object.keys(tp).forEach(k => { tp[k] += p[k] || 0; });
      return `<tr><td>${esc(rn(cod))}</td><td>${fmt(p.ok || 0)}</td><td>${fmt(p.huso || 0)}</td><td>${fmt(p.otra_comuna || 0)}</td><td>${fmt(p.fuera || 0)}</td><td>${fmt(rr.sin || 0)}</td></tr>`;
    }).join('');
    $('#quality').innerHTML = `<div class="qrow"><span>Fiscalizaciones en la hoja Detalle</span><strong>${fmt(D.length)}</strong></div>
      <div class="qrow"><span>Con ubicación válida (en su comuna, huso corregido u otra comuna)</span><strong>${fmt((q.ok || 0) + (q.huso || 0) + (q.otra_comuna || 0))}</strong></div>
      <div class="qrow"><span>Ubicadas con huso corregido</span><strong>${fmt(q.huso || 0)}</strong></div>
      <div class="qrow"><span>Ubicadas en otra comuna</span><strong>${fmt(q.otra_comuna || 0)}</strong></div>
      <div class="qrow"><span>Coordenadas fuera de Chile</span><strong>${fmt(q.fuera || 0)}</strong></div>
      <div class="qrow"><span>Sin coordenadas registradas</span><strong>${fmt(q.sin || 0)}</strong></div>
      <h4>Puntos por región</h4>
      <div class="table-wrap"><table class="tbl qtab"><thead><tr><th>Región</th><th title="Puntos en su comuna declarada">En comuna</th><th title="Puntos ubicados con huso corregido">Huso corr.</th><th title="Puntos que caen en otra comuna de Chile">Otra com.</th><th title="Puntos fuera de Chile">Fuera</th><th title="Fiscalizaciones sin coordenadas">Sin coord.</th></tr></thead>
      <tbody>${rows}<tr><td><strong>Total</strong></td><td><strong>${fmt(tp.ok)}</strong></td><td><strong>${fmt(tp.huso)}</strong></td><td><strong>${fmt(tp.otra_comuna)}</strong></td><td><strong>${fmt(tp.fuera)}</strong></td><td><strong>${fmt(q.sin || 0)}</strong></td></tr></tbody></table></div>
      <p><button class="link" id="expQual">Descargar CSV de puntos con huso corregido, en otra comuna o fuera de Chile</button></p>
      <p class="hint">Clasificación hecha con los polígonos comunales completos de la BCN (herramientas/generar_datos.py). «Otra comuna»: el punto cae en Chile, pero no en la comuna declarada; se mantiene su ubicación. Las fiscalizaciones sin ubicación válida se cuentan en los totales y en las tablas, pero no en el mapa ni en los sectores.</p>`;
    $('#expQual').onclick = () => {
      const out = [];
      D.forEach(r => r.pts.forEach(p => { if (p[6] === 'ok') return;
        out.push([r.inf, r.id, rn(r.reg), dn(r.com), p[6] === 'otra_comuna' ? dn(p[8]) : p[6] === 'fuera' ? 'Fuera de Chile' : dn(r.com), { huso: 'Huso corregido', otra_comuna: 'Otra comuna', fuera: 'Fuera de Chile' }[p[6]] || p[6], p[2], p[3], p[4], p[7] ?? '', p[5] ?? '', V.csvNum(p[0], 5), V.csvNum(p[1], 5)]); }));
      V.download('puntos_calidad_coordenadas.csv', '﻿' + [['N° informe', 'ID fiscalización', 'Región', 'Comuna declarada', 'Comuna según coordenadas', 'Calidad', 'Punto', 'Este (m)', 'Norte (m)', 'Huso declarado', 'Huso usado', 'Longitud', 'Latitud']].concat(out).map(r => r.map(V.csvCell).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
    };
  }
  function renderBCNStatus() {
    $('#bcnStatus').innerHTML = S.comunas
      ? `✔ Límites comunales cargados: ${S.comunas.features.length} comunas${S.comunas._src ? ' · ' + esc(S.comunas._src) : ' (Mapoteca BCN, incluida)'}.`
      : 'No hay límites comunales cargados. Descargue la capa «División comunal» desde la Mapoteca de la BCN y cárguela aquí.';
    if (S.sectorFC) $('#bcnStatus').innerHTML += `<br>✔ Capa de sectores: ${S.sectorFC.features.length} polígonos (${esc(S.sectorFC._src || '')}).`;
    $('#bcnBanner').hidden = !!S.comunas;
    $('#secMode').querySelector('[value=poly]').disabled = !S.sectorFC;
  }
  function renderScopeSelect() {
    const sc = S.scope, cur = $('#repScope').value;
    const regs = REG_ORDER.filter(r => sc.regs.has(r)), coms = sc.coms.filter(c => (S.comStats[c] || {}).n);
    $('#repScope').innerHTML = `<option value="__nacional">Nacional (comparativo regional)</option>` +
      `<optgroup label="Regiones">${regs.map(r => `<option value="__reg:${r}">${esc(regTitle(r))}</option>`).join('')}</optgroup>` +
      `<optgroup label="Comunas con registros">${coms.map(c => `<option value="${esc(c)}">Comuna de ${dn(c)}</option>`).join('')}</optgroup>`;
    const def = sc.nivel === 'comuna' ? sc.coms[0] : sc.nivel === 'region' && regs.length === 1 ? '__reg:' + regs[0] : '__nacional';
    $('#repScope').value = [...$('#repScope').options].some(o => o.value === cur) && S._lastScopeKey === sc.key ? cur : def;
    S._lastScopeKey = sc.key;
  }
  /** Miga de pan «Chile › Región › Comuna»: cada nivel anterior es un botón que vuelve a ese alcance. */
  function renderMigas() {
    const sc = S.scope, el = $('#migas'); if (!el || !sc) return;
    const sep = '<span class="sep">›</span>', btn = (a, t) => `<button data-a="${a}">${esc(t)}</button>`;
    let h;
    if (sc.nivel === 'nacional') h = '<span class="act">Chile</span><span class="nota">· clic en una región para entrar</span>';
    else if (sc.nivel === 'comuna') { const c = sc.coms[0], r = regOfCom(c); h = btn('', 'Chile') + sep + btn('reg:' + r, rn(r)) + sep + `<span class="act">${esc(dn(c))}</span>`; }
    else if (sc.regs.size === 1) {
      const r = [...sc.regs][0], all = COMUNAS.filter(c => regOfCom(c) === r).length;
      h = btn('', 'Chile') + sep + (sc.coms.length < all ? btn('reg:' + r, rn(r)) + sep + `<span class="act">${sc.coms.length} comunas</span>` : `<span class="act">${esc(rn(r))}</span>`);
    } else h = btn('', 'Chile') + sep + `<span class="act">${sc.regs.size} regiones</span>`;
    el.innerHTML = h;
    el.querySelectorAll('button').forEach(b => b.onclick = () => setAlcance(b.dataset.a ? { reg: +b.dataset.a.slice(4) } : null));
  }
  function updateTitle() {
    const t = scopeTitle();
    $('#title').textContent = 'Fiscalizaciones con infracción · ' + t;
    document.title = 'Visor de fiscalizaciones con infracción · ' + t;
  }

  // «Registros y calidad»: dos sub-secciones
  $$('#regMode button').forEach(b => b.onclick = () => {
    $$('#regMode button').forEach(x => x.classList.toggle('on', x === b));
    $('#subRegistros').hidden = b.dataset.m !== 'reg'; $('#subCalidad').hidden = b.dataset.m !== 'cal';
  });
  $('#btnToggleFilters').onclick = () => $('#filters').classList.toggle('open');
  $('#btnTogglePanel').onclick = () => $('#panel').classList.toggle('open');

  Object.assign(V, {
    switchTab, hintTabla, initCharts, renderSummary, buildInsights, sectorItem, renderPriority, initWeights,
    sortRows, renderComunas, renderRegiones, renderRecords, renderQuality, renderBCNStatus, renderScopeSelect,
    renderMigas, updateTitle, TF_CORTO, trendTd, pct
  });
})();
