import { GoogleGenAI, Type } from '@google/genai';
import { load } from 'cheerio';
import type {
  AlertSeverity,
  CivicPublication,
  Coordinates,
  DirectoryPlace,
  FreshnessStatus,
  GeographicScope,
  ResolvedLocation,
  SourceHealthStatus,
  SourceIntegrationMethod,
} from '../../src/types.ts';
import { SUBTE_TRANSFER_GRAPH } from '../jurisdictions.ts';

const EMOVA_URLS = {
  home: 'https://emova.com.ar/',
  rssFeed: 'https://emova.com.ar/index.php/feed/',
  horarios: 'https://emova.com.ar/index.php/horarios-del-servicio/',
  mapas: 'https://emova.com.ar/index.php/mapas/',
  gcbaSubteNoticias: 'https://buenosaires.gob.ar/subte/noticias',
  sbaseRenovacion:
    'https://buenosaires.gob.ar/movilidad-e-infraestructura/subte/renovacion-integral-de-estaciones',
  gcbaApiPortal:
    'https://www.buenosaires.gob.ar/desarrollourbano/transporte/apitransporte',
  gcbaServiceAlerts:
    'https://apitransporte.buenosaires.gob.ar/subtes/serviceAlerts',
  sbaseStationsGeoJson:
    'https://cdn.buenosaires.gob.ar/datosabiertos/datasets/sbase/subte-estaciones/estaciones-de-subte.geojson',
} as const;

const ALLOWED_EMOVA_HOSTS = new Set([
  'emova.com.ar',
  'www.emova.com.ar',
  'buenosaires.gob.ar',
  'www.buenosaires.gob.ar',
  'cdn.buenosaires.gob.ar',
  'apitransporte.buenosaires.gob.ar',
]);

const REQUEST_HEADERS = {
  'User-Agent': 'AlertaEnTuBarrio/2.0 (Plataforma-Civica-Local)',
  Accept: 'text/html,application/xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'es-AR,es;q=0.9',
};

const CACHE_TTL = {
  stationsMs: 12 * 60 * 60 * 1000,
  horariosMs: 6 * 60 * 60 * 1000,
  newsMs: 15 * 60 * 1000,
  bannersMs: 15 * 60 * 1000,
  sbaseClosuresMs: 6 * 60 * 60 * 1000,
  liveAlertsMs: 2 * 60 * 1000,
};

const MAX_NEWS_AGE_DAYS = 7;

const LINE_ORDER = ['A', 'B', 'C', 'D', 'E', 'H', 'Premetro'];

const LINE_DESCRIPTIONS: Record<string, string> = {
  A: 'Plaza de Mayo – Casa Rosada ↔ San Pedrito',
  B: 'Leandro N. Alem ↔ Juan Manuel de Rosas – Villa Urquiza',
  C: 'Retiro ↔ Constitución',
  D: 'Catedral ↔ Congreso de Tucumán',
  E: 'Retiro ↔ Plaza de los Virreyes – Eva Perón',
  H: 'Facultad de Derecho – Julieta Lanteri ↔ Hospitales',
  Premetro: 'Intendente Saguier ↔ Centro Cívico Lugano / Gral. Savio',
};

export interface SubteStation {
  id: string;
  name: string;
  line: string;
  coordinates: Coordinates;
}

interface LineScheduleInfo {
  line: string;
  corridor: string;
  lastTrainWeekdays: string;
  lastTrainSaturday: string;
  lastTrainSunday: string;
  freqWeekdays: string;
  freqSaturday: string;
  freqSunday: string;
}

interface RawSubteNewsItem {
  id: string;
  title: string;
  description: string;
  publishedAt: string;
  publishedLabel: string;
  sourceUrl: string;
  sourceName: string;
  mentionedLines: string[];
  mentionedStation: SubteStation | null;
  severity: AlertSeverity;
  freshness: FreshnessStatus;
}

interface GtfsTranslation {
  text?: string;
  language?: string;
}

interface GtfsAlertEntity {
  id?: string;
  is_deleted?: boolean;
  alert?: {
    active_period?: Array<{ start?: number; end?: number }>;
    informed_entity?: Array<{
      agency_id?: string;
      route_id?: string;
      stop_id?: string;
      trip?: { route_id?: string };
    }>;
    cause?: string;
    effect?: string;
    severity_level?: string;
    url?: { translation?: GtfsTranslation[] };
    header_text?: { translation?: GtfsTranslation[] };
    description_text?: { translation?: GtfsTranslation[] };
  };
}

interface GtfsServiceAlertsPayload {
  header?: {
    timestamp?: number | string;
  };
  entity?: GtfsAlertEntity[];
}

interface ParsedGtfsAlert {
  id: string;
  lines: string[];
  title: string;
  description: string;
  severity: AlertSeverity;
  mentionedStation: SubteStation | null;
  url: string;
  timestampIso: string;
  timestampLabel: string;
}

interface LiveAlertsResult {
  mode: 'ok' | 'unconfigured' | 'error';
  alerts: ParsedGtfsAlert[];
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  feedTimeLabel: string | null;
  note: string;
}

interface RawBannerCandidate {
  imageUrl: string;
  slideTitle: string;
  layerAlias: string;
  stemKey: string;
  isDesktop: boolean;
}

interface ParsedBannerIncident {
  line: string;
  closedStationNames: string[];
  reason: string;
  verbatimText: string;
  severity: AlertSeverity;
}

interface SbaseRenovationState {
  ok: boolean;
  remodeledStationsByLine: Map<string, Set<string>>;
  unreopenedClosures: Array<{
    stationName: string;
    line: string;
    closedDateIso: string;
    articleUrl: string;
    upcomingMentionsByLine: Map<string, Set<string>>;
  }>;
}

interface ActiveSubteIncident {
  id: string;
  line: string;
  title: string;
  description: string;
  severity: AlertSeverity;
  closedStations: SubteStation[];
  publishedAt: string | null;
  publishedLabel: string;
  validityLabel: string;
  sourceName: string;
  sourceUrl: string;
  viaBannerOrSbase: boolean;
}

interface EmovaBannerLoadResult {
  ok: boolean;
  incidents: ActiveSubteIncident[];
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  usedGeminiVision: boolean;
}

interface EmovaSchedulesLoadResult {
  ok: boolean;
  schedules: LineScheduleInfo[];
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  error?: string;
}

export interface EmovaQueryResult {
  status: SourceHealthStatus;
  method: SourceIntegrationMethod;
  cacheTtlMinutes: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  publications: CivicPublication[];
  places: DirectoryPlace[];
  coveredLines: string[];
  note: string;
  sourceUrl: string;
}

export const EMOVA_FETCH_CONCURRENCY = 3;

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  if (items.length === 0) return [];
  const safeLimit = Math.max(1, Math.min(limit, items.length));
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let nextIndex = 0;

  const runWorker = async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) break;
      try {
        const value = await worker(items[idx], idx);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  };

  await Promise.all(Array.from({ length: safeLimit }, () => runWorker()));
  return results;
}

let stationsCache: { data: SubteStation[]; fetchedAtMs: number } | null = null;
let schedulesCache: {
  data: LineScheduleInfo[];
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string;
} | null = null;
let newsCache: {
  data: RawSubteNewsItem[];
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  emovaOk: boolean;
  gcbaOk: boolean;
} | null = null;
let liveAlertsCache: {
  result: LiveAlertsResult;
  fetchedAtMs: number;
} | null = null;
let sbaseStateCache: {
  data: SbaseRenovationState;
  fetchedAtMs: number;
} | null = null;
let bannerLoadCache: {
  result: EmovaBannerLoadResult;
  fetchedAtMs: number;
} | null = null;
const geminiBannerCache = new Map<string, ParsedBannerIncident[]>();

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanText(input: string): string {
  return input.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function titleCaseStation(raw: string): string {
  const lowerWords = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'a']);
  const spaced = raw.replace(/\.([A-Za-zÁÉÍÓÚÑáéíóúñ])/g, '. $1');
  return spaced
    .toLowerCase()
    .split(/\s+/)
    .map((word, idx) => {
      if (idx > 0 && lowerWords.has(word)) return word;
      return word.replace(/^([a-záéíóúñ])/, (m) => m.toUpperCase());
    })
    .join(' ')
    .trim();
}

function haversineKm(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h =
    s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function safeEmovaUrl(rawUrl: string | undefined, fallback: string): string {
  if (!rawUrl) return fallback;
  try {
    const cleaned = rawUrl.replace(/\\\//g, '/').trim();
    const withProto = cleaned.startsWith('//') ? `https:${cleaned}` : cleaned;
    const resolved = withProto.startsWith('/')
      ? new URL(withProto, fallback)
      : new URL(withProto);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') {
      return fallback;
    }
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach(
      (k) => resolved.searchParams.delete(k)
    );
    return resolved.toString();
  } catch {
    return fallback;
  }
}

async function fetchAllowed(url: string, timeoutMs = 8000): Promise<Response> {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    !ALLOWED_EMOVA_HOSTS.has(parsed.hostname)
  ) {
    throw new Error(`Host no autorizado: ${parsed.hostname}`);
  }
  const res = await fetch(parsed.toString(), {
    signal: AbortSignal.timeout(timeoutMs),
    headers: REQUEST_HEADERS,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res;
}

function formatDateEs(isoDate: string): string {
  const ms = Date.parse(isoDate);
  if (Number.isNaN(ms)) return 'Reciente';
  return new Intl.DateTimeFormat('es-AR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(ms));
}

function formatTimeAr(isoDate: string): string {
  const ms = Date.parse(isoDate);
  if (Number.isNaN(ms)) return '';
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms));
}

function parseSlashDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const day = m[1].padStart(2, '0');
  const month = m[2].padStart(2, '0');
  const year = m[3];
  return `${year}-${month}-${day}T12:00:00-03:00`;
}

function getAgeDays(isoDate: string | null): number | null {
  if (!isoDate) return null;
  const ms = Date.parse(isoDate);
  if (Number.isNaN(ms)) return null;
  return (Date.now() - ms) / (1000 * 60 * 60 * 24);
}

function formatListEs(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} y ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

function normalizeRouteIdToSubteLine(rawRouteId: string | undefined): string | null {
  if (!rawRouteId) return null;
  const cleaned = normalizeKey(rawRouteId)
    .replace(/^linea\s*/, '')
    .replace(/^subte\s*/, '')
    .trim();
  if (cleaned === 'a' || cleaned === 'lineaa') return 'A';
  if (cleaned === 'b' || cleaned === 'lineab') return 'B';
  if (cleaned === 'c' || cleaned === 'lineac') return 'C';
  if (cleaned === 'd' || cleaned === 'linead') return 'D';
  if (cleaned === 'e' || cleaned === 'lineae') return 'E';
  if (cleaned === 'h' || cleaned === 'lineah') return 'H';
  if (cleaned === 'p' || cleaned === 'pm' || cleaned.includes('premetro')) {
    return 'Premetro';
  }
  return null;
}

function detectSubteLines(text: string): string[] {
  const found = new Set<string>();
  const normalized = normalizeKey(text);

  const pluralMatch = normalized.matchAll(/lineas\s+([a-h](?:\s*(?:,|y|e)\s*[a-h])+)/g);
  for (const m of pluralMatch) {
    const letters = m[1].match(/\b[abcdeh]\b/g) ?? [];
    for (const l of letters) found.add(l.toUpperCase());
  }

  const singleMatch = normalized.matchAll(/linea\s+([abcdeh])\b/g);
  for (const m of singleMatch) {
    found.add(m[1].toUpperCase());
  }

  if (normalized.includes('premetro')) {
    found.add('Premetro');
  }

  return Array.from(found);
}

const STATION_ALIASES: Array<{ alias: string; stationMatch: string }> = [
  { alias: 'j. m. de rosas', stationMatch: 'juan manuel de rosas' },
  { alias: 'j.m. de rosas', stationMatch: 'juan manuel de rosas' },
  { alias: 'f. de derecho', stationMatch: 'facultad de derecho' },
  { alias: 'p. de los virreyes', stationMatch: 'plaza de los virreyes' },
  { alias: 'l. n. alem', stationMatch: 'leandro n. alem' },
  { alias: 'l.n. alem', stationMatch: 'leandro n. alem' },
];

