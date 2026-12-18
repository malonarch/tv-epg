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

  // Canales de deporya.json (nombres exactos usados por la app).
  'TNT Sports Premium':  ['ar', 'TNTSportsPremium.ar'],
  'DSports 🇦🇷':        ['uy', 'DSportsArgentina.uy'],
  'DSPORTS URUGUAY':     ['uy', 'DSports.uy'],
  'DSPORTS +':           ['uy', 'DSportsPlus.uy'],
  'DSPORTS + URUGUAY':   ['uy', 'DSportsPlus.uy'],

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
  es1: 'https://epgshare01.online/epgshare01/epg_ripper_ES1.xml.gz',
  uy1: 'https://epgshare01.online/epgshare01/epg_ripper_UY1.xml.gz',
  rakuten1: 'https://epgshare01.online/epgshare01/epg_ripper_RAKUTEN1.xml.gz',
  ca2: 'https://epgshare01.online/epgshare01/epg_ripper_CA2.xml.gz',
  rally_tv1: 'https://epgshare01.online/epgshare01/epg_ripper_RALLY_TV1.xml.gz',
  roku: 'https://i.mjh.nz/Roku/all.xml',
  free_ca: 'https://free-epg.de/api/epg/ca.xml.gz',
  vinny_lite: 'https://vinnyoliveira.github.io/epg-br/epg-lite.xml'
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
  'Distrito TV':     ['es1', 'Distrito.TV.es'],

  // Canales de deporya.json: fuentes verificadas con grilla en ventana.
  'TyC Sports Internacional': ['us2', 'TyC.Sports.Internacional.USA.us2'],
  'DSports 🇦🇷':             ['uy1', '[SPOARHD].DSports.Argentina.HD.uy'],
  'DSPORTS +':                ['uy1', '[SPOPLH].DSports.+.HD.uy'],
  'Red Bull TV':              ['roku', 'c5e8a74546771de365652cd053f73351'],
  'Tenis':                    ['rakuten1', 'DE:.Tennis.Channel.be'],
  'BeIN Sports Xtra Ñ':       ['plex1', 'plex.tv.beIN.Sports.Xtra.en.Español.plex'],
  'BeIN Sports Español':      ['us2', 'beIN.Sports.En.Español.HD.us2'],
  'BeIN Sports Canada':       ['ca2', 'beIN.Sports.HD.(Canada).ca2'],
  'FIFA+ ES':                 ['rakuten1', 'ES:.FIFA+.be'],
  'Telemundo Deportes':       ['roku', '15dfb8d87e3ee7ebe4d4476d1d19eaae'],
  'Golf Channel US':          ['us2', 'Golf.Channel.HD.us2'],
  'NBA ':                     ['ca2', 'NBA.TV.Canada.HD.ca2'],
  'ESPN 8 THE OCHO':          ['roku', 'aad0f36f2f811fc2f0491d3a7b51285e'],
  'RUGBY ':                   ['rakuten1', 'FI:.RugbyPass.TV.be'],
  'Fuel TV':                  ['plex1', 'plex.tv.FUEL.TV.plex'],
  'World Billiards TV':       ['plex1', 'plex.tv.World.Billiards.TV.plex'],
  'GPTV':                     ['vinny_lite', 'Gptv.br'],
  'NASCAR':                   ['us2', 'NASCAR.Channel.us2'],
  'Racer International':      ['rakuten1', 'UK:.RACER.International.be'],
  'Rally.TV':                 ['rally_tv1', 'Rally.TV.de'],
  'Rally.TV FAST+':           ['rakuten1', 'ES:.Rally.TV.FAST+.be'],
  'SPEED SPORTS':             ['plex1', 'plex.tv.Speed.Sport.1.plex'],
  'HBO BOXEO':                ['plex1', 'plex.tv.HBO.Boxing.plex'],
  'ONE CHAMPIONS':            ['plex1', 'plex.tv.ONE.Championship.TV.plex'],
  'Glory Kickboxing':         ['plex1', 'plex.tv.GLORY.Kickboxing.plex'],
  'P.F.L. MMA':               ['plex1', 'plex.tv.PFL.MMA.plex'],
  'Swerve Combat':            ['plex1', 'plex.tv.Swerve.Combat.plex'],
  'TSN THE OCHO':             ['free_ca', 'TSNTheOcho.ca'],
  'Unbeaten':                 ['plex1', 'plex.tv.Unbeaten.plex']
};

