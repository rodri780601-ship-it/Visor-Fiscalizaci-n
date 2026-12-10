/* Generador de informes imprimibles (nacional, regional, comunal y de sector) */
'use strict';
window.REPORT = (function () {
  // Siglas usuales de las regiones (numeración tradicional), para ejes de gráficos.
  const SIGLA = { 15: 'XV', 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 13: 'RM', 6: 'VI', 7: 'VII', 16: 'XVI', 8: 'VIII', 9: 'IX', 14: 'XIV', 10: 'X', 11: 'XI', 12: 'XII' };

  function svgStack(labels, series, o = {}) {
    const W = o.w || 680, H = o.h || 190, pl = 34, pr = 8, pt = 14, pb = 26;
    const tot = labels.map((_, i) => series.reduce((a, s) => a + s.values[i], 0));
    const mx = Math.max(1, ...tot), step = niceStep(mx), top = Math.ceil(mx / step) * step;
    const bw = (W - pl - pr) / labels.length, barW = Math.min(26, bw * 0.7);
    const y = v => pt + (H - pt - pb) * (1 - v / top);
    let g = '';
    for (let t = 0; t <= top; t += step) g += `<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" stroke="#e3e7ec"/><text x="${pl - 5}" y="${y(t) + 3.5}" text-anchor="end" font-size="9.5" fill="#6b7682">${t}</text>`;
    labels.forEach((l, i) => {
      const x = pl + bw * i + (bw - barW) / 2; let acc = 0;
      series.forEach(s => {
        const v = s.values[i]; if (!v) return;
        const y0 = y(acc), y1 = y(acc + v); acc += v;
        g += `<rect x="${x}" y="${y1}" width="${barW}" height="${Math.max(0, y0 - y1 - 1.5)}" rx="2" fill="${s.color}"><title>${l} · ${s.name}: ${v}</title></rect>`;
      });
      if (tot[i] === mx) g += `<text x="${x + barW / 2}" y="${y(tot[i]) - 4}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#1d2630">${tot[i]}</text>`;
      g += `<text x="${x + barW / 2}" y="${H - 9}" text-anchor="middle" font-size="9.5" fill="#6b7682">${l}</text>`;
    });
    g += `<line x1="${pl}" x2="${W - pr}" y1="${y(0)}" y2="${y(0)}" stroke="#9aa5b1"/>`;
    const leg = series.length > 1 ? `<div class="leg">${series.map(s => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>` : '';
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>${leg}`;
  }
  function niceStep(mx) { const raw = mx / 4, p = Math.pow(10, Math.floor(Math.log10(raw))); const n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }

  function countBy(R, k) { const o = {}; R.forEach(r => { o[r[k]] = (o[r[k]] || 0) + 1; }); return Object.entries(o).sort((a, b) => b[1] - a[1]); }
  function sumBy(R, k, f) { const o = {}; R.forEach(r => { o[r[k]] = (o[r[k]] || 0) + r[f]; }); return o; }

  function tableCount(R, k, title, c) {
    const rows = countBy(R, k), si = sumBy(R, k, 'si');
    return `<table class="t"><thead><tr><th>${title}</th><th>N°</th><th>%</th><th>Sup. infr. (ha)</th></tr></thead><tbody>${rows.map(([v, n]) => `<tr><td>${c.esc(k === 'com' ? c.dn(v) : v)}</td><td>${n}</td><td>${c.fmt(n / R.length * 100, 1)}</td><td>${c.fmt(si[v], 2)}</td></tr>`).join('')}</tbody></table>`;
  }

  function sectorRows(idx, c, extra) {
    const { S, fmt, esc, dn, GI, prioColor } = c;
    return idx.map(i => {
      const s = S.sectors[i], x = S.stats[i], u = c.GEO.toUTM(s.c[0], s.c[1]) || [];
      return `<tr><td><span class="sw" style="background:${x.n || x.score ? prioColor(x.score) : '#c7ced6'}"></span><span class="nw">${esc(s.name)}</span></td><td class="mono">${s.h3 || ''}</td><td>${dn(s.com)}${c._multiReg ? ' <span class="note">(' + esc(c.rn(c.regOfCom(s.com))) + ')</span>' : ''}</td><td><strong>${fmt(x.score)}</strong></td><td>${esc(x.cls)}</td><td>${x.n}</td><td>${x.rec}</td><td>${fmt(x.si, 2)}</td><td>${fmt(x.P, 1)}</td><td>${GI[x.gi || 'ns'][1]}</td><td>${x.last ?? '—'}</td><td class="mono nw">${u[0] ? Math.round(u[0]) + ' / ' + Math.round(u[1]) + ' / ' + u[2] : ''}</td>${extra ? `<td>${extra(i)}</td>` : ''}</tr>`;
    }).join('');
  }
  const SEC_HEAD = (extra) => `<thead><tr><th>Sector</th><th>ID H3</th><th>Comuna</th><th>Índice</th><th>Clase</th><th>N°</th><th>Últ. 3 años</th><th>Sup. infr. (ha)</th><th>Presión vecina</th><th>Gi*</th><th>Último</th><th>Centro UTM (E / N / huso)</th>${extra ? `<th>${extra}</th>` : ''}</tr></thead>`;

  function recommendations(R, idxAll, c, comStat) {
    const { S, fmt, dn, MESES_L } = c, st = S.stats, out = [];
    if (!R.length) return ['No hay registros para el ámbito y los filtros seleccionados.'];
    const crit = idxAll.filter(i => st[i].n > 0 && st[i].score >= 60).sort((a, b) => st[b].score - st[a].score);
    if (crit.length) out.push(`<strong>Focos críticos.</strong> Priorizar la fiscalización en ${crit.slice(0, 6).map(i => S.sectors[i].name).join(', ')}${crit.length > 6 ? ` y ${crit.length - 6} sectores más` : ''} (índice ≥ 60), que combinan recurrencia, superficie afectada y presión del entorno.`);
    const hot = idxAll.filter(i => st[i].gi && st[i].gi[0] === 'h' && ['h99', 'h95'].includes(st[i].gi));
    if (hot.length) out.push(`<strong>Conglomerados.</strong> ${hot.length} sectores forman puntos calientes significativos (Gi*, 95 % o más). Conviene abordarlos como un área de patrullaje continua, no como predios aislados.`);
    const gaps = idxAll.filter(i => st[i].gap).sort((a, b) => st[b].P - st[a].P);
    if (gaps.length) out.push(`<strong>Brechas de cobertura.</strong> ${gaps.length} sectores sin registros están contiguos a focos de infracción (${gaps.slice(0, 6).map(i => S.sectors[i].name).join(', ')}${gaps.length > 6 ? '…' : ''}). Son candidatos a patrullaje preventivo o a verificación con imágenes satelitales.`);
    const old = idxAll.filter(i => st[i].old);
    if (old.length) out.push(`<strong>Focos históricos sin registros recientes.</strong> ${old.length} sectores tuvieron 3 o más infracciones en el período pero ninguna en los últimos 3 años. Verificar si responde a una baja real o a menor presencia de control.`);
    const den = R.filter(r => r.tf === 'Denuncias de Terceros').length / R.length;
    if (den > 0.55) out.push(`<strong>Detección reactiva.</strong> ${fmt(den * 100)} % de los hallazgos se originó en denuncias de terceros. Se recomienda aumentar las actividades programadas (inspección predial, patrullaje) en los sectores prioritarios.`);
    const mo = Array(12).fill(0); R.forEach(r => { if (r.m) mo[r.m - 1]++; });
    const pk = mo.indexOf(Math.max(...mo)), pre = (pk + 11) % 12;
    out.push(`<strong>Calendario.</strong> El mes con más registros es ${MESES_L[pk]} (${mo[pk]}). Programar campañas desde ${MESES_L[pre]}.`);
    if (comStat && comStat.trend != null) {
      if (comStat.trend > 0.2) out.push(`<strong>Tendencia al alza.</strong> Los registros de ${S.y1 - 2}–${S.y1} superan en ${fmt(comStat.trend * 100)} % a los de los 3 años previos.`);
      else if (comStat.trend < -0.2) out.push(`<strong>Tendencia a la baja.</strong> Los registros de ${S.y1 - 2}–${S.y1} son ${fmt(-comStat.trend * 100)} % menores que en los 3 años previos. Contrastar con el esfuerzo de fiscalización del período.`);
    }
    const nat = R.filter(r => r.tb === 'Bosque nativo').length / R.length;
    if (nat > 0.7) out.push(`<strong>Recurso afectado.</strong> ${fmt(nat * 100)} % de las infracciones ocurre en bosque nativo (Ley 20.283); la corta no autorizada es la infracción dominante.`);
    return out;
  }

  const CSS = `
    @page{size:A4;margin:14mm 13mm}
    *{box-sizing:border-box}body{font-family:"Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;color:#1d2630;font-size:11px;margin:0;background:#f2f4f6}
    .page{max-width:820px;margin:0 auto;background:#fff;padding:28px 34px 40px}
    header{border-bottom:3px solid #2f7d55;padding-bottom:10px;margin-bottom:14px}
    .kicker{font-size:10.5px;letter-spacing:.6px;text-transform:uppercase;color:#2f7d55;font-weight:700}
    h1{font-size:21px;margin:4px 0 2px}h2{font-size:14px;margin:22px 0 8px;padding-bottom:4px;border-bottom:1px solid #dfe4e9;break-after:avoid}
    h3{font-size:12px;margin:14px 0 6px}
    .meta{color:#5b6672;font-size:10.5px;line-height:1.5}
    .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0}
    .kpi{background:#f4f6f8;border-radius:6px;padding:8px 10px}.kpi b{font-size:17px;display:block}.kpi span{color:#5b6672;font-size:10px}
    table.t{border-collapse:collapse;width:100%;margin:6px 0 10px;font-size:10.5px;break-inside:auto}
    .t th{background:#eef1f4;text-align:left;padding:5px 6px;font-weight:600;border-bottom:1px solid #cfd6dd}
    .t td{padding:4px 6px;border-bottom:1px solid #e6eaee;vertical-align:top}.t tr{break-inside:avoid}
    .t td:not(:first-child):not(:nth-child(2)),.t th:not(:first-child):not(:nth-child(2)){text-align:right}
    .t.left td,.t.left th{text-align:left!important}
    .grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
    .sw{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px;vertical-align:middle}
    .leg{display:flex;gap:14px;font-size:10px;color:#5b6672;margin-top:2px}.leg i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;vertical-align:middle}
    .rec{margin:6px 0;padding:7px 10px;background:#f4f8f5;border-left:3px solid #2f7d55;border-radius:4px;line-height:1.5}
    .mapimg{width:100%;border-radius:6px;margin:6px 0;border:1px solid #dfe4e9}
    .note{color:#5b6672;font-size:9.8px;line-height:1.5}
    .nw{white-space:nowrap}.mono{font-family:Consolas,monospace;font-size:9.8px}
    .bar{position:sticky;top:0;background:#1d2630;color:#fff;padding:8px 14px;display:flex;justify-content:space-between;align-items:center;font-size:12px}
    .bar button{background:#3fae7a;border:none;color:#06150d;font-weight:700;padding:6px 12px;border-radius:5px;cursor:pointer}
    @media print{.bar{display:none}body{background:#fff}.page{padding:0;max-width:none}h2{break-after:avoid}}`;

  async function open(scope, c) {
    const w = window.open('', '_blank');
    if (!w) { alert('El navegador bloqueó la ventana del informe. Permita las ventanas emergentes para este visor.'); return; }
    w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Generando informe…</title></head><body style="font-family:sans-serif;padding:40px;color:#444">Generando informe… preparando el mapa.</body></html>`);
    try {
      const html = await build(scope, c);
      w.document.open(); w.document.write(html); w.document.close();
    } catch (e) {
      console.error(e); w.document.body.textContent = 'No se pudo generar el informe: ' + e.message;
    }
  }

  async function build(scope, c) {
    const { S, fmt, esc, dn, MESES, prioColor } = c, st = S.stats;
    let R, title, sub, idxAll, bounds, comStat = null;
    const inScope = i => st[i].scope;
    const allIdx = () => S.sectors.map((_, i) => i).filter(inScope);
    c._multiReg = false;
    if (scope.type === 'nacional') {
      R = S.filtered; title = S.scope.nivel === 'nacional' ? 'Chile' : c.scopeTitle(); sub = 'Informe nacional · comparativo regional';
      idxAll = allIdx(); bounds = c.scopeBounds(); comStat = null; c._multiReg = S.scope.regs.size > 1;
    } else if (scope.type === 'region') {
      R = S.filtered.filter(r => r.reg === scope.reg); title = c.regTitle(scope.reg); sub = 'Informe regional · comparativo comunal';
      idxAll = allIdx().filter(i => c.regOfCom(S.sectors[i].com) === scope.reg); bounds = c.regBounds(scope.reg);
      comStat = S.regStats[scope.reg];
    } else if (scope.type === 'comuna') {
      R = S.filtered.filter(r => r.com === scope.com); title = 'Comuna de ' + dn(scope.com); sub = 'Informe comunal · ' + c.regTitle(c.regOfCom(scope.com));
      idxAll = allIdx().filter(i => S.sectors[i].com === scope.com); bounds = c.comBounds(scope.com);
      comStat = S.comStats[scope.com];
    } else {
      const s = S.sectors[scope.i];
      R = S.filtered.filter(r => r._sec === scope.i); title = `Sector ${s.name} · ${dn(s.com)}`; sub = 'Informe de sector';
      idxAll = [scope.i].concat(s.nb1, s.nb2).filter(inScope);
      const d = S.secMode === 'poly' ? 0.03 : c.H3_INFO[S.h3Res].lado * 0.03;
      bounds = [[s.c[0] - d * 1.3, s.c[1] - d], [s.c[0] + d * 1.3, s.c[1] + d]];
    }
    const img = await c.captureMap(bounds);
    const n = R.length, si = R.reduce((a, r) => a + r.si, 0), sf = R.reduce((a, r) => a + r.sf, 0);
    const years = []; for (let y = S.y0; y <= S.y1; y++) years.push(y);
    const rec = R.filter(r => r.y >= S.y1 - 2).length, prev = R.filter(r => r.y >= S.y1 - 5 && r.y < S.y1 - 2).length;
    const withN = idxAll.filter(i => st[i].n > 0).length;
    const today = new Date().toLocaleDateString('es-CL', { day: '2-digit', month: 'long', year: 'numeric' });

    const kpis = [
      [fmt(n), 'fiscalizaciones con infracción'], [fmt(si, 1) + ' ha', 'superficie infraccionada'],
      [fmt(sf, 1) + ' ha', 'superficie fiscalizada'], [prev ? ((rec - prev) / prev >= 0 ? '+' : '') + fmt((rec - prev) / prev * 100) + ' %' : '–', `${S.y1 - 2}–${S.y1} vs. 3 años previos`],
      [n ? fmt(R.filter(r => r.tf === 'Denuncias de Terceros').length / n * 100) + ' %' : '–', 'originadas por denuncia'],
      [n ? fmt(R.filter(r => r.tb === 'Bosque nativo').length / n * 100) + ' %' : '–', 'en bosque nativo'],
      [scope.type === 'sector' ? fmt(st[scope.i].score) : fmt(withN), scope.type === 'sector' ? 'índice de prioridad' : 'sectores con registros'],
      [scope.type === 'sector' ? fmt(st[scope.i].P, 1) : fmt(idxAll.length - withN), scope.type === 'sector' ? 'presión vecina' : 'sectores sin registros']
    ];

    const yearChart = svgStack(years.map(String), Object.entries(c.CAT.ti).map(([k, col]) => ({ name: k, color: col, values: years.map(y => R.filter(r => r.y === y && r.ti === k).length) })));
    const monthChart = svgStack(MESES, [{ name: 'Fiscalizaciones', color: '#5b7da3', values: MESES.map((_, i) => R.filter(r => r.m === i + 1).length) }], { h: 150 });

    let H = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)} – Informe de fiscalizaciones</title><style>${CSS}</style></head><body>
    <div class="bar"><span>Informe generado desde el visor de fiscalizaciones</span><button onclick="window.print()">Imprimir / guardar PDF</button></div>
    <div class="page"><header><div class="kicker">${esc(sub)}</div><h1>${esc(title)}</h1>
    <div class="meta">Fiscalizaciones con infracción (corta no autorizada e incumplimiento del plan de manejo) · ${esc(c.META.fuente || 'Base SAFF')} · datos al ${(c.META.corte || '').split('-').reverse().join('-')} · emitido el ${today}<br>
    Filtros: ${c.filterSummary().map(esc).join(' · ')}<br>Alcance del visor: ${esc(c.scopeTitle())} · Unidad de análisis: ${S.secMode === 'poly' ? 'polígonos cargados (' + esc(S.sectorFC._src || '') + ')' : 'celdas H3 resolución ' + S.h3Res + ' (≈' + String(c.H3_INFO[S.h3Res].km2).replace('.', ',') + ' km², lado ≈' + String(c.H3_INFO[S.h3Res].lado).replace('.', ',') + ' km)'} · Ponderación del índice: recurrencia ${S.w.rec}, superficie ${S.w.sup}, presión vecina ${S.w.pre}, actividad reciente ${S.w.act}</div></header>
    <div class="kpis">${kpis.map(([v, l]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
    ${img ? `<img class="mapimg" src="${img}" alt="Mapa del ámbito del informe">` + '<div class="note">Vista del mapa con las capas activas al momento de generar el informe.</div>' : ''}`;

    H += `<h2>1. Síntesis y recomendaciones</h2>${recommendations(R, idxAll, c, comStat).map(t => `<div class="rec">${t}</div>`).join('')}`;
    H += `<h2>2. Evolución temporal</h2><h3>Fiscalizaciones por año y tipo de infracción</h3>${yearChart}
      <table class="t"><thead><tr><th>Año</th>${years.map(y => `<th>${y}</th>`).join('')}</tr></thead><tbody><tr><td>N°</td>${years.map(y => `<td>${R.filter(r => r.y === y).length}</td>`).join('')}</tr><tr><td>Ha infr.</td>${years.map(y => `<td>${fmt(R.filter(r => r.y === y).reduce((a, r) => a + r.si, 0), 1)}</td>`).join('')}</tr></tbody></table>
      <h3>Estacionalidad (por mes de la fiscalización)</h3>${monthChart}`;
    H += `<h2>3. Caracterización</h2><div class="grid2"><div>${tableCount(R, 'ti', 'Tipo de infracción', c)}${tableCount(R, 'tb', 'Tipo de bosque', c)}${tableCount(R, 'est', 'Estado', c)}</div><div>${tableCount(R, 'tf', 'Tipo de actividad', c)}${tableCount(R, 'ori', 'Origen', c)}${tableCount(R, 'sub', 'Subtipo', c)}</div></div>`;

    let nn = 4;
    const pctTxt = v => v != null ? fmt(v * 100) + ' %' : '–', trTxt = t => t != null ? (t >= 0 ? '+' : '') + fmt(t * 100) + ' %' : '–';
    const comTable = cs => `<table class="t"><thead><tr><th>Comuna</th><th>Provincia</th>${c._multiReg ? '<th>Región</th>' : ''}<th>N°</th><th>Sup. infr. (ha)</th><th>/100 km²</th><th>Tendencia</th><th>Proactiva</th><th>Sectores sin reg.</th><th>Brechas</th><th>Pto. caliente</th><th>Prioridad</th></tr></thead><tbody>
        ${cs.map(o => `<tr><td><span class="sw" style="background:${prioColor(o.prio)}"></span>${dn(o.com)}</td><td>${esc((c.CM[o.com] || [])[3] || '')}</td>${c._multiReg ? `<td>${esc(c.rn(o.reg))}</td>` : ''}<td>${o.n}</td><td>${fmt(o.si, 1)}</td><td>${o.dens != null ? fmt(o.dens, 1) : '–'}</td><td>${trTxt(o.trend)}</td><td>${pctTxt(o.pPro)}</td><td>${pctTxt(o.pEmpty)}</td><td>${o.gaps}</td><td>${o.hot}</td><td><strong>${fmt(o.prio)}</strong></td></tr>`).join('')}</tbody></table>`;
    const notaPrio = '<p class="note">Prioridad comunal = promedio del índice de sus 3 sectores con mayor puntaje; prioridad regional = promedio de los 3 sectores con mayor puntaje de la región. Una comuna sin sectores propios («–» en sectores sin reg.: es menor que una celda H3) se evalúa con los sectores donde caen sus registros. «Proactiva» = actividades programadas + control de planes de manejo.</p>';
    if (scope.type === 'nacional') {
      const rs = Object.values(S.regStats).filter(g => g.scope).sort((a, b) => a.orden - b.orden);
      H += `<h2>${nn++}. Comparativo regional</h2><table class="t"><thead><tr><th>Región</th><th>N°</th><th>%</th><th>Sup. infr. (ha)</th><th>/100 km²</th><th>Tendencia</th><th>Proactiva</th><th>Comunas con reg.</th><th>Brechas</th><th>Pto. caliente</th><th>Prioridad</th></tr></thead><tbody>
        ${rs.map(g => `<tr><td><span class="sw" style="background:${prioColor(g.prio)}"></span>${esc(g.nombre)}</td><td>${fmt(g.n)}</td><td>${fmt(n ? g.n / n * 100 : 0, 1)}</td><td>${fmt(g.si, 1)}</td><td>${g.dens != null ? fmt(g.dens, 2) : '–'}</td><td>${trTxt(g.trend)}</td><td>${pctTxt(g.pPro)}</td><td>${g.comsW} / ${g.coms}</td><td>${g.gaps}</td><td>${g.hot}</td><td><strong>${fmt(g.prio)}</strong></td></tr>`).join('')}</tbody></table>
        ${svgStack(rs.map(g => SIGLA[g.reg] || g.nombre.slice(0, 4)), Object.entries(c.CAT.tb).map(([k, col]) => ({ name: k, color: col, values: rs.map(g => R.filter(r => r.reg === g.reg && r.tb === k).length) })), { h: 200 })}
        <p class="note">Regiones de norte a sur (${rs.map(g => `${SIGLA[g.reg]} = ${esc(g.nombre)}`).join('; ')}). Barras: fiscalizaciones por tipo de bosque.</p>${notaPrio}`;
      const cs = Object.values(S.comStats).filter(o => o.scope && o.n).sort((a, b) => b.prio - a.prio).slice(0, 30);
      H += `<h2>${nn++}. Ranking de comunas (30 con mayor prioridad)</h2>${comTable(cs)}`;
    }
    if (scope.type === 'region') {
      const cs = Object.values(S.comStats).filter(o => o.scope && o.reg === scope.reg).sort((a, b) => b.prio - a.prio);
      H += `<h2>${nn++}. Comparativo comunal</h2>${comTable(cs)}${notaPrio}`;
    }

    if (c.opts.sectors && scope.type !== 'sector') {
      const top = idxAll.filter(i => st[i].n > 0).sort((a, b) => st[b].score - st[a].score).slice(0, scope.type === 'comuna' ? 20 : 25);
      const gaps = idxAll.filter(i => st[i].gap).sort((a, b) => st[b].P - st[a].P).slice(0, 20);
      const old = idxAll.filter(i => st[i].old).sort((a, b) => st[b].n - st[a].n).slice(0, 15);
      const hot = idxAll.filter(i => st[i].gi && st[i].gi[0] === 'h' && st[i].n > 0).sort((a, b) => st[b].z - st[a].z).slice(0, 15);
      const cls = {}; idxAll.forEach(i => { cls[st[i].cls] = (cls[st[i].cls] || 0) + 1; });
      c._multiReg = scope.type === 'nacional' && S.scope.regs.size > 1;
      H += `<h2>${nn}. Análisis por sectores</h2>
        <p>El territorio se dividió en ${fmt(idxAll.length)} sectores. ${fmt(withN)} registran al menos una fiscalización con infracción y ${fmt(idxAll.length - withN)} (${fmt(idxAll.length ? (1 - withN / idxAll.length) * 100 : 0)} %) no registran ninguna.</p>
        <table class="t"><thead><tr><th>Clase de prioridad</th><th>Sectores</th></tr></thead><tbody>${['Muy alta', 'Alta', 'Media', 'Baja', 'Sin registros'].map(k => `<tr><td><span class="sw" style="background:${k === 'Sin registros' ? '#c7ced6' : prioColor({ 'Muy alta': 80, 'Alta': 50, 'Media': 30, 'Baja': 10 }[k])}"></span>${k}</td><td>${cls[k] || 0}</td></tr>`).join('')}</tbody></table>
        <h3>${nn}.1 Sectores prioritarios</h3><table class="t">${SEC_HEAD()}<tbody>${sectorRows(top, c) || '<tr><td colspan="11">Sin sectores con registros.</td></tr>'}</tbody></table>
        <h3>${nn}.2 Puntos calientes (Getis-Ord Gi*)</h3>${hot.length ? `<table class="t">${SEC_HEAD('z')}<tbody>${sectorRows(hot, c, i => fmt(st[i].z, 2))}</tbody></table>` : '<p>No se detectan puntos calientes significativos.</p>'}
        <h3>${nn}.3 Brechas: sectores sin registros contiguos a focos</h3>${gaps.length ? `<table class="t">${SEC_HEAD('Vecinos con reg.')}<tbody>${sectorRows(gaps, c, i => st[i].nbHits)}</tbody></table>` : '<p>No se detectan brechas con los filtros actuales.</p>'}
        <h3>${nn}.4 Focos históricos sin registros recientes</h3>${old.length ? `<table class="t">${SEC_HEAD()}<tbody>${sectorRows(old, c)}</tbody></table>` : '<p>No se detectan (o el período es menor a 6 años).</p>'}`;
    }
    if (scope.type === 'sector') {
      const s = S.sectors[scope.i], x = st[scope.i];
      H += `<h2>4. Sector y entorno</h2><p>Índice de prioridad <strong>${fmt(x.score)}</strong> (${esc(x.cls)}). Gi* z = ${fmt(x.z || 0, 2)} (${c.GI[x.gi || 'ns'][1]}). Superficie del sector: ${fmt(s.area, 1)} km².${x.gap ? ' El sector no tiene registros pero está rodeado de focos (brecha).' : ''}${x.old ? ' Foco histórico sin registros en los últimos 3 años.' : ''}</p>
        <table class="t">${SEC_HEAD()}<tbody>${sectorRows(idxAll.filter(i => st[i].n > 0 || i === scope.i).sort((a, b) => st[b].score - st[a].score), c)}</tbody></table><p class="note">Incluye el sector y sus vecinos de primer y segundo orden.</p>`;
    }
    if (S.lossAgg && S.loss) {
      const LA = S.lossAgg, ly = []; for (let y = S.loss.y0; y <= S.loss.y1; y++) ly.push(y);
      let src = scope.type === 'nacional' ? LA.byYear : scope.type === 'comuna' ? (LA.byComYear[scope.com] || {}) : null;
      if (scope.type === 'region') { src = {}; Object.entries(LA.byComYear).forEach(([com, ys]) => { if (c.regOfCom(com) === scope.reg) Object.entries(ys).forEach(([y, v]) => { src[y] = (src[y] || 0) + v; }); }); }
      const tot = scope.type === 'sector' ? st[scope.i].loss : ly.reduce((a, y) => a + (src[y] || 0), 0);
      const lnr = idxAll.filter(i => st[i].lossNoRec).sort((a, b) => st[b].loss - st[a].loss).slice(0, 20);
      const noRecHa = idxAll.reduce((a, i) => a + (st[i].n === 0 ? st[i].loss : 0), 0);
      H += `<h2>Pérdida de cobertura arbórea detectada por satélite</h2>
        <p>Según Hansen/UMD Global Forest Change (Landsat 30 m, cobertura ≥ 30 %), entre ${S.loss.y0} y ${S.loss.y1} se perdieron <strong>${fmt(tot, 0)} ha</strong> de cobertura arbórea en este ámbito${scope.type !== 'sector' ? `, de las cuales <strong>${fmt(noRecHa, 0)} ha</strong> (${fmt(tot ? noRecHa / tot * 100 : 0)} %) están en sectores sin fiscalizaciones con infracción registradas` : ''}.</p>
        ${src ? svgStack(ly.map(y => String(y).slice(2)), [{ name: 'Pérdida (ha)', color: '#c2366f', values: ly.map(y => Math.round(src[y] || 0)) }], { h: 150 }) : ''}
        ${lnr.length ? `<h3>Sectores sin registros con pérdida de cobertura (candidatos a verificación)</h3><table class="t">${SEC_HEAD('Pérdida (ha)')}<tbody>${sectorRows(lnr, c, i => fmt(st[i].loss, 1))}</tbody></table>` : ''}
        <p class="note">La pérdida satelital incluye cosechas autorizadas, incendios y otras causas; no implica infracción.</p>`;
    }
    if (c.opts.detail || scope.type === 'sector') {
      const L = R.slice().sort((a, b) => (b.f || '').localeCompare(a.f || ''));
      H += `<h2>Anexo. Listado de fiscalizaciones (${L.length})</h2><table class="t left"><thead><tr><th>N° informe</th><th>Fecha</th><th>Comuna</th><th>Actividad</th><th>Infracción</th><th>Bosque</th><th>Ha infr.</th><th>Estado</th><th>UTM (E / N / huso)</th><th>Sector</th><th>ID H3</th></tr></thead><tbody>
        ${L.map(r => { const p = r.pts.find(p => p[0] != null); return `<tr><td>${esc(r.inf)}</td><td>${r.f ? r.f.split('-').reverse().join('-') : ''}</td><td>${dn(r.com)}</td><td>${esc(r.tf)}</td><td>${esc(r.ti)}</td><td>${esc(r.tb)}</td><td>${fmt(r.si, 2)}</td><td>${esc(r.est)}</td><td class="mono">${p ? `${fmt(p[3])} / ${fmt(p[4])} / ${p[5]}${p[6] === 'huso' ? '*' : p[6] === 'otra_comuna' ? '†' : ''}` : 'sin coord.'}</td><td>${r._sec >= 0 ? esc(S.sectors[r._sec].name) : ''}</td><td class="mono">${r._sec >= 0 ? S.sectors[r._sec].h3 || '' : ''}</td></tr>`; }).join('')}</tbody></table>
        <p class="note">* Huso registrado inconsistente con la comuna; se ubicó con el huso indicado. † Las coordenadas caen en otra comuna de Chile; se mantuvo la ubicación.</p>`;
    }
    H += `<h2>Notas metodológicas</h2><div class="note"><p><strong>Alcance de los datos.</strong> La fuente contiene sólo fiscalizaciones <em>con infracción</em>. Un sector «sin registros» puede no haber sido fiscalizado o haberlo sido sin hallazgos; para medir cobertura de control se requiere la base completa de fiscalizaciones (incluidas las sin infracción).</p>
      <p><strong>Ubicación.</strong> Se usa el primer punto UTM de mejor calidad de cada fiscalización (WGS 84). Cada punto se contrasta con la comuna declarada usando los polígonos completos de la BCN: si sólo cae en ella con otro huso (18, 19, 12 o 17) se corrige el huso; si cae en otra comuna de Chile se mantiene y se marca. Las fiscalizaciones sin ubicación válida se incluyen en los totales, pero no en el análisis por sector. Las coordenadas UTM de salida usan el huso que corresponde a la longitud.</p>
      <p><strong>Sectores.</strong> ${S.secMode === 'poly' ? 'Polígonos cargados por el usuario.' : 'Celdas hexagonales H3 de resolución ' + S.h3Res + ' (≈' + String(c.H3_INFO[S.h3Res].km2).replace('.', ',') + ' km²). Cada celda tiene un ID H3 global y estable, que permite cruzarla con otras fuentes. La resolución depende del alcance filtrado en el visor: 5 para todo el país, 6 o 7 para regiones, 7 u 8 para una comuna.'}</p>
      <p><strong>Índice de prioridad (0–100).</strong> Suma ponderada de: recurrencia (N° de registros), superficie infraccionada, presión vecina (registros en sectores contiguos + 0,5 × segundo anillo) y actividad reciente (últimos 3 años del período). Cada componente se transforma con log(1+x) y se normaliza al máximo de los sectores en alcance. Clases: muy alta ≥ 60, alta 40–60, media 20–40, baja &lt; 20.</p>
      <p><strong>Puntos calientes.</strong> Estadístico Getis-Ord Gi* sobre el N° de registros por sector con vecindad de primer orden (incluye el propio sector). Significancia 90/95/99 % para z ≥ 1,65 / 1,96 / 2,58.</p>
      <p><strong>Brecha.</strong> Sector sin registros, con al menos 3 sectores contiguos con registros y presión vecina ≥ 2.</p>
      <p><strong>Cartografía.</strong> ${S.comunas ? 'Límites comunales y regionales: ' + esc(S.comunas._src || 'Mapoteca BCN, capa «División comunal»') + '.' : 'Sin límites comunales cargados: los sectores se generaron alrededor de los registros.'} Mapa base y relieve según la configuración del visor.</p></div>
      </div></body></html>`;
    return H;
  }

  return { open };
})();