const AMBIGUOUS_SINGLE_WORDS = new Set([
  'uruguay',
  'peru',
  'lima',
  'moreno',
  'palermo',
  'florida',
  'independencia',
  'belgrano',
  'san martin',
  'san jose',
  'san juan',
  'congreso',
  'cordoba',
  'santa fe',
]);

function findStationByName(
  stationName: string,
  stations: SubteStation[],
  preferredLine?: string
): SubteStation | null {
  const norm = normalizeKey(stationName);
  if (!norm) return null;

  const pool = preferredLine
    ? stations.filter((s) => s.line === preferredLine)
    : stations;

  const exact = pool.find((s) => normalizeKey(s.name) === norm);
  if (exact) return exact;

  const partial = pool.find((s) => {
    const sn = normalizeKey(s.name);
    return sn.includes(norm) || norm.includes(sn);
  });
  if (partial) return partial;

  if (preferredLine) {
    return findStationByName(stationName, stations);
  }
  return null;
}

function detectMentionedStation(
  text: string,
  stations: SubteStation[],
  preferredLine?: string,
  allowAmbiguous = false
): SubteStation | null {
  const normText = normalizeKey(text);

  const pool = preferredLine
    ? stations.filter((s) => s.line === preferredLine)
    : stations;

  for (const { alias, stationMatch } of STATION_ALIASES) {
    if (normText.includes(alias)) {
      const found = pool.find((s) =>
        normalizeKey(s.name).includes(stationMatch)
      );
      if (found) return found;
    }
  }

  const candidates: Array<{ token: string; station: SubteStation }> = [];
  for (const st of pool) {
    const parts = st.name
      .split(/\s*-\s*/)
      .map((p) => normalizeKey(p))
      .filter((p) => p.length >= 4);
    for (const part of parts) {
      candidates.push({ token: part, station: st });
    }
  }
  candidates.sort((a, b) => b.token.length - a.token.length);

  for (const { token, station } of candidates) {
    if (AMBIGUOUS_SINGLE_WORDS.has(token) && !allowAmbiguous) {
      if (normText.includes(`estacion ${token}`)) {
        return station;
      }
      continue;
    }
    if (normText.includes(token)) {
      return station;
    }
  }
  return null;
}

async function loadSubteStations(force = false): Promise<SubteStation[]> {
  const now = Date.now();
  if (!force && stationsCache && now - stationsCache.fetchedAtMs < CACHE_TTL.stationsMs) {
    return stationsCache.data;
  }

  try {
    const res = await fetchAllowed(EMOVA_URLS.sbaseStationsGeoJson, 8000);
    const geo = (await res.json()) as {
      features?: Array<{
        properties?: { ID?: number; ESTACION?: string; LINEA?: string };
        geometry?: { coordinates?: [number, number] };
      }>;
    };

    const list: SubteStation[] = [];
    for (const f of geo.features ?? []) {
      const coords = f.geometry?.coordinates;
      const line = cleanText(f.properties?.LINEA ?? '').toUpperCase();
      const rawName = cleanText(f.properties?.ESTACION ?? '');
      if (!coords || coords.length < 2 || !line || !rawName) continue;
      const [lng, lat] = coords;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      list.push({
        id: `subte-${line.toLowerCase()}-${f.properties?.ID ?? list.length}`,
        name: titleCaseStation(rawName),
        line,
        coordinates: { lat, lng },
      });
    }

    list.push({
      id: 'subte-premetro-saguier',
      name: 'Intendente Saguier (Premetro)',
      line: 'Premetro',
      coordinates: { lat: -34.64316, lng: -58.46164 },
    });

    stationsCache = { data: list, fetchedAtMs: now };
    return list;
  } catch {
    return stationsCache?.data ?? [];
  }
}

const SOFT_ERROR_HTML_PATTERNS = [
  /\b(404|403|500|502|503|504)\b.*\b(error|not found|no encontrada|unavailable|no disponible|forbidden)\b/i,
  /\bp[aá]gina no encontrada\b/i,
  /\bno se pudo encontrar la p[aá]gina\b/i,
  /\bsitio en mantenimiento\b/i,
  /\bservicio temporalmente no disponible\b/i,
  /\bjust a moment\b/i,
  /\bchecking your browser\b/i,
  /\benable javascript and cookies\b/i,
  /\baccess denied\b/i,
  /\battention required!\s*\|\s*cloudflare\b/i,
];

function looksLikeSoftErrorHtml(html: string): boolean {
  const trimmed = html.trim();
  if (trimmed.length < 180) return true;
  if (!/<(html|body|main|article|div|section|table|h1|h2)\b/i.test(trimmed)) {
    return true;
  }
  const $ = load(trimmed);
  const titleAndHeading = cleanText(
    `${$('title').first().text()} ${$('h1').first().text()}`
  );
  if (SOFT_ERROR_HTML_PATTERNS.some((re) => re.test(titleAndHeading))) {
    return true;
  }
  const bodyText = cleanText($('body').text() || $.text());
  const hasRichEmbeds =
    trimmed.includes('SR7.JSON') ||
    $('rs-slide, .sr7-slide, table').length > 0;
  if (bodyText.length < 15 && !hasRichEmbeds) return true;
  if (
    bodyText.length < 900 &&
    SOFT_ERROR_HTML_PATTERNS.some((re) => re.test(bodyText))
  ) {
    return true;
  }
  return false;
}

function identifySubteLineFromCells(
  cells: string[],
  rowIdx: number,
  lineCol: number,
  corridorCol: number
): string | null {
  if (lineCol >= 0 && cells[lineCol]) {
    const direct = normalizeRouteIdToSubteLine(cells[lineCol]);
    if (direct) return direct;
  }
  const candidateText = normalizeKey(
    corridorCol >= 0 && cells[corridorCol] ? cells[corridorCol] : cells.join(' ')
  );
  if (candidateText.includes('san pedrito')) return 'A';
  if (candidateText.includes('alem') && candidateText.includes('rosas')) return 'B';
  if (candidateText.includes('constitucion') && candidateText.includes('retiro')) return 'C';
  if (candidateText.includes('tucuman') && candidateText.includes('catedral')) return 'D';
  if (candidateText.includes('retiro') && candidateText.includes('virreyes')) return 'E';
  if (candidateText.includes('hospitales') && candidateText.includes('derecho')) return 'H';
  if (candidateText.includes('saguier') || candidateText.includes('premetro')) {
    return 'Premetro';
  }
  const lineToken = candidateText.match(/\blinea\s+([abcdeh])\b/);
  if (lineToken) return lineToken[1].toUpperCase();

  const fallback = ['A', 'B', 'C', 'D', 'E', 'H', 'Premetro'];
  return fallback[rowIdx - 1] ?? null;
}

export function parseEmovaSchedulesHtml(html: string): {
  ok: boolean;
  schedules: LineScheduleInfo[];
  error?: string;
} {
  if (looksLikeSoftErrorHtml(html)) {
    return {
      ok: false,
      schedules: [],
      error: 'Página inválida o de error HTTP 200 en horarios de EMOVA',
    };
  }

  const $ = load(html);
  const tables = $('table');
  if (tables.length === 0) {
    return {
      ok: false,
      schedules: [],
      error: 'No se encontraron tablas de horarios en EMOVA',
    };
  }

  interface ParsedScheduleTable {
    kind: 'last_trains' | 'frequency' | 'unknown';
    score: number;
    daySpan: number;
    rows: Array<{
      line: string;
      corridor: string;
      weekdays: string;
      saturday: string;
      sunday: string;
    }>;
  }

  const classifiedTables: ParsedScheduleTable[] = [];

  tables.each((_, tbl) => {
    const $tbl = $(tbl);
    const trs = $tbl.find('tr').toArray();
    if (trs.length < 3) return;

    const headerCells = $(trs[0])
      .find('th, td')
      .map((__, c) => cleanText($(c).text()))
      .get();
    const normHeaders = headerCells.map((h) => normalizeKey(h));

    const lineCol = normHeaders.findIndex((h) => h.includes('linea'));
    const corridorCol = normHeaders.findIndex(
      (h) => h.includes('cabecera') || h.includes('recorrido') || h.includes('estacion')
    );
    const weekdaysCol = normHeaders.findIndex(
      (h) => h.includes('lunes') || h.includes('habil')
    );
    const saturdayCol = normHeaders.findIndex((h) => h.includes('sabado'));
    const sundayCol = normHeaders.findIndex(
      (h) => h.includes('domingo') || h.includes('feriado')
    );

    const headingContext = normalizeKey(
      `${$tbl.find('caption').text()} ${$tbl
        .prevAll('h1, h2, h3, h4, .elementor-heading-title, p')
        .first()
        .text()}`
    );

    const effectiveCorridorCol = corridorCol >= 0 ? corridorCol : headerCells.length >= 2 ? 1 : 0;
    const effectiveWeekdaysCol =
      weekdaysCol >= 0 ? weekdaysCol : headerCells.length >= 5 ? 2 : -1;
    const effectiveSaturdayCol =
      saturdayCol >= 0 ? saturdayCol : headerCells.length >= 5 ? 3 : -1;
    const effectiveSundayCol =
      sundayCol >= 0 ? sundayCol : headerCells.length >= 5 ? 4 : -1;

    const daySpan = [effectiveWeekdaysCol, effectiveSaturdayCol, effectiveSundayCol].filter(
      (c) => c >= 0
    ).length;
    if (daySpan === 0) return;

    const rows: ParsedScheduleTable['rows'] = [];
    let timeCellHits = 0;
    let freqCellHits = 0;

    for (let rIdx = 1; rIdx < trs.length; rIdx++) {
      const cells = $(trs[rIdx])
        .find('td, th')
        .map((__, td) => cleanText($(td).text()))
        .get();
      if (cells.length < 3) continue;

      const line = identifySubteLineFromCells(
        cells,
        rIdx,
        lineCol,
        effectiveCorridorCol
      );
      if (!line) continue;

      const weekdays = effectiveWeekdaysCol >= 0 ? cells[effectiveWeekdaysCol] ?? '' : '';
      const saturday = effectiveSaturdayCol >= 0 ? cells[effectiveSaturdayCol] ?? '' : '';
      const sunday = effectiveSundayCol >= 0 ? cells[effectiveSundayCol] ?? '' : '';
      const valuesCombined = `${weekdays} ${saturday} ${sunday}`;
      if (/\b\d{1,2}:\d{2}\b/.test(valuesCombined)) timeCellHits++;
      if (/\b\d+(?:\s*[-–a]\s*\d+)?\s*min/i.test(valuesCombined)) freqCellHits++;

      rows.push({
        line,
        corridor: LINE_DESCRIPTIONS[line] ?? cells[effectiveCorridorCol] ?? '',
        weekdays,
        saturday,
        sunday,
      });
    }

    if (rows.length < 3) return;

    let kind: ParsedScheduleTable['kind'] = 'unknown';
    if (freqCellHits > timeCellHits && freqCellHits >= 2) {
      kind = 'frequency';
    } else if (timeCellHits > freqCellHits && timeCellHits >= 2) {
      kind = 'last_trains';
    } else if (headingContext.includes('frecuencia')) {
      kind = 'frequency';
    } else if (
      headingContext.includes('ultimo tren') ||
      headingContext.includes('horarios')
    ) {
      kind = 'last_trains';
    }

    const explicitHeaderHits = [weekdaysCol, saturdayCol, sundayCol].filter(
      (c) => c >= 0
    ).length;
    const score =
      daySpan * 20 +
      explicitHeaderHits * 10 +
      rows.length +
      (kind !== 'unknown' ? 15 : 0);

    classifiedTables.push({ kind, score, daySpan, rows });
  });

  const lastTrainTables = classifiedTables
    .filter((t) => t.kind === 'last_trains')
    .sort((a, b) => b.score - a.score);
  const frequencyTables = classifiedTables
    .filter((t) => t.kind === 'frequency')
    .sort((a, b) => b.score - a.score);

  const scheduleMap = new Map<string, LineScheduleInfo>();

  const ensureEntry = (line: string, corridor: string): LineScheduleInfo => {
    const existing = scheduleMap.get(line);
    if (existing) return existing;
    const created: LineScheduleInfo = {
      line,
      corridor: corridor || LINE_DESCRIPTIONS[line] || line,
      lastTrainWeekdays: '',
      lastTrainSaturday: '',
      lastTrainSunday: '',
      freqWeekdays: '',
      freqSaturday: '',
      freqSunday: '',
    };
    scheduleMap.set(line, created);
    return created;
  };

  for (const tbl of lastTrainTables) {
    for (const row of tbl.rows) {
      const entry = ensureEntry(row.line, row.corridor);
      if (!entry.lastTrainWeekdays && row.weekdays) {
        entry.lastTrainWeekdays = row.weekdays;
      }
      if (!entry.lastTrainSaturday && row.saturday) {
        entry.lastTrainSaturday = row.saturday;
      }
      if (!entry.lastTrainSunday && row.sunday) {
        entry.lastTrainSunday = row.sunday;
      }
    }
    if (tbl.daySpan >= 3 && scheduleMap.size >= 6) break;
  }

  for (const tbl of frequencyTables) {
    for (const row of tbl.rows) {
      const entry = ensureEntry(row.line, row.corridor);
      if (!entry.freqWeekdays && row.weekdays) {
        entry.freqWeekdays = row.weekdays;
      }
      if (!entry.freqSaturday && row.saturday) {
        entry.freqSaturday = row.saturday;
      }
      if (!entry.freqSunday && row.sunday) {
        entry.freqSunday = row.sunday;
      }
    }
    if (tbl.daySpan >= 3) break;
  }

  const schedules = Array.from(scheduleMap.values());
  if (schedules.length === 0) {
    return {
      ok: false,
      schedules: [],
      error:
        'No se pudieron identificar tablas válidas de últimos trenes o frecuencias en EMOVA',
    };
  }

  return { ok: true, schedules };
}

