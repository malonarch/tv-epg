/* Genera epg.json con la grilla de programación de los canales.
 *
 * Uso:  node build_epg.js
 *
 * Fuente principal: open-epg.com (XMLTV por país). Si un canal no está ahí (o
 * no trae programas), se prueba EPGShare01 como respaldo (solo los mapeados en
 * MAPA_EXTRA). Se descargan solo los países/archivos necesarios, se filtran los
 * canales de la lista y se guarda una versión compacta:
 *
 *   {
 *     "actualizado": "2026-12-05T...",
 *     "canales": {
 *       "ESPN Premium": { "id": "EspnPremium.ar", "p": [[inicio, fin, "Título"], ...] }
 *     }
 *   }
 *
 * La lista de canales se toma de chuk.json (si está al lado del script) o del
 * paste publicado. Así, al agregar o quitar canales en el paste, la grilla se
 * adapta sola en la próxima ejecución.
 *
 * Los canales conocidos usan MAPA (id exacto). Los nuevos se buscan por nombre
 * con una coincidencia automática conservadora (nombre normalizado == id).
 *
 * Se usa de dos maneras:
 *   1) Local: actualizar_epg.bat lo genera al lado del HTML.
 *   2) Automático: GitHub Actions lo regenera cada 6 horas y el reproductor lo
 *      descarga desde https://raw.githubusercontent.com/usuario/repo/main/epg.json
 */

const fs = require('fs');
const zlib = require('zlib');

// De dónde se leen los nombres de canales cuando no hay chuk.json local.
const URL_CANALES = process.env.CANALES_URL || 'https://pastebin.com/raw/cgeQU586';

const SOURCES = {
  ar: 'https://www.open-epg.com/files/argentina.xml',
  uy: 'https://www.open-epg.com/files/uruguay.xml',
  py: 'https://www.open-epg.com/files/paraguay.xml',
  mx: 'https://www.open-epg.com/files/mexico.xml',
  es: 'https://www.open-epg.com/files/spain.xml',
  cl: 'https://www.open-epg.com/files/chile.xml',
  pe: 'https://www.open-epg.com/files/peru.xml',
  kr: 'https://www.open-epg.com/files/korea.xml'
};

// Prioridad cuando el mismo canal existe en varios países.
const ORDEN_PAIS = ['ar', 'uy', 'py', 'mx', 'es', 'cl', 'pe', 'kr'];

// canal de la app  ->  [archivo, id XMLTV]   (mapeos exactos conocidos)
const MAPA = {
  'ESPN Premium':      ['ar', 'EspnPremium.ar'],
  'TNT Sports HD':     ['ar', 'TNTSportsPremium.ar'],
  'TyC Sports':        ['ar', 'TyCSports.ar'],
  'TyC Sports Int.':   ['uy', 'TyCSportsInternacional.uy'],
  'DeporTV':           ['ar', 'DeporTv.ar'],
  'Fox Sports':        ['ar', 'FoxSports.ar'],
  'Fox Sports 2':      ['ar', 'FoxSports2.ar'],
  'Fox Sports 3':      ['ar', 'FoxSports3.ar'],
  'ESPN HD':           ['ar', 'Espn.ar'],
  'ESPN 2':            ['ar', 'Espn2.ar'],
  'ESPN 3':            ['ar', 'Espn3.ar'],
  'ESPN 4':            ['ar', 'Espn4.ar'],
  'ESPN 5':            ['uy', 'ESPN5.uy'],
  'ESPN 6':            ['ar', 'Espn6.ar'],
  'ESPN 7':            ['uy', 'ESPN7.uy'],
  'NBA TV':            ['ar', 'NBATV.ar'],
  'El Garage':         ['ar', 'ElGarage.ar'],
  'AMÉRICA SPORTS':    ['ar', 'AmericaSports.ar'],
  'DSports':           ['uy', 'DSports.uy'],
  'DSports +':         ['uy', 'DSportsPlus.uy'],
  'DSports 2':         ['uy', 'DSports2.uy'],
  'DSports 2 (Prime)': ['uy', 'DSports2.uy'],
  'Golf Channel':      ['ar', 'GolfChannel.ar'],
  'SNT':               ['py', 'CanalSNT.py'],
  'PX Sports':         ['ar', 'PXSports.ar'],

  // Lista nueva (215 canales): nombres que no coinciden exacto con el id XMLTV.
  'América TV':        ['ar', 'America.ar'],
  'LN+':               ['ar', 'LaNacion+.ar'],
  'Warner Channel':    ['ar', 'Warner.ar'],
  'Discovery Channel': ['ar', 'Discovery.ar'],
  'Home and Health':   ['ar', 'DiscoveryHomeAndHealth.ar'],
  'A&E':               ['ar', 'AandE.ar'],
  'Film & Arts':       ['ar', 'FilmAndArts.ar'],
  'TN (Todo Noticias)':['ar', 'TN.ar'],
  'Argentinisima':     ['ar', 'ArgentinisimaSatelital.ar'],
  'Azteca Corazón':    ['mx', 'AzCorazon.mx'],
  'NatGeo HD':         ['cl', 'NATGEO.cl'],
  'Latina TV Perú':    ['pe', 'Latina.pe'],
  'Arirang':           ['kr', 'ArirangWorld.kr'],
  'Sun':               ['ar', 'SunChannel.ar'],
  'France 24 Español': ['ar', 'France24enEspañol.ar'],
  '24h':               ['ar', 'Canal24horas.ar'],
  'TV5 Monde':         ['uy', 'TV5Monde.uy'],
  'Star TVE':          ['pe', 'StarTVE.pe'],
  'Antena 3':          ['es', 'Antena3.es'],
  'Canal 4 (Uruguay)': ['uy', 'Canal4.uy'],
  'Canal 10 (Uruguay)':['uy', 'Canal10.uy'],
  'Teledoce (Uruguay)':['uy', 'LaTele.uy'],
  'Monte Carlo':       ['ar', 'Canal4Montecarlo.ar'],
  'TV Ciudad':         ['uy', 'TVCiudad.uy'],
  'Venus':             ['uy', 'Venus.uy'],
  'Canal 9 N':         ['py', 'Canal9Noticias.py'],
  'La Tele':           ['py', 'CanalLaTele.py'],
  'El Trece Paraguay': ['py', 'ElTrece.py'],
  'Paravision':        ['py', 'Paravision.py']
};

