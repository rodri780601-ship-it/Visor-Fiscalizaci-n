/* js/filtros.js · Filtros: reglas de paso de cada registro, panel de filtros (básicos y «Más filtros»), etiquetas de filtros activos,
   cascada Región → Provincia → Comuna, «sólo», cambio de alcance y resumen de filtros para los informes. */
'use strict';
(function () {
  const V = window.VISOR;
  const {
    $, $$, BASICOS, CASCADE, CHIP_LAB, COM_PROV, D, debounce, esc, fmt, GROUPS, groupValues, labelOf, MESES,
    MESES_L, OFI_REG, PROV_REG, regOfCom, S, Y_MAX, Y_MIN, YEARS
  } = V;

  // =====================================================================
  //  FILTROS
  // =====================================================================
  /** Filtros que no son de grupo (período, meses, superficie, búsqueda). */
  function passesBase(r) {
    if (r.y < S.y0 || r.y > S.y1) return false;
    if (S.months.size && r.m && S.months.has(r.m)) return false;
    if (S.siMin != null && r.si < S.siMin) return false;
    if (S.siMax != null && r.si > S.siMax) return false;
    if (S.q) {
      const q = S.q.toLowerCase();
      if (!(String(r.inf).toLowerCase().includes(q) || String(r.id).includes(q))) return false;
    }
    return true;
  }
  function passes(r) {
    if (!passesBase(r)) return false;
    for (const [k] of GROUPS) if (S.excl[k].size && S.excl[k].has(r[k])) return false;
    return true;
  }

  /** Deja en el filtro sólo el valor v del grupo k (región, provincia o comuna) y limpia los niveles inferiores. */
  function selectOnly(k, v) {
    S.excl[k] = new Set(groupValues[k].filter(x => String(x) !== String(v)));
    if (k === 'reg') { S.excl.prov.clear(); S.excl.com.clear(); }
    if (k === 'prov') { S.excl.com.clear(); S.excl.reg.clear(); }
    if (k === 'com') { S.excl.prov.clear(); S.excl.reg.clear(); }
    V.refresh();
  }

  // =====================================================================
  //  UI: FILTROS
  // =====================================================================
  function initFilters() {
    const yOpts = YEARS.map(y => `<option value="${y}">${y}</option>`).join('');
    $('#y0').innerHTML = yOpts; $('#y1').innerHTML = yOpts;
    $('#y0').value = S.y0; $('#y1').value = S.y1;
    $('#y0').onchange = () => { S.y0 = +$('#y0').value; if (S.y0 > S.y1) { S.y1 = S.y0; $('#y1').value = S.y1; } V.refresh(); };
    $('#y1').onchange = () => { S.y1 = +$('#y1').value; if (S.y1 < S.y0) { S.y0 = S.y1; $('#y0').value = S.y0; } V.refresh(); };
    $$('#yearQuick button').forEach(b => b.onclick = () => { const q = b.dataset.q; S.y1 = Y_MAX; S.y0 = q === 'all' ? Y_MIN : Math.max(Y_MIN, Y_MAX - (+q) + 1); $('#y0').value = S.y0; $('#y1').value = S.y1; V.refresh(); });
    $('#months').innerHTML = MESES.map((m, i) => `<button data-m="${i + 1}" title="Excluir/incluir ${MESES_L[i]}">${m}</button>`).join('');
    $$('#months button').forEach(b => b.onclick = () => { const m = +b.dataset.m; S.months.has(m) ? S.months.delete(m) : S.months.add(m); b.classList.toggle('off', S.months.has(m)); V.refresh(); });
    $('#siMin').oninput = debounce(() => { S.siMin = $('#siMin').value === '' ? null : +$('#siMin').value; V.refresh(); }, 300);
    $('#siMax').oninput = debounce(() => { S.siMax = $('#siMax').value === '' ? null : +$('#siMax').value; V.refresh(); }, 300);
    $('#q').oninput = debounce(() => { S.q = $('#q').value.trim(); V.refresh(); }, 300);
    $('#btnReset').onclick = () => {
      S.y0 = Y_MIN; S.y1 = Y_MAX; S.months.clear(); S.siMin = S.siMax = null; S.q = ''; S.regSector = null;
      GROUPS.forEach(([k]) => S.excl[k].clear());
      syncFilterUI();
      V.refresh();
    };
    renderGroups();
  }
  /** Lleva los controles de filtro al estado S (tras quitar una etiqueta o restablecer). */
  function syncFilterUI() {
    $('#y0').value = S.y0; $('#y1').value = S.y1;
    $('#siMin').value = S.siMin ?? ''; $('#siMax').value = S.siMax ?? ''; $('#q').value = S.q;
    $$('#months button').forEach(b => b.classList.toggle('off', S.months.has(+b.dataset.m)));
    renderGroups();
  }
  /** Filtros activos, cada uno con su texto corto y la acción que lo quita. «mas» = está bajo «Más filtros». */
  function filtrosActivos() {
    const out = [];
    if (S.y0 !== Y_MIN || S.y1 !== Y_MAX) out.push({ txt: S.y0 === S.y1 ? String(S.y0) : `${S.y0}–${S.y1}`, quitar: () => { S.y0 = Y_MIN; S.y1 = Y_MAX; } });
    GROUPS.forEach(([k]) => {
      if (!S.excl[k].size) return;
      const vals = visibleValues(k), inc = vals.filter(v => !S.excl[k].has(v));
      if (inc.length === vals.length) return;
      const txt = !inc.length ? `${CHIP_LAB[k]}: ninguno` : inc.length <= 2 ? inc.map(v => labelOf(k, v)).join(', ') : `${CHIP_LAB[k]}: ${inc.length} de ${vals.length}`;
      out.push({ mas: !BASICOS.has(k), txt, quitar: () => { S.excl[k].clear(); if (k === 'reg') { S.excl.prov.clear(); S.excl.com.clear(); } if (k === 'prov') S.excl.com.clear(); } });
    });
    if (S.months.size) out.push({ mas: true, txt: 'Sin ' + [...S.months].sort((a, b) => a - b).map(m => MESES[m - 1].toLowerCase()).join(', '), quitar: () => S.months.clear() });
    if (S.siMin != null) out.push({ mas: true, txt: `≥ ${fmt(S.siMin, 1)} ha`, quitar: () => { S.siMin = null; } });
    if (S.siMax != null) out.push({ mas: true, txt: `≤ ${fmt(S.siMax, 1)} ha`, quitar: () => { S.siMax = null; } });
    if (S.q) out.push({ mas: true, txt: `Búsqueda «${S.q}»`, quitar: () => { S.q = ''; } });
    return out;
  }
  /** Etiquetas removibles con los filtros activos, «Limpiar todo» y el contador de «Más filtros». */
  function renderActivos() {
    const act = filtrosActivos(), el = $('#activos');
    el.hidden = !act.length;
    el.innerHTML = act.map((a, i) => `<button class="act-chip" data-i="${i}" title="Quitar este filtro">${esc(a.txt)}<span class="x" aria-hidden="true">×</span></button>`).join('') +
      (act.length ? '<button class="link limpiar" id="btnLimpiar">Limpiar todo</button>' : '');
    el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { act[+b.dataset.i].quitar(); syncFilterUI(); V.refresh(); });
    if (act.length) $('#btnLimpiar').onclick = () => $('#btnReset').click();
    const nm = act.filter(a => a.mas).length;
    $('#nMas').textContent = nm ? `(${nm} activo${nm > 1 ? 's' : ''})` : '';
  }
  const collapsed = new Set(['prov', 'com', 'sub', 'ori', 'est', 'ofi']);
  /** Valores visibles de un grupo según la cascada Región → Provincia → Comuna (y oficina por región). */
  function visibleValues(k) {
    const R = S.excl.reg, P = S.excl.prov;
    if (k === 'prov') return groupValues.prov.filter(p => !R.has(PROV_REG[p]));
    if (k === 'com') return groupValues.com.filter(c => !R.has(regOfCom(c)) && !P.has(COM_PROV[c]));
    if (k === 'ofi') return groupValues.ofi.filter(o => !R.size || [...(OFI_REG[o] || [])].some(g => !R.has(g)));
    return groupValues[k];
  }
  function renderGroups() {
    const html = ([k, label]) => {
      const vals = visibleValues(k), hid = groupValues[k].length - vals.length;
      return `
      <section class="fgroup" data-g="${k}">
        <h3><span>${label}${hid ? ` <small class="muted">(${vals.length} de ${groupValues[k].length})</small>` : ''}</span><span class="tog">${collapsed.has(k) ? 'mostrar' : 'todos · ninguno'}</span></h3>
        <div class="opts" ${collapsed.has(k) ? 'hidden' : ''}>${vals.map(v => `
          <label class="opt"><input type="checkbox" value="${esc(v)}" ${S.excl[k].has(v) ? '' : 'checked'}><span>${esc(labelOf(k, v))}</span>${CASCADE.has(k) ? `<button class="only" data-only="${esc(v)}" title="Dejar sólo este valor">sólo</button>` : ''}<span class="c" data-c="${esc(v)}"></span></label>`).join('')}
        </div>
      </section>`;
    };
    $('#groups').innerHTML = GROUPS.filter(([k]) => BASICOS.has(k)).map(html).join('');
    $('#groupsMas').innerHTML = GROUPS.filter(([k]) => !BASICOS.has(k)).map(html).join('');
    $$('#filters .fgroup[data-g]').forEach(sec => {
      const k = sec.dataset.g;
      sec.querySelector('h3').onclick = e => {
        const opts = sec.querySelector('.opts');
        if (opts.hidden) { opts.hidden = false; collapsed.delete(k); e.currentTarget.querySelector('.tog').textContent = 'todos · ninguno'; return; }
        const vals = visibleValues(k), all = vals.some(v => S.excl[k].has(v));
        vals.forEach(v => all ? S.excl[k].delete(v) : S.excl[k].add(v));
        sec.querySelectorAll('input').forEach(i => { i.checked = all; });
        V.refresh();
      };
      sec.querySelectorAll('input').forEach(inp => inp.onchange = () => {
        const v = groupValues[k].find(x => String(x) === inp.value);
        inp.checked ? S.excl[k].delete(v) : S.excl[k].add(v);
        V.refresh();
      });
      sec.querySelectorAll('[data-only]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); selectOnly(k, groupValues[k].find(x => String(x) === b.dataset.only)); });
    });
  }
  /** Conteos por valor de cada grupo, en una sola pasada (cada grupo ignora su propio filtro). */
  function updateGroupCounts() {
    const cnt = {}; GROUPS.forEach(([k]) => { cnt[k] = new Map(); });
    const inc = (k, v) => cnt[k].set(v, (cnt[k].get(v) || 0) + 1);
    for (const r of D) {
      if (!passesBase(r)) continue;
      let fail = null, nf = 0;
      for (const [k] of GROUPS) if (S.excl[k].size && S.excl[k].has(r[k])) { nf++; fail = k; if (nf > 1) break; }
      if (nf === 0) { for (const [k] of GROUPS) inc(k, r[k]); }
      else if (nf === 1) inc(fail, r[fail]);
    }
    GROUPS.forEach(([k]) => {
      const byStr = new Map(); cnt[k].forEach((c, v) => byStr.set(String(v), c));   // búsqueda por texto, sin find() por opción
      $$(`#filters .fgroup[data-g="${k}"] .opt`).forEach(o => {
        const c = byStr.get(o.querySelector('input').value) || 0;
        o.querySelector('.c').textContent = fmt(c); o.classList.toggle('zero', c === 0);
      });
    });
  }

  /** Fija el alcance: null = todo Chile; { reg } = una región; { com } = una comuna. */
  function setAlcance(a) {
    if (a && a.com) return selectOnly('com', a.com);
    if (a && a.reg != null) return selectOnly('reg', +a.reg);
    S.excl.reg.clear(); S.excl.prov.clear(); S.excl.com.clear();
    V.refresh();
  }

  // ---------- Informes ----------
  function filterSummary() {
    const parts = [`Período ${S.y0}–${S.y1}`];
    GROUPS.forEach(([k, l]) => {
      if (!S.excl[k].size) return;
      const keep = visibleValues(k).filter(v => !S.excl[k].has(v));
      parts.push(`${l}: ${keep.length > 12 ? keep.length + ' seleccionadas' : keep.map(v => labelOf(k, v)).join(', ') || 'ninguno'}`);
    });
    if (S.months.size) parts.push('Meses excluidos: ' + [...S.months].sort((a, b) => a - b).map(m => MESES_L[m - 1]).join(', '));
    if (S.siMin != null) parts.push(`Sup. infraccionada ≥ ${S.siMin} ha`); if (S.siMax != null) parts.push(`Sup. infraccionada ≤ ${S.siMax} ha`);
    if (S.q) parts.push(`Búsqueda: «${S.q}»`);
    return parts;
  }

  Object.assign(V, {
    passesBase, passes, selectOnly, initFilters, syncFilterUI, filtrosActivos, renderActivos, visibleValues,
    renderGroups, updateGroupCounts, setAlcance, filterSummary
  });
})();