// Solo se guardan en memoria los ids que realmente usa MAPA_EXTRA.
const IDS_POR_FUENTE = {};
for (const [fuente, id] of Object.values(MAPA_EXTRA)) {
  if (!IDS_POR_FUENTE[fuente]) IDS_POR_FUENTE[fuente] = new Set();
  IDS_POR_FUENTE[fuente].add(id);
}

// Canales de deporya.json que deben estar en el objetivo aunque no figuren en
// la lista de Pastebin. Se usan los nombres exactos (incluidos espacios finales,
// emoji y ñ) porque patito.html busca primero la clave exacta de epg.json.
const CANALES_DEPORYA = [
  'TNT Sports Premium',
  'TyC Sports Internacional',
  'DSports 🇦🇷',
  'DSPORTS +',
  'DSPORTS URUGUAY',
  'DSPORTS + URUGUAY',
  'DSPORTS PREMIUM',
  'Showsport (Córdoba)',
  'Red Bull TV',
  'Tenis',
  'BeIN Sports Xtra Ñ',
  'BeIN Sports Español',
  'BeIN Sports Canada',
  'FIFA+ ES',
  'Telemundo Deportes',
  'Golf Channel US',
  'NBA ',
  'ESPN 8 THE OCHO',
  'RUGBY ',
  'Fuel TV',
  'World Billiards TV',
  'GPTV',
  'MOTOR SUR',
  'MTRSPT1',
  'NASCAR',
  'Racer International',
  'Rally.TV',
  'Rally.TV FAST+',
  'SPEED SPORTS',
  'HBO BOXEO',
  'ONE CHAMPIONS',
  'Glory Kickboxing',
  'P.F.L. MMA',
  'Swerve Combat',
  'TSN THE OCHO',
  'Unbeaten'
];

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