async function loadEmovaSchedules(
  force = false
): Promise<EmovaSchedulesLoadResult> {
  const now = Date.now();
  if (!force && schedulesCache && now - schedulesCache.fetchedAtMs < CACHE_TTL.horariosMs) {
    return {
      ok: true,
      schedules: schedulesCache.data,
      lastCheckedAt: schedulesCache.lastCheckedAt,
      lastSuccessAt: schedulesCache.lastSuccessAt,
    };
  }

  const checkedAt = new Date().toISOString();
  try {
    const res = await fetchAllowed(EMOVA_URLS.horarios, 8000);
    const html = await res.text();
    const parsed = parseEmovaSchedulesHtml(html);

    if (!parsed.ok) {
      return {
        ok: false,
        schedules: schedulesCache?.data ?? [],
        lastCheckedAt: checkedAt,
        lastSuccessAt: schedulesCache?.lastSuccessAt ?? null,
        error: parsed.error,
      };
    }

    schedulesCache = {
      data: parsed.schedules,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
    };

    return {
      ok: true,
      schedules: parsed.schedules,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
    };
  } catch (err) {
    return {
      ok: false,
      schedules: schedulesCache?.data ?? [],
      lastCheckedAt: checkedAt,
      lastSuccessAt: schedulesCache?.lastSuccessAt ?? null,
      error: err instanceof Error ? err.message : 'Error de conexión',
    };
  }
}

function validateSbaseRenovHtml(html: string): boolean {
  if (looksLikeSoftErrorHtml(html)) return false;
  const $ = load(html);
  const norm = normalizeKey(cleanText($('main, article, body').first().text()));
  return (
    norm.includes('subte') &&
    (norm.includes('estacion') || norm.includes('renovacion') || norm.includes('obra'))
  );
}

function validateGcbaSubteNewsHtml(html: string): boolean {
  if (looksLikeSoftErrorHtml(html)) return false;
  const $ = load(html);
  const hasNewsLinks =
    $('a[href*="/noticias/"], article a[href], .card a[href]').length > 0;
  const norm = normalizeKey(cleanText($('main, article, body').first().text()));
  return hasNewsLinks && (norm.includes('subte') || norm.includes('noticias'));
}

function extractNewsDateIso($card: ReturnType<ReturnType<typeof load>>, rawTextFallback: string): string | null {
  const timeAttr = $card.find('time').first().attr('datetime');
  if (timeAttr) {
    const ms = Date.parse(timeAttr);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();
  }
  const dateTexts = [
    cleanText($card.find('.card-footer small, time, .date, .fecha').first().text()),
    rawTextFallback,
  ];
  for (const dt of dateTexts) {
    const slash = parseSlashDate(dt);
    if (slash) return slash;
    const spanishMatch = normalizeKey(dt).match(
      /(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+de\s+(\d{4})/
    );
    if (spanishMatch) {
      const months: Record<string, string> = {
        enero: '01',
        febrero: '02',
        marzo: '03',
        abril: '04',
        mayo: '05',
        junio: '06',
        julio: '07',
        agosto: '08',
        septiembre: '09',
        setiembre: '09',
        octubre: '10',
        noviembre: '11',
        diciembre: '12',
      };
      const m = months[spanishMatch[2]];
      if (m) return `${spanishMatch[3]}-${m}-${spanishMatch[1].padStart(2, '0')}T12:00:00-03:00`;
    }
  }
  return null;
}

async function loadSbaseRenovationState(
  stations: SubteStation[],
  force = false
): Promise<SbaseRenovationState> {
  const now = Date.now();
  if (
    !force &&
    sbaseStateCache &&
    now - sbaseStateCache.fetchedAtMs < CACHE_TTL.sbaseClosuresMs
  ) {
    return sbaseStateCache.data;
  }

  const remodeledStationsByLine = new Map<string, Set<string>>();
  const addRemodeled = (line: string, stName: string) => {
    const set = remodeledStationsByLine.get(line) ?? new Set<string>();
    set.add(normalizeKey(stName));
    remodeledStationsByLine.set(line, set);
  };

  try {
    const [renovRes, newsRes] = await Promise.allSettled([
      fetchAllowed(EMOVA_URLS.sbaseRenovacion, 8000).then((r) => r.text()),
      fetchAllowed(EMOVA_URLS.gcbaSubteNoticias, 8000).then((r) => r.text()),
    ]);

    let renovOk = false;
    let newsOk = false;

    if (renovRes.status === 'fulfilled' && validateSbaseRenovHtml(renovRes.value)) {
      renovOk = true;
      const $r = load(renovRes.value);
      $r('.field--name-body p, .field--name-body li, article p, article li, p').each((_, el) => {
        const text = cleanText($r(el).text());
        if (/ya fueron completamente remodeladas/i.test(text)) {
          const segments = text.matchAll(
            /([^:;()]+)\((Línea\s+[ABCDEH]|Premetro)\)/gi
          );
          for (const seg of segments) {
            const lines = detectSubteLines(seg[2]);
            const line = lines[0];
            if (!line) continue;
            const stationTokens = seg[1]
              .replace(/^.*remodeladas:\s*/i, '')
              .split(/,|\sy\s/i)
              .map((t) => cleanText(t))
              .filter(Boolean);
            for (const tok of stationTokens) {
              addRemodeled(line, tok);
            }
          }
        }
      });
    }

    const closureEntries: Array<{
      stationName: string;
      line: string;
      dateIso: string;
      ms: number;
      url: string;
    }> = [];
    const reopenDates = new Map<string, number>();

    if (newsRes.status === 'fulfilled' && validateGcbaSubteNewsHtml(newsRes.value)) {
      newsOk = true;
      const $n = load(newsRes.value);
      const links = $n('a[href*="/noticias/"], article a[href], .card a[href]')
        .toArray()
        .slice(0, 20);
      for (const el of links) {
        const $el = $n(el);
        const href = $el.attr('href');
        const $container = $el.closest('article, .card, .views-row');
        const $scope = $container.length > 0 ? $container : $el;
        const title = cleanText(
          $scope.find('.card-title, h2, h3, h4, .title').first().text() || $el.text()
        );
        const summary = cleanText(
          $scope.find('.card-text, p, .summary, .lead').first().text()
        );
        const dateIso = extractNewsDateIso($scope, $scope.text());
        if (!href || !title || !dateIso) continue;
        const ms = Date.parse(dateIso);
        const normTitle = normalizeKey(title);
        const combined = `${title} ${summary}`;
        const lines = detectSubteLines(combined);

        if (/\breabre\b/i.test(normTitle)) {
          const st = detectMentionedStation(
            combined,
            stations,
            lines[0],
            true
          );
          if (st) {
            const key = `${st.line}:${normalizeKey(st.name)}`;
            reopenDates.set(key, Math.max(reopenDates.get(key) ?? 0, ms));
          }
        } else if (/\bcierra\b/i.test(normTitle)) {
          const st = detectMentionedStation(
            combined,
            stations,
            lines[0],
            true
          );
          const resolvedLine = lines[0] ?? st?.line;
          if (st && resolvedLine) {
            closureEntries.push({
              stationName: st.name,
              line: resolvedLine,
              dateIso,
              ms,
              url: safeEmovaUrl(href, EMOVA_URLS.gcbaSubteNoticias),
            });
          }
        }
      }
    }

    // Filter out reopened / remodeled stations and deduplicate by station+line before fetching articles
    const pendingByKey = new Map<string, (typeof closureEntries)[number]>();
    for (const c of closureEntries) {
      const key = `${c.line}:${normalizeKey(c.stationName)}`;
      const reopenedMs = reopenDates.get(key);
      if (reopenedMs && reopenedMs >= c.ms) continue;
      const remodeledSet = remodeledStationsByLine.get(c.line);
      if (
        remodeledSet &&
        Array.from(remodeledSet).some((r) =>
          normalizeKey(c.stationName).includes(r)
        )
      ) {
        continue;
      }
      const prev = pendingByKey.get(key);
      if (!prev || c.ms > prev.ms) {
        pendingByKey.set(key, c);
      }
    }

    const pendingClosures = Array.from(pendingByKey.values());
    const articleSettled = await mapWithConcurrency(
      pendingClosures,
      EMOVA_FETCH_CONCURRENCY,
      async (c) => {
        const articleUpcoming = new Map<string, Set<string>>();
        try {
          const artRes = await fetchAllowed(c.url, 6000);
          const artHtml = await artRes.text();
          if (!looksLikeSoftErrorHtml(artHtml)) {
            const $art = load(artHtml);
            const bodyText = cleanText($art('.field--name-body, article, main').text());
            const upcomingMatch = bodyText.match(
              /Las obras seguir[aá]n en[^.]+\./i
            );
            if (upcomingMatch) {
              const segs = upcomingMatch[0].matchAll(
                /([^:;()]+)\((Línea\s+[ABCDEH])\)/gi
              );
              for (const seg of segs) {
                const l = detectSubteLines(seg[2])[0];
                if (!l) continue;
                const list = articleUpcoming.get(l) ?? new Set<string>();
                const parts = seg[1]
                  .replace(/^.*como\s+/i, '')
                  .replace(/^y\s+/i, '')
                  .split(/,|\sy\s|\se\s/i)
                  .map((t) => cleanText(t))
                  .filter(Boolean);
                for (const p of parts) {
                  list.add(normalizeKey(p));
                }
                articleUpcoming.set(l, list);
              }
            }
          }
        } catch {
          // Ignore individual article fetch failure; keep core closure entry
        }
        return { closure: c, articleUpcoming };
      }
    );

    const unreopenedClosures: SbaseRenovationState['unreopenedClosures'] = [];
    for (let i = 0; i < pendingClosures.length; i++) {
      const settled = articleSettled[i];
      const fallbackClosure = pendingClosures[i];
      if (settled && settled.status === 'fulfilled') {
        const { closure, articleUpcoming } = settled.value;
        unreopenedClosures.push({
          stationName: closure.stationName,
          line: closure.line,
          closedDateIso: closure.dateIso,
          articleUrl: closure.url,
          upcomingMentionsByLine: articleUpcoming,
        });
      } else {
        unreopenedClosures.push({
          stationName: fallbackClosure.stationName,
          line: fallbackClosure.line,
          closedDateIso: fallbackClosure.dateIso,
          articleUrl: fallbackClosure.url,
          upcomingMentionsByLine: new Map(),
        });
      }
    }

    const ok = renovOk || newsOk;
    const result: SbaseRenovationState = {
      ok,
      remodeledStationsByLine,
      unreopenedClosures,
    };
    if (ok) {
      sbaseStateCache = { data: result, fetchedAtMs: now };
    }
    return result;
  } catch {
    return (
      sbaseStateCache?.data ?? {
        ok: false,
        remodeledStationsByLine,
        unreopenedClosures: [],
      }
    );
  }
}

export function validateEmovaHomeHtml(html: string): boolean {
  if (looksLikeSoftErrorHtml(html)) return false;
  const $ = load(html);
  const norm = normalizeKey(cleanText($('body').text()));
  const hasBrandOrDomain = norm.includes('emova') || norm.includes('subte') || norm.includes('premetro');
  const hasStructuralMarks =
    html.includes('SR7.JSON') ||
    $('rs-module, .sr7-module, rs-slide, .sr7-slide, a[href*="horarios"], a[href*="mapas"]').length > 0;
  return hasBrandOrDomain && hasStructuralMarks;
}

function extractBalancedJsonObject(src: string, startBraceIdx: number): string | null {
  if (src[startBraceIdx] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startBraceIdx; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return src.slice(startBraceIdx, i + 1);
      }
    }
  }
  return null;
}

