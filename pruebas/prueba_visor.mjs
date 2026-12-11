// Prueba automática del visor (Playwright + Chromium headless, file://).
//
// Uso:   node pruebas/prueba_visor.mjs [--anchos] [--informes] [--csv] [--solo=nacional,region,comuna]
//
// - Abre index.html, espera la carga, mide el tiempo de carga y de __VISOR.refresh().
// - Recorre tres escalas: nacional, Región de Los Lagos y comuna de Puerto Montt; toma capturas en
//   pruebas/capturas/ y verifica que los registros con coordenadas válidas queden asignados a un sector.
// - --anchos   capturas del panel en 1280, 1366, 1440 y 1920 px de ancho, y avisa de textos desbordados.
// - --informes genera los informes nacional, regional, comunal y de sector.
// - --csv      guarda el CSV de sectores de cada escala (para comparar versiones).
// Errores de red de mapas base y teselas se ignoran; cualquier otro error de consola hace fallar la prueba.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CAPT = resolve(RAIZ, 'pruebas', 'capturas');
mkdirSync(CAPT, { recursive: true });
const URL_VISOR = pathToFileURL(resolve(RAIZ, 'index.html')).href;
const arg = new Set(process.argv.slice(2).filter(a => !a.includes('=')));
const solo = (process.argv.find(a => a.startsWith('--solo=')) || '').slice(7).split(',').filter(Boolean);

const ES_RED = /Failed to load resource|net::|ERR_|AJAXError|tile|arcgisonline|openstreetmap|opentopomap|cartocdn|basemaps|Could not load image/i;
const errores = [];
let falla = false;
const log = (...a) => console.log(...a);