function programas(texto, filtro) {
  const mapa = new Map();
  const re = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/gi;
  for (const m of texto.matchAll(re)) {
    const attrs = m[1];
    const channel = (attrs.match(/channel="([^"]+)"/) || [])[1];
    if (!channel) continue;
    if (filtro && !filtro.has(channel)) continue;
    const start = fechaXmltv((attrs.match(/start="([^"]+)"/) || [])[1]);
    const stop = fechaXmltv((attrs.match(/stop="([^"]+)"/) || [])[1]);
    const title = limpiar((m[2].match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    if (!start || !stop || stop <= start || !title) continue;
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

// ---------------------------------------------------------------------------
// Adaptadores semanales recurrentes (grillas oficiales sin XMLTV).
// ---------------------------------------------------------------------------
function offsetZonaMs(tz, ms) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
  const p = {};
  for (const x of fmt.formatToParts(new Date(ms))) p[x.type] = x.value;
  const hora = (+p.hour) % 24;
  return Date.UTC(+p.year, +p.month - 1, +p.day, hora, +p.minute, +p.second) - ms;
}

function localAUtc(tz, y, mo, d, h, mi) {
  const local = Date.UTC(y, mo - 1, d, h, mi, 0);
  let ms = local - offsetZonaMs(tz, local);
  ms = local - offsetZonaMs(tz, ms);
  return Math.floor(ms / 1000);
}

function minutoLocalAUtc(tz, y, mo, d, minutos) {
  const extra = Math.floor(minutos / 1440);
  const m = ((minutos % 1440) + 1440) % 1440;
  const dt = new Date(Date.UTC(y, mo - 1, d + extra));
  return localAUtc(tz, dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), Math.floor(m / 60), m % 60);
}

function partesFecha(tz, segundos) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
  const p = {};
  for (const x of fmt.formatToParts(new Date(segundos * 1000))) p[x.type] = x.value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: (+p.hour) % 24, mi: +p.minute, s: +p.second };
}

function generarSemanal(tz, desde, hasta, tramosPorDia) {
  const a = partesFecha(tz, desde - 2 * 86400);
  const b = partesFecha(tz, hasta + 2 * 86400);
  const base = Date.UTC(a.y, a.mo - 1, a.d);
  const limite = Date.UTC(b.y, b.mo - 1, b.d);
  const salida = [];
  for (let t = base; t <= limite; t += 86400000) {
    const dt = new Date(t);
    const y = dt.getUTCFullYear(), mo = dt.getUTCMonth() + 1, d = dt.getUTCDate();
    const dia = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay(); // 1=lunes .. 7=domingo
    for (const [iniMin, finMin, titulo] of tramosPorDia(dia)) {
      const ini = minutoLocalAUtc(tz, y, mo, d, iniMin);
      const fin = minutoLocalAUtc(tz, y, mo, d, finMin);
      if (fin <= desde || ini >= hasta || fin <= ini) continue;
      salida.push([ini, fin, titulo]);
    }
  }
  salida.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const unidos = [];
  for (const p of salida) {
    const ult = unidos[unidos.length - 1];
    if (ult && ult[2] === p[2] && ult[1] === p[0]) ult[1] = p[1];
    else unidos.push(p.slice());
  }
  return unidos;
}

function construirTramos(inicio, fin, lista) {
  return lista.map(([ini, titulo], i) => [ini, i + 1 < lista.length ? lista[i + 1][0] : fin, titulo]);
}

// Showsport (Córdoba): grilla oficial https://canalshowsport.com.ar/programacion/
// Zona horaria Argentina (UTC-3). Los programas sin hora de fin se toman de
// hasta 60 minutos; los huecos se completan con un rótulo honesto.
const SHOWSPORT_TZ = 'America/Argentina/Buenos_Aires';
const SHOWSPORT_DEFAULT = 'Programación de Showsport';
const SHOWSPORT_FIJOS = {
  1: [ // lunes
    [720, 'Futbolémico'], [780, 'La Mesa del Fútbol'], [840, 'El Show en la Red'], [900, 'Última Jugada'],
    [1080, 'Deportea2'], [1140, 'Show Sport Noticias'], [1200, 'Solo Sé'],
    [1230, 'En la Historia para Siempre'], [1260, 'Motor Total'], [1320, 'Línea de Cuatro']
  ],
  2: [ // martes
    [720, 'Futbolémico'], [780, 'La Mesa del Fútbol'], [840, 'El Show en la Red'], [900, 'Última Jugada'],
    [1080, 'Más allá del fitness'], [1140, 'Show Sport Noticias'], [1230, 'Auto Rojo'],
    [1260, 'Pasión Albiazul'], [1380, 'Academia TV']
  ],
  3: [ // miércoles
    [720, 'Futbolémico'], [780, 'La Mesa del Fútbol'], [840, 'El Show en la Red'], [900, 'Última Jugada'],
    [1080, 'Deportea2'], [1140, 'Show Sport Noticias'], [1260, 'Pasión de Multitudes'],
    [1380, 'Latido Glorioso'], [1410, 'Segundos Afuera']
  ],
  4: [ // jueves
    [720, 'Futbolémico'], [780, 'La Mesa del Fútbol'], [840, 'El Show en la Red'], [900, 'Última Jugada'],
    [1080, 'Más allá del fitness'], [1140, 'Show Sport Noticias'], [1200, 'IDP'],
    [1320, 'Tribuna Celeste'], [1380, 'Estamos Jugados']
  ],
  5: [ // viernes
    [720, 'Futbolémico'], [780, 'La Mesa del Fútbol'], [840, 'El Show en la Red'], [900, 'Última Jugada'],
    [1080, 'Deportea2'], [1140, 'Show Sport Noticias'], [1200, 'Clásicos del Box'],
    [1290, 'Si Nos Dejan'], [1380, 'De la Cancha al Living']
  ],
  6: [[810, 'Al Palo']], // sábado
  7: [[1260, 'Free Kick']] // domingo
};

function tramosShowsport(dia) {
  const fijos = SHOWSPORT_FIJOS[dia] || [];
  const tramos = [];
  let cursor = 0;
  for (let i = 0; i < fijos.length; i++) {
    const [ini, titulo] = fijos[i];
    const siguiente = i + 1 < fijos.length ? fijos[i + 1][0] : 1440;
    if (ini > cursor) tramos.push([cursor, ini, SHOWSPORT_DEFAULT]);
    const fin = Math.min(siguiente, ini + 60);
    tramos.push([ini, fin, titulo]);
    cursor = fin;
  }
  if (cursor < 1440) tramos.push([cursor, 1440, SHOWSPORT_DEFAULT]);
  return tramos;
}

// MTRSPT1: grilla oficial https://www.mtrspt1.com/en/tv-guide-PG2
// "MTRSPT1 TV SCHEDULE, DECEMBER 14-20, 2026 | EASTERN TIME".
// Cada columna diaria cubre de 08:00 a 08:00 del día siguiente (hora de
// Nueva York). Las horas nocturnas se listan en la misma columna/fecha.
const MTRSPT1_TZ = 'America/New_York';
const MTRSPT1_INICIOS = {
  1: [ // lunes 14
    [480, 'British Mini Bikes'], [540, 'Michelin 24H Series'], [600, 'SnowMobile rTV'],
    [630, 'Sams Garage'], [660, 'Bike World'], [690, 'Planet Speed'], [720, 'FIM X-Trial'],
    [780, 'Desafío Ruta 40'], [840, 'Win Percy Trophy'], [930, 'Fordwater Trophy'],
    [960, 'British Mini Bikes'], [1020, 'Michelin 24H Series'], [1080, 'SnowMobile rTV'],
    [1110, 'Sams Garage'], [1140, 'Bike World'], [1170, 'Planet Speed'], [1200, 'FIM X-Trial'],
    [1260, 'Desafío Ruta 40'], [1320, 'Win Percy Trophy'], [1410, 'Fordwater Trophy'],
    [1440, 'British Mini Bikes'], [1500, 'Michelin 24H Series'], [1560, 'SnowMobile rTV'],
    [1590, 'Sams Garage'], [1620, 'Bike World'], [1650, 'Planet Speed'], [1680, 'FIM X-Trial'],
    [1740, 'Desafío Ruta 40'], [1800, 'Win Percy Trophy'], [1860, 'Fordwater Trophy']
  ],
  2: [ // martes 15
    [480, 'Peterson Automotive Museum Global Garages / British Mini Bikes'],
    [540, 'Michelin 24H Series'], [600, 'SnowMobile rTV'], [630, 'Sams Garage'],
    [660, 'Bike World'], [690, 'Planet Speed'], [720, 'FIM X-Trial'],
    [780, 'Red Bull Romaniacs'],
    [960, 'Peterson Automotive Museum Global Garages / British Mini Bikes'],
    [1020, 'Michelin 24H Series'], [1080, 'SnowMobile rTV'], [1110, 'Sams Garage'],
    [1140, 'Bike World'], [1170, 'Planet Speed'], [1200, 'FIM X-Trial'],
    [1260, 'Red Bull Romaniacs'], [1410, 'Peterson Automotive Museum Global Garages'],
    [1440, 'British Mini Bikes'], [1500, 'Michelin 24H Series'], [1560, 'SnowMobile rTV'],
    [1590, 'Sams Garage'], [1620, 'Bike World'], [1650, 'Planet Speed'], [1680, 'FIM X-Trial'],
    [1740, 'Red Bull Romaniacs']
  ],
  3: [ // miércoles 16
    [480, 'Le Mans 1966 Celebration / British Mini Bikes'], [540, 'Michelin 24H Series'],
    [600, 'SnowMobile rTV'], [630, 'Sams Garage'], [660, 'Bike World'], [690, 'Planet Speed'],
    [720, 'FIM X-Trial'], [840, 'BP Ultimate Rally-Raid Portugal'], [900, 'Whitmore Cup'],
    [960, 'Le Mans 1966 Celebration / British Mini Bikes'], [1020, 'Michelin 24H Series'],
    [1080, 'SnowMobile rTV'], [1110, 'Sams Garage'], [1140, 'Bike World'], [1170, 'Planet Speed'],
    [1200, 'FIM X-Trial'], [1320, 'BP Ultimate Rally-Raid Portugal'], [1380, 'Whitmore Cup'],
    [1410, 'Le Mans 1966 Celebration'], [1440, 'British Mini Bikes'], [1500, 'Michelin 24H Series'],
    [1560, 'SnowMobile rTV'], [1590, 'Sams Garage'], [1620, 'Bike World'], [1650, 'Planet Speed'],
    [1680, 'FIM X-Trial'], [1740, 'FIM QuadX EMX European Championship'], [1770, 'Daytona 200'],
    [1800, 'BP Ultimate Rally-Raid Portugal'], [1860, 'Whitmore Cup']
  ],
  4: [ // jueves 17
    [480, 'British Mini Bikes'], [540, 'Michelin 24H Series'], [600, 'SnowMobile rTV'],
    [630, 'Sams Garage'], [660, 'Bike World'], [690, 'Planet Speed'], [720, 'FIM X-Trial'],
    [780, 'FIM QuadX EMX European Championship'], [810, 'Daytona 200'],
    [960, 'British Mini Bikes'], [1020, 'Michelin 24H Series'], [1080, 'SnowMobile rTV'],
    [1110, 'Sams Garage'], [1140, 'Bike World'], [1170, 'Planet Speed'], [1200, 'FIM X-Trial'],
    [1260, 'FIM QuadX EMX European Championship'], [1290, 'Daytona 200'],
    [1440, 'British Mini Bikes'], [1500, 'Michelin 24H Series'], [1560, 'SnowMobile rTV'],
    [1590, 'Sams Garage'], [1620, 'Bike World'], [1650, 'Planet Speed'], [1680, 'FIM X-Trial'],
    [1740, 'FIM QuadX EMX European Championship'], [1770, 'Daytona 200']
  ],
  5: [ // viernes 18
    [480, 'Red Bull Romaniacs'], [660, 'Bike World'], [690, 'Planet Speed'],
    [720, 'FIM X-Trial'], [840, 'Rallye du Maroc'], [900, 'Dubai International Baja'],
    [960, 'Red Bull Romaniacs'], [1140, 'Bike World'], [1170, 'Planet Speed'],
    [1200, 'FIM X-Trial'], [1320, 'Rallye du Maroc'], [1380, 'Dubai International Baja'],
    [1440, 'Red Bull Romaniacs'], [1560, 'SnowMobile rTV'], [1590, 'Sams Garage'],
    [1620, 'Bike World'], [1650, 'Planet Speed'], [1680, 'FIM X-Trial'],
    [1800, 'Rallye du Maroc'], [1860, 'Dubai International Baja']
  ],
  6: [ // sábado 19
    [480, 'Goodwood Revival'], [1200, 'Goodwood Revival'], [1440, 'Goodwood Revival']
  ],
  7: [ // domingo 20
    [480, 'Goodwood Members Meeting'], [1200, 'Goodwood Members Meeting'], [1440, 'Goodwood Members Meeting']
  ]
};
const MTRSPT1_DIAS = {};
for (const [dia, lista] of Object.entries(MTRSPT1_INICIOS)) {
  MTRSPT1_DIAS[dia] = construirTramos(480, 1920, lista);
}

const ADAPTADORES = {
  'Showsport (Córdoba)': {
    id: 'showsport.cordoba',
    generar: (desde, hasta) => generarSemanal(SHOWSPORT_TZ, desde, hasta, tramosShowsport)
  },
  'MTRSPT1': {
    id: 'mtrspt1',
    generar: (desde, hasta) => generarSemanal(MTRSPT1_TZ, desde, hasta, (dia) => MTRSPT1_DIAS[dia] || [])
  }
};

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
    mapa = programas(await descargar(FUENTES_EXTRA[fuente]), IDS_POR_FUENTE[fuente]);
    console.log(`${mapa.size} canales útiles`);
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
  const base = nombres || Object.keys(MAPA);
  const objetivo = base.concat(CANALES_DEPORYA.filter(n => !base.includes(n)));
  console.log('Canales en la lista:', objetivo.length, nombres ? '(leída + deporya)' : '(respaldo: MAPA + deporya)');

  const canales = {};
  const sinFuente = [];
  const sinProgramas = [];
  const automaticos = [];
  const respaldos = [];
  const personalizados = [];

  for (const nombre of objetivo) {
    let res = null;
    let origen = null;
    let filtrada = [];

    // Grillas oficiales sin XMLTV (adaptadores semanales recurrentes).
    const adaptador = ADAPTADORES[nombre];
    if (adaptador) {
      const listaAdaptada = adaptador.generar(desde, hasta);
      if (listaAdaptada.length) {
        res = ['semanal', adaptador.id];
        origen = 'custom';
        filtrada = listaAdaptada;
      }
    }

    // Para noticias de EE. UU. y señales del Caribe, EPGShare01 tiene una
    // grilla más completa. Si falla, se sigue con open-epg.
    if (!res && MAPA_EXTRA[nombre]) {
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
    else if (origen === 'custom') personalizados.push(`${nombre} -> ${res[1]}`);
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
  if (personalizados.length) console.log('Con adaptador semanal:', personalizados.join(', '));

  console.log('\n=== AHORA ===');
  for (const [nombre, cfg] of Object.entries(canales)) {
    const actual = cfg.p.find(p => p[0] <= ahora && p[1] > ahora);
    if (!actual) { console.log(nombre.padEnd(20), '(sin programa en curso)'); continue; }
    const hhmm = (t) => new Date(t * 1000).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    console.log(nombre.padEnd(20), `${hhmm(actual[0])}-${hhmm(actual[1])}  ${actual[2]}`);
  }
})();