export function extractSr7ClosureBanners(html: string): RawBannerCandidate[] {
  const candidates: RawBannerCandidate[] = [];
  const closurePattern =
    /cierre|cerrad|renovaci|interrump|demora|limitad|estaciones cerradas/i;
  const ignorePattern =
    /lanzamiento-app|carga-qr|renovada|museo|copa|sustentabilidad/i;

  const assignMatches = html.matchAll(/SR7\.JSON\[['"][^'"]+['"]\]\s*=\s*\{/g);
  for (const m of assignMatches) {
    const startBrace = (m.index ?? 0) + m[0].length - 1;
    const jsonSlice = extractBalancedJsonObject(html, startBrace);
    if (!jsonSlice) continue;
    try {
      const parsed = JSON.parse(jsonSlice) as {
        slides?: Record<
          string,
          {
            slide?: {
              title?: string;
              publish?: { state?: string };
            };
            layers?: Record<
              string,
              {
                alias?: string;
                runtime?: { hidden?: boolean };
                bg?: { image?: { src?: string } };
                content?: { src?: string };
              }
            >;
          }
        >;
      };

      for (const slideObj of Object.values(parsed.slides ?? {})) {
        if (slideObj.slide?.publish?.state === 'unpublished') continue;
        const slideTitle = cleanText(slideObj.slide?.title ?? '');
        const slideMatchesClosure = closurePattern.test(slideTitle);

        for (const layer of Object.values(slideObj.layers ?? {})) {
          if (layer.runtime?.hidden) continue;
          const layerAlias = cleanText(layer.alias ?? '');
          const rawSrc = layer.bg?.image?.src || layer.content?.src || '';
          if (!rawSrc) continue;

          const imageUrl = safeEmovaUrl(rawSrc, EMOVA_URLS.home);
          if (ignorePattern.test(imageUrl)) continue;

          const aliasMatchesClosure = closurePattern.test(layerAlias);
          const urlMatchesClosure = closurePattern.test(imageUrl);

          if (!slideMatchesClosure && !aliasMatchesClosure && !urlMatchesClosure) {
            continue;
          }
          if (
            layerAlias.toLowerCase().includes('slide bg') &&
            !urlMatchesClosure
          ) {
            continue;
          }

          const filename = imageUrl.split('/').pop() ?? imageUrl;
          const stemKey = normalizeKey(
            filename
              .replace(/-(dk|mob|desktop|mobile)\.(png|jpg|jpeg|webp)$/i, '')
              .replace(/\.(png|jpg|jpeg|webp)$/i, '')
          );
          const isDesktop = /-dk\.|-desktop\./i.test(filename);

          candidates.push({
            imageUrl,
            slideTitle,
            layerAlias,
            stemKey,
            isDesktop,
          });
        }
      }
    } catch {
      // Ignore malformed SR7 JSON blocks
    }
  }

  // Fallback DOM selectors for rendered RevSlider / SR7 / banner-alerta images
  const $ = load(html);
  $(
    'rs-slide img, .sr7-slide img, .banner-alerta img, [class*="alerta"] img, .swiper-slide img'
  ).each((_, img) => {
    const rawSrc =
      $(img).attr('src') ||
      $(img).attr('data-lazyload') ||
      $(img).attr('data-src') ||
      '';
    if (!rawSrc || rawSrc.startsWith('data:')) return;
    const alt = cleanText($(img).attr('alt') || $(img).attr('title') || '');
    const imageUrl = safeEmovaUrl(rawSrc, EMOVA_URLS.home);
    if (ignorePattern.test(imageUrl)) return;
    if (!closurePattern.test(`${alt} ${imageUrl}`)) return;

    const filename = imageUrl.split('/').pop() ?? imageUrl;
    const stemKey = normalizeKey(
      filename
        .replace(/-(dk|mob|desktop|mobile)\.(png|jpg|jpeg|webp)$/i, '')
        .replace(/\.(png|jpg|jpeg|webp)$/i, '')
    );
    const isDesktop = /-dk\.|-desktop\./i.test(filename);

    candidates.push({
      imageUrl,
      slideTitle: alt,
      layerAlias: alt,
      stemKey,
      isDesktop,
    });
  });

  // Deduplicate desktop vs mobile variants of the same banner (prefer desktop)
  const deduped = new Map<string, RawBannerCandidate>();
  for (const c of candidates) {
    const existing = deduped.get(c.stemKey);
    if (!existing || (!existing.isDesktop && c.isDesktop)) {
      deduped.set(c.stemKey, c);
    }
  }
  return Array.from(deduped.values());
}

async function analyzeBannerWithGemini(
  candidate: RawBannerCandidate
): Promise<ParsedBannerIncident[] | null> {
  const cached = geminiBannerCache.get(candidate.imageUrl);
  if (cached) return cached;

  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) return null;

  try {
    const imgRes = await fetchAllowed(candidate.imageUrl, 8000);
    const arrayBuf = await imgRes.arrayBuffer();
    const base64Data = Buffer.from(arrayBuf).toString('base64');
    const contentType =
      imgRes.headers.get('content-type')?.split(';')[0]?.trim() ||
      (candidate.imageUrl.toLowerCase().endsWith('.jpg') ||
      candidate.imageUrl.toLowerCase().endsWith('.jpeg')
        ? 'image/jpeg'
        : 'image/png');

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: contentType,
                data: base64Data,
              },
            },
            {
              text: 'Leé únicamente el texto visible en este banner oficial de EMOVA (Subte de Buenos Aires). Extraé todas las líneas de Subte/Premetro afectadas, los nombres exactos de las estaciones cerradas o con servicio limitado, el motivo (por ejemplo: obras de renovación integral) y el texto literal del aviso. No inventes datos que no figuren en la imagen.',
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            isOperationalAlert: { type: Type.BOOLEAN },
            incidents: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  line: {
                    type: Type.STRING,
                    description: 'Letra de línea: A, B, C, D, E, H o Premetro',
                  },
                  closedStations: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  reason: { type: Type.STRING },
                  verbatimText: { type: Type.STRING },
                  isInterrupted: { type: Type.BOOLEAN },
                },
                required: ['line', 'closedStations', 'reason', 'verbatimText'],
              },
            },
          },
          required: ['isOperationalAlert', 'incidents'],
        },
      },
    });

    const rawText = response.text;
    if (!rawText) return null;

    const parsed = JSON.parse(rawText) as {
      isOperationalAlert?: boolean;
      incidents?: Array<{
        line?: string;
        closedStations?: string[];
        reason?: string;
        verbatimText?: string;
        isInterrupted?: boolean;
      }>;
    };

    if (!parsed.isOperationalAlert || !parsed.incidents?.length) {
      geminiBannerCache.set(candidate.imageUrl, []);
      return [];
    }

    const mapped: ParsedBannerIncident[] = [];
    for (const item of parsed.incidents) {
      const normalizedLine = normalizeRouteIdToSubteLine(item.line);
      if (!normalizedLine) continue;
      const closedList = (item.closedStations ?? [])
        .map((s) => cleanText(s))
        .filter(Boolean);
      const normVerbatim = normalizeKey(
        `${item.reason ?? ''} ${item.verbatimText ?? ''}`
      );
      const isWholeLineInterrupted =
        Boolean(item.isInterrupted) &&
        closedList.length === 0 &&
        !/\b(cerrad|no se detiene|limitad|entre estaciones)\b/.test(normVerbatim);

      mapped.push({
        line: normalizedLine,
        closedStationNames: closedList,
        reason: cleanText(item.reason ?? 'obras de renovación integral'),
        verbatimText: cleanText(item.verbatimText ?? ''),
        severity: isWholeLineInterrupted ? 'urgente' : 'precaucion',
      });
    }

    geminiBannerCache.set(candidate.imageUrl, mapped);
    return mapped;
  } catch {
    return null;
  }
}

function buildDeterministicBannerIncidents(
  candidate: RawBannerCandidate,
  stations: SubteStation[],
  sbaseState: SbaseRenovationState
): ParsedBannerIncident[] {
  const filenameSlug = (candidate.imageUrl.split('/').pop() ?? '')
    .replace(/\.(png|jpg|jpeg|webp)$/i, '')
    .replace(/[-_]+/g, ' ');
  const combinedHint = `${candidate.slideTitle} ${candidate.layerAlias} ${filenameSlug}`;
  const detectedLines = detectSubteLines(combinedHint);
  const preferredLine = detectedLines[0];

  // Try unambiguous station detection first, then allow ambiguous names (e.g. Independencia, Uruguay)
  let bannerStation = detectMentionedStation(
    combinedHint,
    stations,
    preferredLine,
    false
  );
  let inferredLine = preferredLine;

  if (!bannerStation) {
    const ambiguousMatches: SubteStation[] = [];
    const normHint = normalizeKey(combinedHint);
    for (const st of stations) {
      const parts = st.name
        .split(/\s*-\s*/)
        .map((p) => normalizeKey(p))
        .filter((p) => p.length >= 4);
      if (parts.some((p) => normHint.includes(p))) {
        ambiguousMatches.push(st);
      }
    }

    if (ambiguousMatches.length === 1) {
      bannerStation = ambiguousMatches[0];
      inferredLine = inferredLine ?? bannerStation.line;
    } else if (ambiguousMatches.length > 1) {
      // Disambiguate using SBASE active unreopened closures or upcoming renovation mentions
      const scored = ambiguousMatches.map((st) => {
        const hasOpenClosureOnSameLine = sbaseState.unreopenedClosures.some(
          (c) => c.line === st.line
        );
        const mentionedInUpcoming = sbaseState.unreopenedClosures.some((c) => {
          const set = c.upcomingMentionsByLine.get(st.line);
          return set
            ? Array.from(set).some((u) => normalizeKey(st.name).includes(u))
            : false;
        });
        return {
          station: st,
          score:
            (hasOpenClosureOnSameLine ? 2 : 0) + (mentionedInUpcoming ? 4 : 0),
        };
      });
      scored.sort((a, b) => b.score - a.score);
      if (scored[0] && scored[0].score > 0) {
        bannerStation = scored[0].station;
        inferredLine = inferredLine ?? bannerStation.line;
      } else {
        bannerStation = ambiguousMatches[0];
        inferredLine = inferredLine ?? bannerStation.line;
      }
    }
  }

  const targetLine = inferredLine ?? bannerStation?.line;
  if (!targetLine) return [];

  const stationSet = new Set<string>();
  if (bannerStation) {
    stationSet.add(bannerStation.name);
  }

  // Pair any active unreopened SBASE closure on the same line (e.g. Lavalle on Línea C)
  for (const sbaseClosure of sbaseState.unreopenedClosures) {
    if (sbaseClosure.line === targetLine) {
      stationSet.add(sbaseClosure.stationName);
    }
  }

  const stationNames = Array.from(stationSet);
  const reason = /renovaci|obra/i.test(combinedHint)
    ? 'obras de renovación integral'
    : 'tareas operativas en la línea';

  const verbatimText =
    stationNames.length > 0
      ? `Línea ${targetLine} - ${formatListEs(stationNames)} cerradas por ${reason}.`
      : `Línea ${targetLine} con estaciones cerradas por ${reason}.`;

  return [
    {
      line: targetLine,
      closedStationNames: stationNames,
      reason,
      verbatimText,
      severity: 'precaucion',
    },
  ];
}