async function abrir(browser, ancho = 1440, alto = 900) {
  const page = await browser.newPage({ viewport: { width: ancho, height: alto }, acceptDownloads: true });
  page.on('pageerror', e => errores.push(`[pageerror ${ancho}px] ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !ES_RED.test(m.text())) errores.push(`[consola ${ancho}px] ${m.text().slice(0, 300)}`); });
  const t0 = Date.now();
  await page.goto(URL_VISOR);
  await page.waitForFunction(() => window.__VISOR && document.querySelector('#loading') && document.querySelector('#loading').classList.contains('hide'), null, { timeout: 60000 });
  const carga = Date.now() - t0;
  return { page, carga };
}

/** Fija el alcance: null = nacional; { reg } = una región; { reg, com } = una comuna. */
async function alcance(page, a) {
  await page.evaluate(a => {
    const V = window.__VISOR;
    if (V.setAlcance) return V.setAlcance(a);
    const S = V.S;
    S.excl.reg.clear(); S.excl.prov.clear(); S.excl.com.clear();
    if (a && a.reg != null) V.REG_ORDER.forEach(r => { if (r !== a.reg) S.excl.reg.add(r); });
    if (a && a.com) V.COMUNAS.forEach(c => { if (c !== a.com) S.excl.com.add(c); });
    V.refresh();
  }, a);
  await page.waitForTimeout(2500);   // encuadre y teselas
}

async function medirRefresh(page) {
  return page.evaluate(() => {
    const V = window.__VISOR, t = [];
    for (let k = 0; k < 5; k++) { const a = performance.now(); V.refresh(true); t.push(performance.now() - a); }
    t.sort((x, y) => x - y);
    return `${Math.round(t[2])} ms (mín. ${Math.round(t[0])})`;   // mediana y mínimo de 5: el mínimo es menos sensible a la CPU compartida
  });
}

async function estado(page) {
  return page.evaluate(() => {
    const V = window.__VISOR, S = V.S;
    const valid = S.filtered.filter(r => r._has).length, asig = S.filtered.filter(r => r._has && r._sec >= 0).length;
    return { n: V.D.length, filtradas: S.filtered.length, validas: valid, asignadas: asig, sectores: S.sectors.length, res: S.h3Res, nivel: S.scope && S.scope.nivel };
  });
}

async function csvSectores(page, nombre) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.evaluate(() => document.querySelector('#expSectors').click())]);
  const ruta = resolve(CAPT, nombre);
  await dl.saveAs(ruta);
  return ruta;
}

async function informes(page) {
  await page.evaluate(() => {
    window.__R = [];
    window.open = () => ({ document: { open() { }, write(h) { window.__R.push(h); }, close() { }, body: {} }, focus() { } });
    const m = document.querySelector('#repMap'); if (m) m.checked = false;
  });
  const gen = async (fn, nombre) => {
    const n0 = await page.evaluate(() => window.__R.length);
    await page.evaluate(fn);
    await page.waitForFunction(n => window.__R.length >= n, n0 + 2, { timeout: 60000 });
    const h = await page.evaluate(() => window.__R[window.__R.length - 1]);
    writeFileSync(resolve(CAPT, `informe_${nombre}.html`), h);
    const txt = h.replace(/<style[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ');
    const malos = (txt.match(/undefined|NaN/g) || []).length;
    const h1 = (h.match(/<h1>([^<]*)/) || [])[1];
    log(`  informe ${nombre}: «${h1}», ${(h.length / 1024).toFixed(0)} KB${malos ? `, ${malos} undefined/NaN` : ''}`);
    if (malos) falla = true;
  };
  const rep = v => `(() => { const s = document.querySelector('#repScope'); s.value = ${JSON.stringify(v)}; document.querySelector('#btnReport').click(); })()`;
  await gen(rep('__nacional'), 'nacional');
  await gen(rep('__reg:10'), 'regional');
  await gen(rep('PUERTO MONTT'), 'comunal');
  await gen(`(() => { const V = window.__VISOR, i = V.S.stats.findIndex(x => x.n > 3); V.showPopup([-73, -41], '<button id="zzSec" data-act="secReport" data-v="' + i + '">x</button>'); document.querySelector('#zzSec').click(); })()`, 'sector');
}

/** Recorrido país › región › comuna con el mouse: tooltip regional, clic en una región y vuelta con la miga de pan. */
async function recorrido(page) {
  const px = await page.evaluate(() => {
    const V = window.__VISOR, p = V.map.project([-73.0, -41.4]), r = document.querySelector('#map').getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  });
  await page.mouse.move(px.x, px.y); await page.waitForTimeout(400);
  const tip = await page.evaluate(() => { const t = document.querySelector('.tip'); return t ? t.innerText.replace(/\s+/g, ' ') : null; });
  await page.screenshot({ path: resolve(CAPT, 'recorrido_tooltip.png') });
  log(`  tooltip: ${tip || '✕ no aparece'}`); if (!tip) falla = true;
  await page.mouse.click(px.x, px.y); await page.waitForTimeout(2500);
  let e = await estado(page);
  const migas = await page.evaluate(() => document.querySelector('#migas').innerText.replace(/\s+/g, ' '));
  log(`  clic en la región: nivel=${e.nivel} filtradas=${e.filtradas} · miga «${migas}»`); if (e.nivel !== 'region') falla = true;
  await page.screenshot({ path: resolve(CAPT, 'recorrido_region.png') });
  await page.evaluate(() => document.querySelector('#migas button').click()); await page.waitForTimeout(2500);
  e = await estado(page);
  log(`  miga «Chile»: nivel=${e.nivel} filtradas=${e.filtradas}`); if (e.nivel !== 'nacional') falla = true;
}

/** Filtros básicos/avanzados y etiquetas de filtros activos. */
async function filtrosUI(page) {
  const chips = () => page.evaluate(() => [...document.querySelectorAll('#activos .act-chip')].map(b => b.textContent.replace('×', '').trim()));
  const mas = () => page.evaluate(() => document.querySelector('#nMas').textContent);
  const basicos = await page.evaluate(() => [...document.querySelectorAll('#groups .fgroup')].map(s => s.dataset.g).join(','));
  const avanz = await page.evaluate(() => [...document.querySelectorAll('#groupsMas .fgroup')].map(s => s.dataset.g).join(','));
  log(`  básicos: ${basicos} · bajo «Más filtros»: ${avanz}`);
  await page.evaluate(() => { document.querySelector('.fgroup[data-g="reg"] button.only[data-only="10"]').click(); });
  await page.evaluate(() => { const i = document.querySelector('.fgroup[data-g="tb"] input[value="Plantación"]'); i.click(); });
  await page.evaluate(() => { document.querySelector('#masFiltros').open = true; document.querySelector('#months button[data-m="1"]').click(); });
  await page.evaluate(() => { const y = document.querySelector('#y0'); y.value = '2020'; y.dispatchEvent(new Event('change')); });
  await page.waitForTimeout(800);
  log(`  etiquetas: ${JSON.stringify(await chips())} · más filtros: «${await mas()}» · ${(await estado(page)).filtradas} registros`);
  await page.screenshot({ path: resolve(CAPT, 'filtros_activos.png') });
  await page.evaluate(() => [...document.querySelectorAll('#activos .act-chip')].find(b => /bosque/i.test(b.textContent)).click());
  await page.waitForTimeout(300);
  log(`  tras quitar «tipo de bosque»: ${JSON.stringify(await chips())} · casilla Plantación marcada: ${await page.evaluate(() => document.querySelector('.fgroup[data-g="tb"] input[value="Plantación"]').checked)}`);
  await page.evaluate(() => document.querySelector('#btnLimpiar').click()); await page.waitForTimeout(2000);
  const e = await estado(page);
  log(`  «Limpiar todo»: ${JSON.stringify(await chips())} · ${e.filtradas} registros · nivel ${e.nivel}`);
  if (e.filtradas !== e.n) falla = true;
}

/** Elementos de texto del panel/mapa cuyo contenido se corta o desborda horizontalmente. */
async function desbordes(page) {
  return page.evaluate(() => {
    const out = [];
    document.querySelectorAll('aside *, .layers *, #insets *, header *, .tabs *').forEach(el => {
      if (!el.offsetParent || el.children.length > 3) return;
      const cs = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 2 && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll' && el.tagName !== 'CANVAS' && el.clientWidth > 0) {
        out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''}: «${(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)}» ${el.scrollWidth}>${el.clientWidth}`);
      }
    });
    // Elementos que sobrepasan el borde de su panel lateral (p. ej. tablas anchas) sin contenedor desplazable
    document.querySelectorAll('aside').forEach(as => {
      const R = as.getBoundingClientRect();
      as.querySelectorAll('table, label, select, button, h3, p, dl').forEach(el => {
        if (!el.offsetParent) return;
        if (el.closest('.table-wrap')) return;   // desplazamiento horizontal intencional
        const r = el.getBoundingClientRect();
        if (r.right > R.right + 1) out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} sale del panel: «${(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)}» ${Math.round(r.right - R.right)} px`);
      });
    });
    return [...new Set(out)].slice(0, 25);
  });
}

const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
try {
  const { page, carga } = await abrir(browser);
  log(`Carga inicial: ${carga} ms`);
  const ESCALAS = [['nacional', null], ['region', { reg: 10 }], ['comuna', { reg: 10, com: 'PUERTO MONTT' }]];
  for (const [nombre, a] of ESCALAS) {
    if (solo.length && !solo.includes(nombre)) continue;
    await alcance(page, a);
    const e = await estado(page), r = await medirRefresh(page);
    log(`${nombre.padEnd(9)} nivel=${e.nivel} res=${e.res} sectores=${e.sectores} filtradas=${e.filtradas} válidas=${e.validas} asignadas=${e.asignadas} refresh=${r}`);
    if (e.validas !== e.asignadas) { log('  ✕ hay registros válidos sin sector'); falla = true; }
    await page.screenshot({ path: resolve(CAPT, `escala_${nombre}.png`) });
    if (arg.has('--csv')) log('  CSV:', await csvSectores(page, `sectores_${nombre}.csv`));
  }
  await alcance(page, null);
  if (arg.has('--recorrido')) await recorrido(page);
  if (arg.has('--filtros')) await filtrosUI(page);
  if (arg.has('--informes')) await informes(page);
  await page.close();

  if (arg.has('--anchos')) {
    for (const [w, h] of [[1280, 800], [1366, 768], [1440, 900], [1920, 1080]]) {
      const { page: p } = await abrir(browser, w, h);
      await p.waitForTimeout(1500);
      await p.screenshot({ path: resolve(CAPT, `ancho_${w}.png`) });
      const d = await desbordes(p);
      const tabs = await p.$$eval('.tab', ts => ts.map(t => t.dataset.tab));
      for (const t of tabs) {
        await p.evaluate(t => window.__VISOR.switchTab(t), t);
        await p.waitForTimeout(300);
        d.push(...(await desbordes(p)).map(x => `[${t}] ${x}`));
        await p.screenshot({ path: resolve(CAPT, `ancho_${w}_${t}.png`) });
        if (t === 'registros') {   // segunda sub-sección: calidad y fuentes
          await p.evaluate(() => document.querySelector('#regMode button[data-m="cal"]').click()); await p.waitForTimeout(200);
          d.push(...(await desbordes(p)).map(x => `[calidad] ${x}`));
          await p.screenshot({ path: resolve(CAPT, `ancho_${w}_calidad.png`) });
        }
      }
      const mapa = await p.evaluate(() => { const m = document.querySelector('#map'); return Math.round(m.getBoundingClientRect().width / window.innerWidth * 100); });
      log(`Ancho ${w}px: mapa ${mapa} % del ancho; desbordes: ${d.length ? '\n    ' + [...new Set(d)].join('\n    ') : 'ninguno'}`);
      await p.close();
    }
  }
} finally {
  await browser.close();
}
if (errores.length) { log('\nErrores de consola:\n  ' + errores.join('\n  ')); falla = true; } else log('\nSin errores de consola.');
process.exit(falla ? 1 : 0);