// Fuente secundaria: EPGShare01. Se usa para canales que open-epg no tiene
// con buena cobertura (noticias de EE. UU. y señales del Caribe). Se descarga
// únicamente el archivo necesario y, si falla, se prueba open-epg igual.
const FUENTES_EXTRA = {
  us2: 'https://epgshare01.online/epgshare01/epg_ripper_US2.xml.gz',
  jm1: 'https://epgshare01.online/epgshare01/epg_ripper_JM1.xml.gz',
  plex1: 'https://epgshare01.online/epgshare01/epg_ripper_PLEX1.xml.gz',
  es1: 'https://epgshare01.online/epgshare01/epg_ripper_ES1.xml.gz'
};

// canal de la app -> [fuente extra, id XMLTV].
// Estos ids son largos y propios de EPGShare01; por eso van mapeados a mano.
const MAPA_EXTRA = {
  'BEIN Ñ Sport':    ['us2', 'beIN.Sports.En.Español.HD.us2'],
  'BBC':             ['us2', 'BBC.News.(North.America).HD.us2'],
  'CNN':             ['us2', 'CNN.En.Español.us2'],
  'CNN Internacional': ['us2', 'CNN.International.us2'],
  'Fox News':        ['us2', 'Fox.News.Channel.HD.us2'],
  'Estrella TV':     ['us2', 'Estrella.TV.us2'],
  'TyC Sports Int.': ['us2', 'TyC.Sports.Internacional.USA.us2'],
  'Flow Sports':     ['jm1', 'Flow.Sports.jm'],

  // PLEX1: canales FAST de Plex (Telemundo, Canela, RCN).
  'Telemundo Noticias':        ['plex1', 'plex.tv.Noticias.Telemundo.AHORA.plex'],
  'CanelaTV Novelas & Dramas': ['plex1', 'plex.tv.Canela.TV.Novelas.y.Dramas.plex'],
  'RCN MÁS':                   ['plex1', 'plex.tv.RCN.Más.plex'],

  // ES1: Distrito TV (Madrid).
  'Distrito TV':     ['es1', 'Distrito.TV.es']
};