async function loadEmovaHomepageIncidents(
  stations: SubteStation[],
  force = false
): Promise<EmovaBannerLoadResult> {
  const now = Date.now();
  if (
    !force &&
    bannerLoadCache &&
    now - bannerLoadCache.fetchedAtMs < CACHE_TTL.bannersMs
  ) {
    return bannerLoadCache.result;
  }

  const checkedAt = new Date().toISOString();

  const [homeResult, sbaseResult] = await Promise.allSettled([
    fetchAllowed(EMOVA_URLS.home, 8000).then((r) => r.text()),
    loadSbaseRenovationState(stations, force),
  ]);

  const sbaseState: SbaseRenovationState =
    sbaseResult.status === 'fulfilled'
      ? sbaseResult.value
      : { ok: false, remodeledStationsByLine: new Map(), unreopenedClosures: [] };

  const incidentsByLine = new Map<string, ActiveSubteIncident>();
  let usedGeminiVision = false;

  if (
    homeResult.status === 'fulfilled' &&
    validateEmovaHomeHtml(homeResult.value)
  ) {
    try {
      const candidates = extractSr7ClosureBanners(homeResult.value);

      const analyzedResults = await mapWithConcurrency(
        candidates,
        EMOVA_FETCH_CONCURRENCY,
        async (candidate) => {
          const geminiParsed = await analyzeBannerWithGemini(candidate);
          if (geminiParsed !== null) {
            return { parsedList: geminiParsed, fromVision: true };
          }
          return {
            parsedList: buildDeterministicBannerIncidents(
              candidate,
              stations,
              sbaseState
            ),
            fromVision: false,
          };
        }
      );

      for (let idx = 0; idx < candidates.length; idx++) {
        const candidate = candidates[idx];
        const settled = analyzedResults[idx];
        let parsedList: ParsedBannerIncident[];
        if (settled && settled.status === 'fulfilled') {
          parsedList = settled.value.parsedList;
          if (settled.value.fromVision) usedGeminiVision = true;
        } else {
          parsedList = buildDeterministicBannerIncidents(
            candidate,
            stations,
            sbaseState
          );
        }

        for (const parsed of parsedList) {
          const matchedStations: SubteStation[] = [];
          for (const name of parsed.closedStationNames) {
            const st = findStationByName(name, stations, parsed.line);
            if (st && !matchedStations.some((m) => m.id === st.id)) {
              matchedStations.push(st);
            }
          }

          const lineLabel =
            parsed.line === 'Premetro' ? 'Premetro' : `Línea ${parsed.line}`;
          const stationNamesList =
            matchedStations.length > 0
              ? matchedStations.map((s) => s.name)
              : parsed.closedStationNames;
          const stationsClause =
            stationNamesList.length > 0
              ? `${formatListEs(stationNamesList)} ${
                  stationNamesList.length === 1 ? 'cerrada' : 'cerradas'
                }`
              : 'estaciones cerradas';

          const title = `${lineLabel} · ${stationsClause} por ${parsed.reason}`;
          const description = parsed.verbatimText
            ? `Aviso oficial vigente en emova.com.ar: "${parsed.verbatimText}". Los trenes de ${lineLabel} (${
                LINE_DESCRIPTIONS[parsed.line] ?? 'Red de Subte'
              }) no se detienen en ${
                stationNamesList.length > 0
                  ? formatListEs(stationNamesList)
                  : 'las estaciones afectadas'
              } hasta finalizar los trabajos de SBASE.`
            : `Aviso oficial vigente en emova.com.ar: ${lineLabel} con ${stationsClause} por ${parsed.reason}.`;

          const existing = incidentsByLine.get(parsed.line);
          if (!existing) {
            incidentsByLine.set(parsed.line, {
              id: `emova-banner-${parsed.line.toLowerCase()}`,
              line: parsed.line,
              title,
              description,
              severity: parsed.severity,
              closedStations: matchedStations,
              publishedAt: checkedAt,
              publishedLabel: 'Aviso vigente hoy en emova.com.ar',
              validityLabel: 'Estaciones cerradas por obras (EMOVA / SBASE)',
              sourceName: 'EMOVA · Aviso oficial en portada / SBASE',
              sourceUrl: EMOVA_URLS.home,
              viaBannerOrSbase: true,
            });
          } else {
            for (const st of matchedStations) {
              if (!existing.closedStations.some((m) => m.id === st.id)) {
                existing.closedStations.push(st);
              }
            }
          }
        }
      }

      const result: EmovaBannerLoadResult = {
        ok: true,
        incidents: Array.from(incidentsByLine.values()),
        lastCheckedAt: checkedAt,
        lastSuccessAt: checkedAt,
        usedGeminiVision,
      };

      bannerLoadCache = { result, fetchedAtMs: now };
      return result;
    } catch {
      // Fall through to SBASE-only preservation or failure result
    }
  }

  // EMOVA homepage failed or returned invalid structure: preserve verified unreopened SBASE closures if available
  if (sbaseState.unreopenedClosures.length > 0) {
    const closuresByLine = new Map<string, typeof sbaseState.unreopenedClosures>();
    for (const c of sbaseState.unreopenedClosures) {
      const list = closuresByLine.get(c.line) ?? [];
      list.push(c);
      closuresByLine.set(c.line, list);
    }
    for (const [line, closures] of closuresByLine.entries()) {
      const matchedStations: SubteStation[] = [];
      for (const c of closures) {
        const st = findStationByName(c.stationName, stations, line);
        if (st && !matchedStations.some((m) => m.id === st.id)) {
          matchedStations.push(st);
        }
      }
      const stationNames =
        matchedStations.length > 0
          ? matchedStations.map((s) => s.name)
          : closures.map((c) => c.stationName);
      const lineLabel = line === 'Premetro' ? 'Premetro' : `Línea ${line}`;
      const stationsClause = `${formatListEs(stationNames)} ${
        stationNames.length === 1 ? 'cerrada' : 'cerradas'
      }`;
      incidentsByLine.set(line, {
        id: `sbase-closure-${line.toLowerCase()}`,
        line,
        title: `${lineLabel} · ${stationsClause} por obras de renovación`,
        description: `Cierre informado por SBASE / Buenos Aires Ciudad (${
          LINE_DESCRIPTIONS[line] ?? lineLabel
        }): ${formatListEs(stationNames)} sin detención por trabajos de renovación integral.`,
        severity: 'precaucion',
        closedStations: matchedStations,
        publishedAt: closures[0]?.closedDateIso ?? checkedAt,
        publishedLabel: 'Comunicado oficial SBASE (sin respuesta válida de portada EMOVA)',
        validityLabel: 'Estaciones cerradas por obras (SBASE)',
        sourceName: 'Subte / SBASE · Buenos Aires Ciudad',
        sourceUrl: closures[0]?.articleUrl ?? EMOVA_URLS.gcbaSubteNoticias,
        viaBannerOrSbase: true,
      });
    }

    return {
      ok: false,
      incidents: Array.from(incidentsByLine.values()),
      lastCheckedAt: checkedAt,
      lastSuccessAt: bannerLoadCache?.result.lastSuccessAt ?? null,
      usedGeminiVision: false,
    };
  }

  return {
    ok: false,
    incidents: [],
    lastCheckedAt: checkedAt,
    lastSuccessAt: bannerLoadCache?.result.lastSuccessAt ?? null,
    usedGeminiVision: false,
  };
}

function pickSpanishTranslation(
  list: GtfsTranslation[] | undefined
): string {
  if (!list || list.length === 0) return '';
  const es = list.find((t) =>
    (t.language ?? '').toLowerCase().startsWith('es')
  );
  return cleanText((es ?? list[0])?.text ?? '');
}

function mapGtfsSeverity(
  effect: string | undefined,
  severityLevel: string | undefined,
  text: string
): AlertSeverity {
  const normText = normalizeKey(text);
  const eff = (effect ?? '').toUpperCase();
  const sev = (severityLevel ?? '').toUpperCase();

  const hasPartialIndicator =
    /\b(limitad[oa]s?|entre\s+estaciones|no\s+se\s+detienen?|sin\s+detencion|estacion(?:es)?\s+cerrad[ao]s?|demoras?|frecuencia\s+reducida|parcial|interrumpid[oa]\s+entre|circula\s+entre)\b/.test(
      normText
    );
  const hasTotalIndicator =
    /\b(interrupcion\s+total|sin\s+servicio\s+en\s+toda|toda\s+la\s+linea|servicio\s+suspendido\s+en\s+toda|no\s+presta\s+servicio)\b/.test(
      normText
    );

  if (hasTotalIndicator) {
    return 'urgente';
  }

  if (hasPartialIndicator) {
    return 'precaucion';
  }

  if (
    eff === 'NO_SERVICE' ||
    sev === 'SEVERE' ||
    /\b(interrump|sin servicio|servicio suspendido)\b/.test(normText)
  ) {
    return 'urgente';
  }
  if (
    eff === 'REDUCED_SERVICE' ||
    eff === 'SIGNIFICANT_DELAYS' ||
    eff === 'MODIFIED_SERVICE' ||
    eff === 'DETOUR' ||
    eff === 'STOP_MOVED' ||
    sev === 'WARNING' ||
    /\b(demora|limitad|cerrad|no se detiene|alterad)\b/.test(normText)
  ) {
    return 'precaucion';
  }
  if (/\b(normal|restablecid|reanudad|reabre)\b/.test(normText)) {
    return 'resuelto';
  }
  return 'informativo';
}

