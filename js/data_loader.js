/* Expande el formato columnar de js/data.js (window.FISC_COL) a un arreglo de objetos (window.FISC_DATA).
   Cada fiscalización queda con los campos que usa el visor:
     id, inf, f (AAAA-MM-DD), y, reg (código de región), prov, com (nombre normalizado BCN), ofi, est, tf, sub, ori, ti, tb,
     sp, sf, si (ha), lon, lat (punto representativo), q (ok | huso | otra_comuna | fuera | sin),
     cq (comuna según coordenadas, si es otra), hd / hu (huso declarado / usado) y
     pts: [[lon, lat, referencia, este, norte, huso usado, calidad, huso declarado, comuna según coord.], …] */
'use strict';
(function () {
  const X = window.FISC_COL, META = window.FISC_META || {};
  if (!X) { window.FISC_DATA = window.FISC_DATA || []; return; }
  const t0 = performance.now();
  const dic = X.dic, c = X.col, p = X.pts, Q = META.calidades || ['ok', 'huso', 'otra_comuna', 'fuera', 'sin'];
  const n = c.id.length, ep = Date.parse((META.epoca || '2010-01-01') + 'T00:00:00Z');
  const fecha = d => d == null ? null : new Date(ep + d * 864e5).toISOString().slice(0, 10);
  const pick = (k, i) => dic[k][c[k][i]];
  const out = new Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const np = c.np[i], pts = [];
    let e = null, no = null, lo = null, la = null;
    for (let j = 0; j < np; j++, k++) {
      // Coordenadas con codificación delta dentro de la fiscalización
      const de = p.e[k], dn = p.n[k], dlo = p.lon[k], dla = p.lat[k];
      e = de == null ? e : (j && e != null ? e + de : de);
      no = dn == null ? no : (j && no != null ? no + dn : dn);
      lo = dlo == null ? lo : (j && lo != null ? lo + dlo : dlo);
      la = dla == null ? la : (j && la != null ? la + dla : dla);
      const q = Q[p.q[k]], has = dlo != null && dla != null;
      pts.push([has ? lo / 1e5 : null, has ? la / 1e5 : null, 'Punto ' + (j + 1), de == null ? null : e, dn == null ? null : no,
        p.hu[k], q, p.hd[k], p.cq[k] >= 0 ? dic.com[p.cq[k]] : null]);
    }
    const pp = c.pp[i], rp = pp >= 0 ? pts[pp] : null;
    out[i] = {
      id: String(c.id[i]), inf: c.inf[i], f: fecha(c.f[i]), y: c.y[i],
      reg: c.reg[i], prov: pick('prov', i), com: dic.com[c.com[i]], ofi: pick('ofi', i), est: pick('est', i),
      tf: pick('tf', i), sub: pick('sub', i), ori: pick('ori', i), ti: pick('ti', i), tb: pick('tb', i),
      sp: c.sp[i] / 100, sf: c.sf[i] / 100, si: c.si[i] / 100,
      lon: rp ? rp[0] : null, lat: rp ? rp[1] : null,
      q: rp ? rp[6] : (np ? 'fuera' : 'sin'), cq: rp ? rp[8] : null, hd: rp ? rp[7] : (pts[0] ? pts[0][7] : null), hu: rp ? rp[5] : null,
      pts
    };
  }
  window.FISC_DATA = out;
  window.FISC_COL = null; // libera la memoria del formato columnar
  META.tCarga = Math.round(performance.now() - t0);
})();