function decodificar(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

function limpiar(s) {
  return decodificar(s).replace(/\s+/g, ' ').trim();
}

function fechaXmltv(valor) {
  const m = String(valor || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\s*([+-])(\d{2})(\d{2})?/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, signo, oh, om] = m;
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  const off = (signo === '-' ? -1 : 1) * ((+oh) * 60 + +(om || 0)) * 60000;
  return Math.floor((utc - off) / 1000);
}

function programas(texto) {
  const mapa = new Map();
  const re = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/gi;
  for (const m of texto.matchAll(re)) {
    const attrs = m[0];
    const channel = (attrs.match(/channel="([^"]+)"/) || [])[1];
    if (!channel) continue;
    const start = fechaXmltv((attrs.match(/start="([^"]+)"/) || [])[1]);
    const stop = fechaXmltv((attrs.match(/stop="([^"]+)"/) || [])[1]);
    const title = limpiar((m[2].match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    if (!start || !stop || !title) continue;
    if (!mapa.has(channel)) mapa.set(channel, []);
    mapa.get(channel).push([start, stop, title]);
  }
  for (const lista of mapa.values()) {
    lista.sort((a, b) => a[0] - b[0]);
    // Une programas idénticos consecutivos (algunas fuentes parten el mismo bloque).
    for (let i = lista.length - 1; i > 0; i--) {
      if (lista[i][2] === lista[i - 1][2] && lista[i][0] <= lista[i - 1][1] + 60) {
        lista[i - 1][1] = Math.max(lista[i - 1][1], lista[i][1]);
        lista.splice(i, 1);
      }
    }
  }
  return mapa;
}

// "ESPN Premium" / "EspnPremium.ar" / "ESPN Premium HD"  ->  "espnpremium"
function clave(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fhd|uhd|hd|sd)\b/g, ' ')
    .replace(/\+/g, ' plus ')
    .replace(/&/g, ' y ')
    .replace(/[^a-z0-9]+/g, '');
}

async function descargar(url, intentos = 3) {
  for (let intento = 1; intento <= intentos; intento++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(120000), headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (r.ok) {
      const buf = Buffer.from(await r.arrayBuffer());
      // EPGShare01 sirve .xml.gz; open-epg sirve XML plano.
      if (buf[0] === 0x1f && buf[1] === 0x8b) return zlib.gunzipSync(buf).toString('utf8');
      return buf.toString('utf8');
    }
    // open-epg limita pedidos seguidos (429). Se reintenta antes de rendirse.
    const reintentable = r.status === 429 || r.status >= 500;
    if (!reintentable || intento === intentos) throw new Error(`${url} -> HTTP ${r.status}`);
    await new Promise((listo) => setTimeout(listo, intento * 5000));
  }
}

// Descarga y parsea una fuente extra una sola vez, solo si hace falta.
const extraCache = new Map();
async function programasExtra(fuente) {
  if (extraCache.has(fuente)) return extraCache.get(fuente);
  let mapa = null;
  try {
    process.stdout.write(`Descargando respaldo ${fuente}... `);
    mapa = programas(await descargar(FUENTES_EXTRA[fuente]));
    console.log(`${mapa.size} canales con grilla`);
  } catch (e) {
    console.log('ERROR ' + e.message);
  }
  extraCache.set(fuente, mapa);
  return mapa;
}

// Lee los nombres de canales de un archivo tipo chuk.json (window.__TV_DATA__).
function nombresDe(txt) {
  const vm = require('vm');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(txt, sandbox, { filename: 'canales.js', timeout: 3000 });
  const canales = sandbox.window.__TV_DATA__ && sandbox.window.__TV_DATA__.canales;
  if (!Array.isArray(canales)) throw new Error('no contiene window.__TV_DATA__.canales');
  return canales.map(c => c && c.n).filter(Boolean);
}

async function nombresActuales() {
  try {
    return nombresDe(fs.readFileSync('chuk.json', 'utf8'));
  } catch (e) { /* en el repo de GitHub no está chuk.json */ }

  try {
    const r = await fetch(URL_CANALES, {
      signal: AbortSignal.timeout(30000),
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return nombresDe(await r.text());
  } catch (e) {
    console.log('Aviso: no se pudo leer la lista de canales (' + e.message + ').');
    return null;
  }
}

// índice: clave del id  ->  [{ pais, id, progs }, ...]
// `alias` repite los ids que empiezan con "canal" sin esa palabra, porque
// open-epg a veces usa CanalHBO.mx para el canal que la app llama "HBO HD".
function indiceCanales(mapas) {
  const exacto = new Map();
  const alias = new Map();
  const sufijo = new RegExp('\\.(' + Object.keys(SOURCES).join('|') + ')$', 'i');
  const agregar = (mapa, k, item) => {
    if (!k) return;
    if (!mapa.has(k)) mapa.set(k, []);
    mapa.get(k).push(item);
  };
  for (const [pais, programas] of Object.entries(mapas)) {
    for (const [id, lista] of programas) {
      const k = clave(id.replace(sufijo, ''));
      if (!k) continue;
      const item = { pais, id, progs: lista.length };
      agregar(exacto, k, item);
      if (k.startsWith('canal') && k.length > 5) agregar(alias, k.slice(5), item);
    }
  }
  return { exacto, alias };
}

function elegir(candidatos) {
  return candidatos.slice().sort((a, b) => {
    // Primero los que traen programas; después el país de prioridad y la cantidad.
    if ((a.progs > 0) !== (b.progs > 0)) return a.progs > 0 ? -1 : 1;
    const pa = ORDEN_PAIS.indexOf(a.pais), pb = ORDEN_PAIS.indexOf(b.pais);
    if (pa !== pb) return pa - pb;
    return b.progs - a.progs;
  })[0];
}

function resolverCanal(nombre, indice) {
  if (MAPA[nombre]) return MAPA[nombre].slice();
  const k = clave(nombre);
  const candidatos = indice.exacto.get(k) || indice.alias.get(k);
  if (!candidatos || !candidatos.length) return null;
  const mejor = elegir(candidatos);
  return [mejor.pais, mejor.id];
}

(async () => {
  const ahora = Math.floor(Date.now() / 1000);
  const desde = ahora - 2 * 3600;
  const hasta = ahora + 4 * 24 * 3600;

  const mapas = {};
  for (const [pais, url] of Object.entries(SOURCES)) {
    process.stdout.write(`Descargando ${pais}... `);
    try {
      const texto = await descargar(url);
      mapas[pais] = programas(texto);
      console.log(`${mapas[pais].size} canales con grilla`);
    } catch (e) {
      mapas[pais] = new Map();
      console.log('ERROR ' + e.message);
    }
  }

  const idx = indiceCanales(mapas);

  // Si no se pudo leer la lista real, se usan los canales del MAPA como respaldo.
  const nombres = await nombresActuales();
  const objetivo = nombres || Object.keys(MAPA);
  console.log('Canales en la lista:', objetivo.length, nombres ? '(leída)' : '(respaldo: MAPA)');

  const canales = {};
  const sinFuente = [];
  const sinProgramas = [];
  const automaticos = [];
  const respaldos = [];

  for (const nombre of objetivo) {
    let res = null;
    let origen = null;
    let filtrada = [];

    // Para noticias de EE. UU. y señales del Caribe, EPGShare01 tiene una
    // grilla más completa. Si falla, se sigue con open-epg.
    if (MAPA_EXTRA[nombre]) {
      const [fuente, idExtra] = MAPA_EXTRA[nombre];
      const extra = await programasExtra(fuente);
      const listaExtra = (extra && extra.get(idExtra)) || [];
      const filtradaExtra = listaExtra.filter(p => p[1] > desde && p[0] < hasta);
      if (filtradaExtra.length) {
        res = [fuente, idExtra];
        origen = 'EPGShare01';
        filtrada = filtradaExtra;
      }
    }

    if (!res) {
      res = resolverCanal(nombre, idx);
      origen = res ? 'open-epg' : null;
      const lista = res ? ((mapas[res[0]] && mapas[res[0]].get(res[1])) || []) : [];
      filtrada = lista.filter(p => p[1] > desde && p[0] < hasta);
    }

    if (!res) { sinFuente.push(nombre); continue; }
    if (!filtrada.length) { sinProgramas.push(`${nombre} (${res[0]}:${res[1]})`); continue; }
    canales[nombre] = { id: res[1], p: filtrada };
    if (origen === 'EPGShare01') respaldos.push(`${nombre} -> ${res[0]}:${res[1]}`);
    else if (!MAPA[nombre]) automaticos.push(`${nombre} -> ${res[0]}:${res[1]}`);
  }

  const salida = { actualizado: new Date().toISOString(), canales };
  const total = Object.keys(canales).length;

  console.log('\n=== RESULTADO ===');
  console.log('Canales con EPG:', total, 'de', objetivo.length);

  // Si la fuente falla o viene incompleta, no se toca el epg.json anterior.
  // Así una caída momentánea de open-epg no rompe la grilla publicada.
  // Con la lista de 215 canales se exige al menos el 70% para publicar.
  // Si open-epg limita pedidos (429) o falla un país, se conserva la grilla anterior.
  const minimo = Math.max(20, Math.floor(objetivo.length * 0.70));
  if (total < minimo) {
    console.error('ERROR: se obtuvieron muy pocos canales (' + total + ' de ' + objetivo.length + ', mínimo ' + minimo + '). No se modificó epg.json.');
    process.exit(1);
  }

  const json = JSON.stringify(salida) + '\n';
  fs.writeFileSync('epg.json', json, 'utf8');
  console.log('Tamaño epg.json:', (Buffer.byteLength(json) / 1024).toFixed(1), 'KB');
  if (sinFuente.length) console.log('Sin grilla en la fuente:', sinFuente.join(', '));
  if (sinProgramas.length) console.log('Con id pero sin programas:', sinProgramas.join(', '));
  if (automaticos.length) console.log('Mapeados automáticamente:', automaticos.join(', '));
  if (respaldos.length) console.log('Desde EPGShare01:', respaldos.join(', '));

  console.log('\n=== AHORA ===');
  for (const [nombre, cfg] of Object.entries(canales)) {
    const actual = cfg.p.find(p => p[0] <= ahora && p[1] > ahora);
    if (!actual) { console.log(nombre.padEnd(20), '(sin programa en curso)'); continue; }
    const hhmm = (t) => new Date(t * 1000).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    console.log(nombre.padEnd(20), `${hhmm(actual[0])}-${hhmm(actual[1])}  ${actual[2]}`);
  }
})();