async function fetchGcbaServiceAlerts(
  stations: SubteStation[],
  force = false
): Promise<LiveAlertsResult> {
  const clientId = (process.env.GCBA_TRANSPORTE_CLIENT_ID ?? '').trim();
  const clientSecret = (process.env.GCBA_TRANSPORTE_CLIENT_SECRET ?? '').trim();
  const checkedAt = new Date().toISOString();

  if (!clientId || !clientSecret) {
    return {
      mode: 'unconfigured',
      alerts: [],
      lastCheckedAt: checkedAt,
      lastSuccessAt: null,
      feedTimeLabel: null,
      note: 'Faltan credenciales GCBA_TRANSPORTE_CLIENT_ID y GCBA_TRANSPORTE_CLIENT_SECRET en el entorno del servidor para consultar demoras minuto a minuto vía API Transporte GCBA.',
    };
  }

  const now = Date.now();
  if (
    !force &&
    liveAlertsCache &&
    now - liveAlertsCache.fetchedAtMs < CACHE_TTL.liveAlertsMs
  ) {
    return liveAlertsCache.result;
  }

  try {
    const endpoint = new URL(EMOVA_URLS.gcbaServiceAlerts);
    endpoint.searchParams.set('json', '1');
    endpoint.searchParams.set('client_id', clientId);
    endpoint.searchParams.set('client_secret', clientSecret);

    const res = await fetchAllowed(endpoint.toString(), 8000);
    const payload = (await res.json()) as GtfsServiceAlertsPayload;

    const headerTsSec = Number(payload.header?.timestamp);
    const timestampIso =
      Number.isFinite(headerTsSec) && headerTsSec > 0
        ? new Date(headerTsSec * 1000).toISOString()
        : checkedAt;
    const feedTimeLabel = formatTimeAr(timestampIso) || formatTimeAr(checkedAt);
    const nowSec = Math.floor(Date.now() / 1000);

    const alerts: ParsedGtfsAlert[] = [];

    for (const entity of payload.entity ?? []) {
      if (entity.is_deleted || !entity.alert) continue;
      const alert = entity.alert;

      const periods = alert.active_period ?? [];
      if (periods.length > 0) {
        const isActiveNow = periods.some((p) => {
          const startOk = !p.start || p.start <= nowSec + 300;
          const endOk = !p.end || p.end >= nowSec - 60;
          return startOk && endOk;
        });
        if (!isActiveNow) continue;
      }

      const headerTitle = pickSpanishTranslation(alert.header_text?.translation);
      const bodyDesc = pickSpanishTranslation(alert.description_text?.translation);
      if (!headerTitle && !bodyDesc) continue;

      const combinedText = `${headerTitle} ${bodyDesc}`;
      const lineSet = new Set<string>();

      for (const ie of alert.informed_entity ?? []) {
        const line = normalizeRouteIdToSubteLine(
          ie.route_id ?? ie.trip?.route_id
        );
        if (line) lineSet.add(line);
      }

      const textLines = detectSubteLines(combinedText);
      for (const l of textLines) lineSet.add(l);

      const lines = Array.from(lineSet);
      const stopStation = detectMentionedStation(
        combinedText,
        stations,
        lines[0],
        true
      );
      if (stopStation && !lineSet.has(stopStation.line)) {
        lineSet.add(stopStation.line);
      }

      const rawUrl = pickSpanishTranslation(alert.url?.translation);

      alerts.push({
        id: entity.id || `gtfs-${alerts.length}`,
        lines: Array.from(lineSet),
        title: headerTitle || `Estado del Subte (${Array.from(lineSet).join(', ') || 'Red'})`,
        description:
          bodyDesc ||
          headerTitle ||
          'Alerta operativa informada por la API oficial de Transporte del GCBA.',
        severity: mapGtfsSeverity(alert.effect, alert.severity_level, combinedText),
        mentionedStation: stopStation,
        url: safeEmovaUrl(rawUrl, EMOVA_URLS.home),
        timestampIso,
        timestampLabel: `En vivo GCBA · ${feedTimeLabel} hs`,
      });
    }

    const result: LiveAlertsResult = {
      mode: 'ok',
      alerts,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      feedTimeLabel,
      note:
        alerts.length > 0
          ? `API oficial GCBA Transporte consultada en vivo (${feedTimeLabel} hs): ${alerts.length} alertas activas hoy.`
          : `API oficial GCBA Transporte consultada en vivo (${feedTimeLabel} hs): sin alertas de interrupción ni demoras en tiempo real.`,
    };

    liveAlertsCache = { result, fetchedAtMs: now };
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    return {
      mode: 'error',
      alerts: [],
      lastCheckedAt: checkedAt,
      lastSuccessAt: liveAlertsCache?.result.lastSuccessAt ?? null,
      feedTimeLabel: null,
      note: `No se pudo consultar la API oficial de Transporte GCBA (${msg}).`,
    };
  }
}

async function loadRecentSubteNewsWithin7Days(
  stations: SubteStation[],
  force = false
): Promise<{
  items: RawSubteNewsItem[];
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  emovaOk: boolean;
  gcbaOk: boolean;
}> {
  const now = Date.now();
  if (!force && newsCache && now - newsCache.fetchedAtMs < CACHE_TTL.newsMs) {
    return {
      items: newsCache.data,
      lastCheckedAt: newsCache.lastCheckedAt,
      lastSuccessAt: newsCache.lastSuccessAt,
      emovaOk: newsCache.emovaOk,
      gcbaOk: newsCache.gcbaOk,
    };
  }

  const checkedAt = new Date().toISOString();
  const collected: RawSubteNewsItem[] = [];

  const [emovaFeedResult, gcbaNewsResult] = await Promise.allSettled([
    fetchAllowed(EMOVA_URLS.rssFeed, 8000).then((r) => r.text()),
    fetchAllowed(EMOVA_URLS.gcbaSubteNoticias, 8000).then((r) => r.text()),
  ]);

  let emovaOk = false;
  let gcbaOk = false;

  if (emovaFeedResult.status === 'fulfilled') {
    try {
      const rssText = emovaFeedResult.value;
      const isValidRss =
        /<(rss|feed|channel)\b/i.test(rssText) &&
        !looksLikeSoftErrorHtml(rssText);
      if (!isValidRss) {
        throw new Error('Respuesta RSS inválida o HTML de error');
      }
      emovaOk = true;
      const $rss = load(rssText, { xmlMode: true });
      $rss('item, entry').each((idx, el) => {
        if (idx >= 10) return;
        const title = cleanText($rss(el).find('title').first().text());
        const rawLink = cleanText(
          $rss(el).find('link').first().text() ||
            $rss(el).find('link').first().attr('href') ||
            ''
        );
        const pubDateRaw = cleanText(
          $rss(el).find('pubDate, published, updated').first().text()
        );
        const parsedMs = Date.parse(pubDateRaw);
        if (!title || !rawLink || Number.isNaN(parsedMs)) return;

        const isoDate = new Date(parsedMs).toISOString();
        const ageDays = getAgeDays(isoDate);
        if (ageDays === null || ageDays < -1 || ageDays > MAX_NEWS_AGE_DAYS) {
          return;
        }

        const encodedHtml =
          $rss(el).find('content\\:encoded').text() ||
          $rss(el).find('description, summary, content').text();
        const $body = load(encodedHtml || '');
        $body('style, script').remove();
        const bodyParas = $body('p')
          .map((_, p) => cleanText($body(p).text()))
          .get()
          .filter((t) => t.length > 30);
        const description =
          bodyParas.slice(0, 2).join(' ').slice(0, 320) ||
          cleanText($body.text()).slice(0, 280) ||
          'Comunicado oficial publicado en emova.com.ar.';

        const combined = `${title} ${description}`;
        const mentionedLines = detectSubteLines(combined);
        const mentionedStation = detectMentionedStation(
          combined,
          stations,
          mentionedLines[0]
        );
        if (mentionedStation && !mentionedLines.includes(mentionedStation.line)) {
          mentionedLines.push(mentionedStation.line);
        }

        collected.push({
          id: `emova-rss-${idx}-${Buffer.from(title).toString('base64url').slice(0, 8)}`,
          title,
          description,
          publishedAt: isoDate,
          publishedLabel: formatDateEs(isoDate),
          sourceUrl: safeEmovaUrl(rawLink, EMOVA_URLS.home),
          sourceName: 'EMOVA · Novedades oficiales',
          mentionedLines,
          mentionedStation,
          severity: 'informativo',
          freshness: ageDays <= 3 ? 'vigente' : 'reciente',
        });
      });
    } catch (err) {
      emovaOk = false;
      console.warn('[emova] Error procesando RSS de EMOVA:', err);
    }
  }

  if (gcbaNewsResult.status === 'fulfilled') {
    try {
      if (!validateGcbaSubteNewsHtml(gcbaNewsResult.value)) {
        throw new Error('Estructura HTML inesperada en noticias GCBA Subte');
      }
      gcbaOk = true;
      const $gcba = load(gcbaNewsResult.value);
      $gcba('a[href*="/noticias/"], article a[href], .card a[href]').each(
        (idx, el) => {
          if (idx >= 15) return;
          const $el = $gcba(el);
          const href = $el.attr('href');
          const $container = $el.closest('article, .card, .views-row');
          const $scope = $container.length > 0 ? $container : $el;
          const title = cleanText(
            $scope.find('.card-title, h2, h3, h4, .title').first().text() ||
              $el.text()
          );
          const summary = cleanText(
            $scope.find('.card-text, p, .summary, .lead').first().text()
          );
          const isoDate = extractNewsDateIso($scope, $scope.text());
          if (!href || !title || !isoDate) return;

          const ageDays = getAgeDays(isoDate);
          if (ageDays === null || ageDays < -1 || ageDays > MAX_NEWS_AGE_DAYS) {
            return;
          }

          const combined = `${title} ${summary}`;
          const mentionedLines = detectSubteLines(combined);
          const mentionedStation = detectMentionedStation(
            combined,
            stations,
            mentionedLines[0]
          );
          if (mentionedStation && !mentionedLines.includes(mentionedStation.line)) {
            mentionedLines.push(mentionedStation.line);
          }

          const norm = normalizeKey(combined);
          const isTotalSubteCut =
            /\b(interrupcion\s+total|sin\s+servicio\s+en\s+toda|servicio\s+suspendido\s+en\s+toda)\b/.test(
              norm
            ) && !/\b(cierra|cerrad|limitad|entre)\b/.test(norm);
          const severity: AlertSeverity = isTotalSubteCut
            ? 'urgente'
            : norm.includes('cierra') ||
              norm.includes('cerrad') ||
              norm.includes('interrump') ||
              norm.includes('limitad') ||
              norm.includes('demora')
            ? 'precaucion'
            : norm.includes('reabre') || norm.includes('restablec')
            ? 'resuelto'
            : 'informativo';

          const cleanUrl = safeEmovaUrl(href, EMOVA_URLS.gcbaSubteNoticias);
          if (collected.some((c) => c.sourceUrl === cleanUrl && c.title === title)) {
            return;
          }

          collected.push({
            id: `sbase-news-${idx}-${Buffer.from(title).toString('base64url').slice(0, 8)}`,
            title,
            description:
              summary ||
              'Novedad oficial de la red de Subte publicada por Subterráneos de Buenos Aires / GCBA.',
            publishedAt: isoDate,
            publishedLabel: formatDateEs(isoDate),
            sourceUrl: cleanUrl,
            sourceName: 'Subte / SBASE · Buenos Aires Ciudad',
            mentionedLines,
            mentionedStation,
            severity,
            freshness: ageDays <= 3 ? 'vigente' : 'reciente',
          });
        }
      );
    } catch (err) {
      gcbaOk = false;
      console.warn('[emova] Error procesando noticias GCBA Subte:', err);
    }
  }

  collected.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));

  const lastSuccessAt =
    emovaOk || gcbaOk ? checkedAt : newsCache?.lastSuccessAt ?? null;

  if (emovaOk || gcbaOk) {
    newsCache = {
      data: collected,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt,
      emovaOk,
      gcbaOk,
    };
  }

  return {
    items: collected,
    lastCheckedAt: checkedAt,
    lastSuccessAt,
    emovaOk,
    gcbaOk,
  };
}

export async function queryEmovaForLocation(
  location: ResolvedLocation,
  applicableSubteLines: string[],
  connectingSubteLines: string[],
  force = false
): Promise<EmovaQueryResult> {
  let stations: SubteStation[] = [];
  try {
    stations = await loadSubteStations(force);
  } catch (err) {
    console.warn('[emova] Fallo cargando estaciones de Subte:', err);
    stations = stationsCache?.data ?? [];
  }

  const fallbackCheckedAt = new Date().toISOString();
  const [schedulesSettled, liveAlertsSettled, bannerSettled, recentNewsSettled] =
    await Promise.allSettled([
      loadEmovaSchedules(force),
      fetchGcbaServiceAlerts(stations, force),
      loadEmovaHomepageIncidents(stations, force),
      loadRecentSubteNewsWithin7Days(stations, force),
    ]);

  const schedulesRes: EmovaSchedulesLoadResult =
    schedulesSettled.status === 'fulfilled'
      ? schedulesSettled.value
      : {
          ok: false,
          schedules: schedulesCache?.data ?? [],
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: schedulesCache?.lastSuccessAt ?? null,
        };
  const schedules: LineScheduleInfo[] = schedulesRes.schedules;
  const schedulesOk = schedulesRes.ok;

  const liveAlertsRes: LiveAlertsResult =
    liveAlertsSettled.status === 'fulfilled'
      ? liveAlertsSettled.value
      : {
          mode: 'error',
          alerts: [],
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: liveAlertsCache?.result.lastSuccessAt ?? null,
          feedTimeLabel: null,
          note: 'No se pudo consultar la API oficial de Transporte GCBA.',
        };

  const bannerRes: EmovaBannerLoadResult =
    bannerSettled.status === 'fulfilled'
      ? bannerSettled.value
      : {
          ok: false,
          incidents: [],
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: bannerLoadCache?.result.lastSuccessAt ?? null,
          usedGeminiVision: false,
        };

  const recentNewsRes =
    recentNewsSettled.status === 'fulfilled'
      ? recentNewsSettled.value
      : {
          items: [] as RawSubteNewsItem[],
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: newsCache?.lastSuccessAt ?? null,
          emovaOk: false,
          gcbaOk: false,
        };

  const stationsWithDist = stations
    .map((st) => ({
      station: st,
      distKm: haversineKm(location.coordinates, st.coordinates),
    }))
    .sort((a, b) => a.distKm - b.distKm);

  const nearbyRadiusStations = stationsWithDist.filter((s) => s.distKm <= 2.2);
  const allowedLineSet = new Set(applicableSubteLines);

  // Direct Comuna lines + any line with a station within 1.8 km
  const effectiveLinesSet = new Set<string>(applicableSubteLines);
  for (const s of stationsWithDist) {
    if (s.distKm <= 1.8) {
      effectiveLinesSet.add(s.station.line);
    }
  }

  const coveredLines = Array.from(effectiveLinesSet).sort(
    (a, b) => LINE_ORDER.indexOf(a) - LINE_ORDER.indexOf(b)
  );

  // Transfer (combinación) lines that connect with coveredLines but are not already in coveredLines
  const transferLineSet = new Set<string>(connectingSubteLines);
  for (const line of coveredLines) {
    for (const neighbor of SUBTE_TRANSFER_GRAPH[line] ?? []) {
      if (!effectiveLinesSet.has(neighbor)) {
        transferLineSet.add(neighbor);
      }
    }
  }
  const transferOnlyLines = Array.from(transferLineSet)
    .filter((l) => !effectiveLinesSet.has(l))
    .sort((a, b) => LINE_ORDER.indexOf(a) - LINE_ORDER.indexOf(b));

  // Nearest Subte stations for Map & Directory
  const selectedStations = (
    nearbyRadiusStations.length >= 3
      ? nearbyRadiusStations
      : stationsWithDist.filter(
          (s) => allowedLineSet.has(s.station.line) || s.distKm <= 3.5
        )
  ).slice(0, 10);

  const places: DirectoryPlace[] = selectedStations.map(({ station, distKm }) => ({
    id: station.id,
    name: `Estación ${station.name} (Subte ${station.line})`,
    category: 'transporte',
    subcategory:
      station.line === 'Premetro' ? 'Premetro · EMOVA' : `Subte · Línea ${station.line}`,
    description: `${
      station.line === 'Premetro' ? 'Premetro' : `Línea ${station.line}`
    } (${LINE_DESCRIPTIONS[station.line] ?? 'Red de Subte'}) · A ~${distKm.toFixed(
      1
    )} km del centro de ${location.localidadName}.`,
    addressLabel: `${location.localidadName} / ${location.partidoName}`,
    localidadName: location.localidadName,
    partidoName: location.partidoName,
    coordinates: station.coordinates,
    verificationTier: 'official',
    sourceName: 'EMOVA / SBASE (Datos Abiertos CABA)',
    sourceUrl: EMOVA_URLS.mapas,
    verifiedAt: 'Red oficial de Subte CABA',
    lastCheckedAt: liveAlertsRes.lastCheckedAt,
  }));

  const nearestByLine = new Map<string, { station: SubteStation; distKm: number }>();
  for (const item of stationsWithDist) {
    if (!nearestByLine.has(item.station.line)) {
      nearestByLine.set(item.station.line, item);
    }
  }

  const scheduleByLine = new Map<string, LineScheduleInfo>();
  for (const sc of schedules) {
    scheduleByLine.set(sc.line, sc);
  }

  // Consolidate ALL active incidents per line from:
  // (1) EMOVA homepage active closure banners + SBASE cross-check
  // (2) GCBA API Transporte live alerts (when configured & active)
  // (3) 7-day operational news with cierre/interrupción
  const incidentsByLine = new Map<string, ActiveSubteIncident[]>();
  const pushIncident = (line: string, inc: ActiveSubteIncident) => {
    const list = incidentsByLine.get(line) ?? [];
    list.push(inc);
    incidentsByLine.set(line, list);
  };

  for (const bannerInc of bannerRes.incidents) {
    pushIncident(bannerInc.line, bannerInc);
  }

  if (liveAlertsRes.mode === 'ok') {
    for (const al of liveAlertsRes.alerts) {
      if (al.severity === 'resuelto') continue;
      const targetLines = al.lines.length > 0 ? al.lines : coveredLines;
      for (const line of targetLines) {
        const lineLabel = line === 'Premetro' ? 'Premetro' : `Línea ${line}`;
        const existingForLine = incidentsByLine.get(line) ?? [];
        const normAlertText = normalizeKey(`${al.title} ${al.description}`);
        const duplicatesBanner = existingForLine.some(
          (ex) =>
            ex.viaBannerOrSbase &&
            ex.closedStations.some((st) =>
              normAlertText.includes(normalizeKey(st.name))
            )
        );
        if (duplicatesBanner) continue;

        pushIncident(line, {
          id: `gcba-live-${line.toLowerCase()}-${al.id}`,
          line,
          title: al.title.toLowerCase().includes(line.toLowerCase())
            ? al.title
            : `Subte ${lineLabel}: ${al.title}`,
          description: al.description,
          severity: al.severity,
          closedStations: al.mentionedStation ? [al.mentionedStation] : [],
          publishedAt: al.timestampIso,
          publishedLabel: al.timestampLabel,
          validityLabel: 'Estado operativo informado hoy en tiempo real',
          sourceName: 'GCBA API Transporte / EMOVA · En vivo',
          sourceUrl: al.url,
          viaBannerOrSbase: false,
        });
      }
    }
  }

  for (const news of recentNewsRes.items) {
    if (news.severity !== 'urgente' && news.severity !== 'precaucion') continue;
    for (const line of news.mentionedLines) {
      const existingForLine = incidentsByLine.get(line) ?? [];
      const normNews = normalizeKey(`${news.title} ${news.description}`);
      const duplicatesBanner = existingForLine.some(
        (ex) =>
          ex.viaBannerOrSbase &&
          ex.closedStations.some((st) => normNews.includes(normalizeKey(st.name)))
      );
      if (duplicatesBanner) continue;

      pushIncident(line, {
        id: `news-incident-${line.toLowerCase()}-${news.id}`,
        line,
        title: news.title,
        description: news.description,
        severity: news.severity,
        closedStations: news.mentionedStation ? [news.mentionedStation] : [],
        publishedAt: news.publishedAt,
        publishedLabel: news.publishedLabel,
        validityLabel: 'Aviso operativo reciente (≤ 7 días)',
        sourceName: news.sourceName,
        sourceUrl: news.sourceUrl,
        viaBannerOrSbase: false,
      });
    }
  }

  const affectedLines = new Set<string>(incidentsByLine.keys());
  const publications: CivicPublication[] = [];
  const emittedIncidentIds = new Set<string>();

  // 1. Direct Comuna / nearby lines:
  //    - If line is in affectedLines: emit priority precaucion/urgente card(s) and SUPPRESS normal/schedule card!
  //    - If line is NOT in affectedLines: emit normal (if GCBA live OK) or schedules card.
  for (const line of coveredLines) {
    const lineLabel = line === 'Premetro' ? 'Premetro' : `Línea ${line}`;
    const nearest = nearestByLine.get(line);
    const isClose = nearest ? nearest.distKm <= 2.2 : false;
    const sched = scheduleByLine.get(line);

    const scheduleDetail = sched
      ? `Frecuencia oficial EMOVA: hábil ${sched.freqWeekdays} · sáb. ${sched.freqSaturday} · dom. ${sched.freqSunday}. Últimos trenes L-V: ${sched.lastTrainWeekdays}.`
      : '';

    const nearestDetail = nearest
      ? `Estación más cercana: ${nearest.station.name} (~${nearest.distKm.toFixed(
          1
        )} km de ${location.localidadName}).`
      : '';

    if (affectedLines.has(line)) {
      for (const inc of incidentsByLine.get(line) ?? []) {
        emittedIncidentIds.add(inc.id);
        const closedSorted = [...inc.closedStations].sort(
          (a, b) =>
            haversineKm(location.coordinates, a.coordinates) -
            haversineKm(location.coordinates, b.coordinates)
        );
        const targetStation = closedSorted[0] ?? nearest?.station ?? null;
        const targetIsLocal =
          (nearest !== undefined && nearest.distKm <= 2.2) ||
          (targetStation !== null &&
            haversineKm(location.coordinates, targetStation.coordinates) <= 2.5);

        publications.push({
          id: `${inc.id}-direct`,
          title: inc.title,
          description: [inc.description, scheduleDetail, nearestDetail]
            .filter(Boolean)
            .join(' '),
          category: 'transporte',
          severity: inc.severity,
          verificationTier: 'official',
          geographicScope: targetIsLocal ? 'local_specific' : 'corridor_regional',
          locationLabel: targetStation
            ? `Estación ${targetStation.name} (${lineLabel}) · ${location.localidadName}`
            : `${lineLabel} · ${location.partidoName}`,
          coordinates: targetStation?.coordinates,
          coordinateSource: targetStation
            ? `Estación ${targetStation.name} (SBASE / Datos Abiertos CABA)`
            : undefined,
          publishedAt: inc.publishedAt,
          publishedLabel: inc.publishedLabel,
          lastCheckedAt: bannerRes.lastCheckedAt,
          freshness: 'vigente',
          validityLabel: inc.validityLabel,
          sourceId: 'emova-subte',
          sourceName: inc.sourceName,
          sourceUrl: inc.sourceUrl,
        });
      }
      // Strictly suppress any "servicio normal" or "horarios vigentes" card for this affected line
      continue;
    }

    if (liveAlertsRes.mode === 'ok') {
      publications.push({
        id: `gcba-subte-normal-${line.toLowerCase()}-${normalizeKey(
          location.partidoName
        ).replace(/\s+/g, '-')}`,
        title:
          line === 'Premetro'
            ? 'Premetro: servicio normal hoy'
            : `Subte ${lineLabel}: servicio normal hoy`,
        description: [
          `La consulta en vivo de hoy (${
            liveAlertsRes.feedTimeLabel ?? 'reciente'
          } hs) en la API oficial de Transporte del GCBA y EMOVA no registra demoras, cierres ni interrupciones en ${lineLabel} (${
            LINE_DESCRIPTIONS[line] ?? 'Red de Subte'
          }).`,
          scheduleDetail,
          nearestDetail,
        ]
          .filter(Boolean)
          .join(' '),
        category: 'transporte',
        severity: 'resuelto',
        verificationTier: 'official',
        geographicScope: isClose ? 'local_specific' : 'corridor_regional',
        locationLabel: nearest
          ? `Estación ${nearest.station.name} (${lineLabel}) · ${location.localidadName}`
          : `${lineLabel} · ${location.partidoName}`,
        coordinates: isClose ? nearest?.station.coordinates : undefined,
        coordinateSource: isClose && nearest
          ? `Estación ${nearest.station.name} (SBASE / Datos Abiertos CABA)`
          : undefined,
        publishedAt: liveAlertsRes.lastCheckedAt,
        publishedLabel: `En vivo hoy · ${
          liveAlertsRes.feedTimeLabel ?? formatTimeAr(liveAlertsRes.lastCheckedAt)
        } hs`,
        lastCheckedAt: liveAlertsRes.lastCheckedAt,
        freshness: 'vigente',
        validityLabel: 'Sin alteraciones activas reportadas hoy',
        sourceId: 'emova-subte',
        sourceName: 'GCBA API Transporte / EMOVA · En vivo',
        sourceUrl: EMOVA_URLS.home,
      });
    } else if (bannerRes.ok || schedulesOk) {
      const missingParts: string[] = [];
      if (!bannerRes.ok) {
        missingParts.push(
          'portada oficial de EMOVA (estructura inesperada o error de conexión)'
        );
      }
      if (!schedulesOk) {
        missingParts.push('grilla de horarios oficiales de EMOVA');
      }
      if (liveAlertsRes.mode === 'error') {
        missingParts.push('API en vivo de Transporte del GCBA');
      }

      const pendingMsg =
        missingParts.length > 0
          ? `No se pudo verificar: ${missingParts.join(' y ')}. Se muestra únicamente la información oficial verificada en esta consulta.`
          : 'Estado de estaciones cerradas y horarios verificados hoy en emova.com.ar; para demoras minuto a minuto se requieren credenciales GCBA_TRANSPORTE_CLIENT_ID y GCBA_TRANSPORTE_CLIENT_SECRET.';

      const cardTitle = !schedulesOk
        ? line === 'Premetro'
          ? 'Premetro: portada EMOVA verificada (horarios no disponibles)'
          : `Subte ${lineLabel}: portada EMOVA verificada (horarios no disponibles)`
        : !bannerRes.ok
        ? line === 'Premetro'
          ? 'Premetro: horarios vigentes (portada EMOVA no verificada)'
          : `Subte ${lineLabel}: horarios vigentes (portada EMOVA no verificada)`
        : liveAlertsRes.mode === 'error'
        ? line === 'Premetro'
          ? 'Premetro: horarios vigentes (API en vivo sin respuesta)'
          : `Subte ${lineLabel}: horarios vigentes (API en vivo sin respuesta)`
        : line === 'Premetro'
        ? 'Premetro: horarios vigentes (sin cierres publicados en portada)'
        : `Subte ${lineLabel}: horarios vigentes (sin cierres publicados en portada)`;

      const validityLabel =
        missingParts.length > 0
          ? `Verificación parcial · sin respuesta de ${missingParts
              .map((p) =>
                p.startsWith('portada')
                  ? 'portada EMOVA'
                  : p.startsWith('grilla')
                  ? 'horarios EMOVA'
                  : 'API GTFS-RT GCBA'
              )
              .join(' y ')}`
          : 'Portada EMOVA y horarios verificados hoy';

      publications.push({
        id: `emova-horarios-${line.toLowerCase()}-${normalizeKey(
          location.partidoName
        ).replace(/\s+/g, '-')}`,
        title: cardTitle,
        description: [
          `${LINE_DESCRIPTIONS[line] ?? lineLabel}. ${scheduleDetail}`,
          nearestDetail,
          pendingMsg,
        ]
          .filter(Boolean)
          .join(' '),
        category: 'transporte',
        severity: 'informativo',
        verificationTier: 'official',
        geographicScope: isClose ? 'local_specific' : 'corridor_regional',
        locationLabel: nearest
          ? `Estación ${nearest.station.name} (${lineLabel}) · ${location.localidadName}`
          : `${lineLabel} · ${location.partidoName}`,
        coordinates: isClose ? nearest?.station.coordinates : undefined,
        coordinateSource: isClose && nearest
          ? `Estación ${nearest.station.name} (SBASE / Datos Abiertos CABA)`
          : undefined,
        publishedAt: null,
        publishedLabel: bannerRes.ok
          ? 'Cronograma y avisos vigentes en emova.com.ar'
          : 'Cronograma vigente en emova.com.ar',
        lastCheckedAt: bannerRes.lastCheckedAt,
        freshness: 'vigente',
        validityLabel,
        sourceId: 'emova-subte',
        sourceName: 'EMOVA · Horarios y avisos oficiales',
        sourceUrl: EMOVA_URLS.home,
      });
    }
  }

  // 2. Transfer / combinación lines: ONLY emit active problems (never emit normal cards for outside lines)
  for (const tLine of transferOnlyLines) {
    if (!affectedLines.has(tLine)) continue;
    const tLabel = tLine === 'Premetro' ? 'Premetro' : `Línea ${tLine}`;
    const connectingLocalLines = coveredLines.filter((cl) =>
      (SUBTE_TRANSFER_GRAPH[cl] ?? []).includes(tLine)
    );
    const comboContext =
      connectingLocalLines.length > 0
        ? `Afecta combinaciones desde ${connectingLocalLines
            .map((l) => (l === 'Premetro' ? 'Premetro' : `Línea ${l}`))
            .join(', ')}. `
        : '';

    for (const inc of incidentsByLine.get(tLine) ?? []) {
      if (emittedIncidentIds.has(inc.id)) continue;
      emittedIncidentIds.add(inc.id);

      const closedSorted = [...inc.closedStations].sort(
        (a, b) =>
          haversineKm(location.coordinates, a.coordinates) -
          haversineKm(location.coordinates, b.coordinates)
      );
      const targetStation =
        closedSorted[0] ?? nearestByLine.get(tLine)?.station ?? null;

      publications.push({
        id: `${inc.id}-combo`,
        title: inc.title,
        description: `${comboContext}${inc.description}`,
        category: 'transporte',
        severity: inc.severity,
        verificationTier: 'official',
        geographicScope: 'corridor_regional',
        locationLabel: targetStation
          ? `Combinación · Estación ${targetStation.name} (${tLabel})`
          : `Combinación · ${tLabel}`,
        coordinates: targetStation?.coordinates,
        coordinateSource: targetStation
          ? `Estación ${targetStation.name} (SBASE / Datos Abiertos CABA)`
          : undefined,
        publishedAt: inc.publishedAt,
        publishedLabel: inc.publishedLabel,
        lastCheckedAt: bannerRes.lastCheckedAt,
        freshness: 'vigente',
        validityLabel: inc.validityLabel,
        sourceId: 'emova-subte',
        sourceName: inc.sourceName,
        sourceUrl: inc.sourceUrl,
      });
    }
  }

  // 3. Append ONLY general news from the last 7 days (avoiding duplicates with active incidents)
  for (const news of recentNewsRes.items) {
    if (news.severity === 'urgente' || news.severity === 'precaucion') {
      continue;
    }
    const hasSpecificLines = news.mentionedLines.length > 0;
    const matchesUserLines =
      coveredLines.length > 0 &&
      (!hasSpecificLines ||
        news.mentionedLines.some((l) => effectiveLinesSet.has(l)));

    if (!matchesUserLines) continue;

    const mentionedSt = news.mentionedStation;
    const mentionedDistKm = mentionedSt
      ? haversineKm(location.coordinates, mentionedSt.coordinates)
      : null;

    const firstMatchedLine = news.mentionedLines.find((l) =>
      effectiveLinesSet.has(l)
    );
    const fallbackStation = firstMatchedLine
      ? nearestByLine.get(firstMatchedLine)?.station ?? null
      : null;

    const targetStation =
      mentionedSt && (mentionedDistKm === null || mentionedDistKm <= 4.5)
        ? mentionedSt
        : fallbackStation;

    const scope: GeographicScope =
      mentionedSt && mentionedDistKm !== null && mentionedDistKm <= 2.5
        ? 'local_specific'
        : hasSpecificLines
        ? 'corridor_regional'
        : 'jurisdiction_general';

    const linesTag = hasSpecificLines
      ? news.mentionedLines
          .map((l) => (l === 'Premetro' ? 'Premetro' : `Línea ${l}`))
          .join(', ')
      : 'Red de Subte';

    publications.push({
      id: news.id,
      title: news.title,
      description: news.description,
      category: 'transporte',
      severity: news.severity,
      verificationTier: 'official',
      geographicScope: scope,
      locationLabel: mentionedSt
        ? `Estación ${mentionedSt.name} (${linesTag})`
        : hasSpecificLines
        ? `${linesTag} · Cobertura ${location.partidoName}`
        : 'Red de Subte y Premetro · CABA',
      coordinates: targetStation?.coordinates,
      coordinateSource: targetStation
        ? `Estación ${targetStation.name} (SBASE / Datos Abiertos CABA)`
        : undefined,
      publishedAt: news.publishedAt,
      publishedLabel: news.publishedLabel,
      lastCheckedAt: recentNewsRes.lastCheckedAt,
      freshness: news.freshness,
      validityLabel: 'Aviso oficial de los últimos 7 días',
      sourceId: 'emova-subte',
      sourceName: news.sourceName,
      sourceUrl: news.sourceUrl,
    });
  }

  const hasBannerOk = bannerRes.ok;
  const hasSchedulesOk = schedulesOk;
  const hasLiveOk = liveAlertsRes.mode === 'ok';
  const hasLiveError = liveAlertsRes.mode === 'error';
  const hasAnyNewsOk = recentNewsRes.emovaOk || recentNewsRes.gcbaOk;
  const hasAnyOperationalOk = hasBannerOk || hasSchedulesOk || hasLiveOk;

  let status: SourceHealthStatus = 'ok';
  let method: SourceIntegrationMethod = 'live_api';
  const sourceUrl: string = EMOVA_URLS.home;

  if (coveredLines.length === 0) {
    status = 'reference_only';
    method = 'official_reference';
  } else if (!hasAnyOperationalOk && !hasAnyNewsOk) {
    status = 'unavailable';
    method = liveAlertsRes.mode === 'unconfigured' ? 'live_scrape' : 'live_api';
  } else if (!hasBannerOk || !hasSchedulesOk || hasLiveError) {
    status = 'degraded';
    method = hasLiveOk ? 'live_api' : 'live_scrape';
  } else {
    status = 'ok';
    method = hasLiveOk ? 'live_api' : 'live_scrape';
  }

  const activeAlertCount = publications.filter(
    (p) => p.severity === 'urgente' || p.severity === 'precaucion'
  ).length;
  const bannerNote =
    coveredLines.length === 0
      ? `Sin estaciones de Subte ni Premetro dentro del radio directo de ${location.localidadName} (${location.partidoName}).`
      : !bannerRes.ok
      ? 'No se pudo verificar la portada oficial de EMOVA (estructura inesperada o error de conexión).'
      : activeAlertCount > 0
      ? `Portada oficial de EMOVA + SBASE: ${activeAlertCount} aviso(s) activo(s) de estaciones cerradas/servicio hoy.`
      : 'Portada oficial de EMOVA sin banners activos de estaciones cerradas hoy.';

  const schedulesNote = schedulesOk
    ? 'Horarios vigentes de EMOVA'
    : 'Horarios de EMOVA sin respuesta válida';

  const note =
    coveredLines.length === 0
      ? bannerNote
      : status === 'unavailable'
      ? `No se pudo consultar la red de Subte / Premetro (portada, horarios y novedades de EMOVA sin respuesta válida). ${liveAlertsRes.note}`
      : liveAlertsRes.mode === 'ok'
      ? `${bannerNote} ${schedulesNote} y ${places.length} estaciones SBASE geolocalizadas. ${liveAlertsRes.note}`
      : `${bannerNote} ${schedulesNote} y ${places.length} estaciones SBASE cargados. ${liveAlertsRes.note}`;

  return {
    status,
    method,
    cacheTtlMinutes: liveAlertsRes.mode === 'ok' ? 2 : 15,
    lastCheckedAt: bannerRes.lastCheckedAt,
    lastSuccessAt:
      liveAlertsRes.lastSuccessAt ??
      bannerRes.lastSuccessAt ??
      schedulesRes.lastSuccessAt ??
      recentNewsRes.lastSuccessAt,
    publications,
    places,
    coveredLines,
    note,
    sourceUrl,
  };
}
