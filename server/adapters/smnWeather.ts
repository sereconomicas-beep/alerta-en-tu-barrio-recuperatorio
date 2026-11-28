import { load } from 'cheerio';
import type {
  AlertSeverity,
  CivicPublication,
  Coordinates,
  ResolvedLocation,
  SourceHealthStatus,
  WeatherWarningLevel,
} from '../../src/types.ts';

const WMO_SWIC_URL = 'https://severeweather.wmo.int/json/wmo_all.json';
const WMO_CAP_BASE = 'https://severeweather.wmo.int/v2/cap-alerts/';
const SMN_OFFICIAL_URL = 'https://www.smn.gob.ar/alertas';

const FEED_CACHE_TTL_MS = 10 * 60 * 1000;
const CAP_XML_CONCURRENCY = 8;

interface WmoSwicItem {
  id?: string;
  event?: string;
  headline?: string;
  sent?: string;
  expires?: string;
  areaDesc?: string;
  mid?: string;
  ra?: string | number;
  s?: number;
  u?: number;
  c?: number;
  url?: string;
  capURL?: string;
  effective?: string;
}

interface WmoSwicPayload {
  itemCount?: number;
  lastUpdated?: string;
  items?: WmoSwicItem[];
}

export interface ParsedCapAlert {
  id: string;
  capUrl: string;
  event: string;
  headline: string;
  description: string;
  instruction: string;
  senderName: string;
  officialWeb: string;
  warningLevel: WeatherWarningLevel;
  sentIso: string | null;
  onsetIso: string | null;
  expiresIso: string | null;
  expiresMs: number | null;
  areaDesc: string;
  polygons: Coordinates[][];
  bbox: { minLat: number; maxLat: number; minLng: number; maxLng: number } | null;
}

export interface SmnWeatherQueryResult {
  status: SourceHealthStatus;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  publications: CivicPublication[];
  activeCountryAlertCount: number;
  note: string;
  sourceUrl: string;
}

const capXmlCache = new Map<string, ParsedCapAlert>();
let swicSnapshotCache: {
  alerts: ParsedCapAlert[];
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string;
} | null = null;

function cleanText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function parseIsoOrWmoDate(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // WMO summary uses "YYYY-MM-DD HH:MM:SS" in UTC
  const normalized =
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
      ? `${trimmed.replace(' ', 'T')}Z`
      : trimmed;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function mapWmoSeverityToLevel(
  capSeverity?: string | null,
  numericSeverity?: number
): WeatherWarningLevel {
  const s = (capSeverity ?? '').toLowerCase().trim();
  if (s === 'extreme' || numericSeverity === 4) return 'rojo';
  if (s === 'severe' || numericSeverity === 3) return 'naranja';
  if (s === 'moderate' || numericSeverity === 2) return 'amarillo';
  return 'verde';
}

function mapWarningLevelToAlertSeverity(level: WeatherWarningLevel): AlertSeverity {
  if (level === 'rojo' || level === 'naranja') return 'urgente';
  if (level === 'amarillo') return 'precaucion';
  return 'informativo';
}

export function parseCapPolygon(rawPolygon: string): Coordinates[] {
  const points: Coordinates[] = [];
  for (const token of rawPolygon.trim().split(/\s+/)) {
    const parts = token.split(',');
    if (parts.length < 2) continue;
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      points.push({ lat, lng });
    }
  }
  return points.length >= 3 ? points : [];
}

function computePolygonsBbox(polygons: Coordinates[][]) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let count = 0;

  for (const poly of polygons) {
    for (const pt of poly) {
      count += 1;
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lng < minLng) minLng = pt.lng;
      if (pt.lng > maxLng) maxLng = pt.lng;
    }
  }

  return count > 0 ? { minLat, maxLat, minLng, maxLng } : null;
}

export function pointInPolygon(point: Coordinates, polygon: Coordinates[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lng;
    const yi = polygon[i].lat;
    const xj = polygon[j].lng;
    const yj = polygon[j].lat;

    const intersect =
      yi > point.lat !== yj > point.lat &&
      point.lng < ((xj - xi) * (point.lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function alertMatchesCoordinates(
  alert: ParsedCapAlert,
  coords: Coordinates
): boolean {
  if (!alert.bbox || alert.polygons.length === 0) return false;
  if (
    coords.lat < alert.bbox.minLat ||
    coords.lat > alert.bbox.maxLat ||
    coords.lng < alert.bbox.minLng ||
    coords.lng > alert.bbox.maxLng
  ) {
    return false;
  }
  return alert.polygons.some((poly) => pointInPolygon(coords, poly));
}

export function parseSmnCapXml(
  xml: string,
  capUrl: string,
  fallbackItem?: WmoSwicItem
): ParsedCapAlert | null {
  if (!xml || !xml.includes('<alert')) return null;
  const $ = load(xml, { xmlMode: true });
  const info = $('info').first();
  if (info.length === 0) return null;

  const id = cleanText($('identifier').first().text()) || fallbackItem?.id || capUrl;
  const event = cleanText(info.find('event').first().text()) || fallbackItem?.event || 'Alerta meteorológica';
  const headline = cleanText(info.find('headline').first().text()) || fallbackItem?.headline || event;
  const description = cleanText(info.find('description').first().text());
  const instruction = cleanText(info.find('instruction').first().text());
  const senderName =
    cleanText(info.find('senderName').first().text()) ||
    'Servicio Meteorológico Nacional (SMN)';
  const officialWeb = cleanText(info.find('web').first().text()) || SMN_OFFICIAL_URL;
  const severityStr = cleanText(info.find('severity').first().text());
  const warningLevel = mapWmoSeverityToLevel(severityStr, fallbackItem?.s);

  const sentIso =
    parseIsoOrWmoDate($('sent').first().text()) ??
    parseIsoOrWmoDate(fallbackItem?.sent);
  const onsetIso =
    parseIsoOrWmoDate(info.find('onset').first().text()) ??
    parseIsoOrWmoDate(info.find('effective').first().text()) ??
    parseIsoOrWmoDate(fallbackItem?.effective);
  const expiresIso =
    parseIsoOrWmoDate(info.find('expires').first().text()) ??
    parseIsoOrWmoDate(fallbackItem?.expires);
  const expiresMs = expiresIso ? Date.parse(expiresIso) : null;

  const areaDescs: string[] = [];
  const polygons: Coordinates[][] = [];

  info.find('area').each((_, areaEl) => {
    const desc = cleanText($(areaEl).find('areaDesc').first().text());
    if (desc) areaDescs.push(desc);
    $(areaEl)
      .find('polygon')
      .each((__, polyEl) => {
        const pts = parseCapPolygon($(polyEl).text());
        if (pts.length >= 3) polygons.push(pts);
      });
  });

  return {
    id,
    capUrl,
    event,
    headline,
    description,
    instruction,
    senderName,
    officialWeb: officialWeb.startsWith('http') ? officialWeb : SMN_OFFICIAL_URL,
    warningLevel,
    sentIso,
    onsetIso,
    expiresIso,
    expiresMs: Number.isFinite(expiresMs) ? expiresMs : null,
    areaDesc: areaDescs.join(' · ') || cleanText(fallbackItem?.areaDesc ?? ''),
    polygons,
    bbox: computePolygonsBbox(polygons),
  };
}

async function mapPool<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  if (items.length === 0) return [];
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let nextIdx = 0;
  const run = async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      try {
        results[idx] = { status: 'fulfilled', value: await worker(items[idx]) };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, () => run())
  );
  return results;
}

function formatArtShort(iso: string | null): string {
  if (!iso) return 'Sin dato';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Sin dato';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Argentina/Buenos_Aires',
  }).format(new Date(ms));
}

async function fetchActiveArgentinaCapAlerts(force = false): Promise<{
  alerts: ParsedCapAlert[];
  status: SourceHealthStatus;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  note: string;
}> {
  const now = Date.now();
  if (
    !force &&
    swicSnapshotCache &&
    now - swicSnapshotCache.fetchedAtMs < FEED_CACHE_TTL_MS
  ) {
    const activeOnly = swicSnapshotCache.alerts.filter(
      (a) => a.expiresMs === null || a.expiresMs > now
    );
    return {
      alerts: activeOnly,
      status: 'ok',
      lastCheckedAt: swicSnapshotCache.lastCheckedAt,
      lastSuccessAt: swicSnapshotCache.lastSuccessAt,
      note: `Feed CAP oficial del Servicio Meteorológico Nacional (vía WMO SWIC, ${activeOnly.length} alertas activas en Argentina).`,
    };
  }

  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch(WMO_SWIC_URL, {
      signal: AbortSignal.timeout(9000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'AlertaEnTuBarrio/2.0',
      },
    });
    if (!res.ok) throw new Error(`WMO SWIC HTTP ${res.status}`);
    const payload = (await res.json()) as WmoSwicPayload;
    const arItems = (payload.items ?? []).filter((item) => {
      const capRel = item.url || item.capURL || '';
      const isAr = item.mid === '050' || capRel.startsWith('ar-smn-es');
      if (!isAr || !capRel) return false;
      const expIso = parseIsoOrWmoDate(item.expires);
      if (expIso && Date.parse(expIso) <= now) return false;
      return true;
    });

    // Prune expired CAP entries from memory cache before populating active alerts
    for (const [cachedUrl, cachedAlert] of capXmlCache.entries()) {
      if (cachedAlert.expiresMs !== null && cachedAlert.expiresMs <= now) {
        capXmlCache.delete(cachedUrl);
      }
    }

    const settled = await mapPool(arItems, CAP_XML_CONCURRENCY, async (item) => {
      const capRel = (item.url || item.capURL || '').replace(/^\/+/, '');
      const fullCapUrl = `${WMO_CAP_BASE}${capRel}`;
      const existing = capXmlCache.get(fullCapUrl);
      if (existing) return existing;

      const xmlRes = await fetch(fullCapUrl, {
        signal: AbortSignal.timeout(6500),
        headers: {
          Accept: 'application/xml,text/xml;q=0.9,*/*;q=0.8',
          'User-Agent': 'AlertaEnTuBarrio/2.0',
        },
      });
      if (!xmlRes.ok) throw new Error(`CAP XML HTTP ${xmlRes.status}`);
      const xml = await xmlRes.text();
      const parsed = parseSmnCapXml(xml, fullCapUrl, item);
      if (!parsed) throw new Error('CAP XML sin bloque <info>');
      capXmlCache.set(fullCapUrl, parsed);
      return parsed;
    });

    const parsedAlerts: ParsedCapAlert[] = [];
    let failedXml = 0;
    for (const s of settled) {
      if (s.status === 'fulfilled') {
        if (s.value.expiresMs === null || s.value.expiresMs > now) {
          parsedAlerts.push(s.value);
        }
      } else {
        failedXml += 1;
      }
    }

    swicSnapshotCache = {
      alerts: parsedAlerts,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
    };

    const status: SourceHealthStatus =
      arItems.length > 0 && parsedAlerts.length === 0
        ? 'unavailable'
        : failedXml > 0 && failedXml > parsedAlerts.length * 0.25
        ? 'degraded'
        : 'ok';

    return {
      alerts: parsedAlerts,
      status,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      note:
        status === 'ok'
          ? `Alertas CAP oficiales del Servicio Meteorológico Nacional vía WMO SWIC (${parsedAlerts.length} zonas activas en Argentina).`
          : `Consulta parcial del feed CAP del SMN (${parsedAlerts.length} zonas cargadas, ${failedXml} sin respuesta).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    const fallbackAlerts = (swicSnapshotCache?.alerts ?? []).filter(
      (a) => a.expiresMs === null || a.expiresMs > now
    );
    return {
      alerts: fallbackAlerts,
      status: fallbackAlerts.length > 0 ? 'degraded' : 'unavailable',
      lastCheckedAt: checkedAt,
      lastSuccessAt: swicSnapshotCache?.lastSuccessAt ?? null,
      note: `No se pudo actualizar el feed oficial SMN/WMO (${msg}).`,
    };
  }
}

const LEVEL_LABELS: Record<WeatherWarningLevel, string> = {
  verde: 'Verde · Sin peligro',
  amarillo: 'Amarillo',
  naranja: 'Naranja',
  rojo: 'Rojo',
};

export async function querySmnWeatherForLocation(
  location: ResolvedLocation,
  force = false
): Promise<SmnWeatherQueryResult> {
  const snapshot = await fetchActiveArgentinaCapAlerts(force);
  const matching = snapshot.alerts.filter((a) =>
    alertMatchesCoordinates(a, location.coordinates)
  );

  // Deduplicate identical phenomenon + level + expiry window covering the same point
  const dedupedMap = new Map<string, ParsedCapAlert>();
  const levelRank: Record<WeatherWarningLevel, number> = {
    rojo: 0,
    naranja: 1,
    amarillo: 2,
    verde: 3,
  };
  matching.sort(
    (a, b) => levelRank[a.warningLevel] - levelRank[b.warningLevel]
  );

  for (const alert of matching) {
    const key = `${alert.event.toLowerCase()}|${alert.warningLevel}|${alert.expiresIso ?? ''}`;
    if (!dedupedMap.has(key)) {
      dedupedMap.set(key, alert);
    }
  }

  const publications: CivicPublication[] = [];
  const locationAreaLabel = `${location.localidadName}, ${location.partidoName} (${location.provinceName})`;

  for (const alert of dedupedMap.values()) {
    const levelLabel = LEVEL_LABELS[alert.warningLevel];
    const validWindow = `${
      alert.onsetIso ? `Desde ${formatArtShort(alert.onsetIso)} hs ` : ''
    }${alert.expiresIso ? `hasta ${formatArtShort(alert.expiresIso)} hs` : 'vigente'}`.trim();

    publications.push({
      id: `smn-cap-${Buffer.from(alert.id).toString('base64url').slice(0, 14)}`,
      title: `Alerta ${levelLabel} por ${alert.event} · SMN`,
      description:
        alert.description ||
        `Alerta meteorológica nivel ${levelLabel} emitida por el Servicio Meteorológico Nacional para ${locationAreaLabel}.`,
      category: 'clima',
      severity: mapWarningLevelToAlertSeverity(alert.warningLevel),
      verificationTier: 'official',
      geographicScope: 'local_specific',
      locationLabel: alert.areaDesc || locationAreaLabel,
      coordinates: location.coordinates,
      coordinateSource: 'Polígono oficial CAP · SMN / WMO SWIC',
      publishedAt: alert.sentIso,
      publishedLabel: alert.sentIso
        ? `Emitida ${formatArtShort(alert.sentIso)} hs`
        : 'Alerta vigente SMN',
      lastCheckedAt: snapshot.lastCheckedAt,
      sourceUpdatedAt: alert.sentIso,
      expiresAt: alert.expiresIso,
      freshness: 'vigente',
      validityLabel: validWindow,
      sourceId: 'smn-wmo-alertas',
      sourceName: 'Servicio Meteorológico Nacional · Alertas (vía WMO CAP)',
      sourceAgency: 'Servicio Meteorológico Nacional (SMN)',
      sourceUrl: alert.officialWeb || SMN_OFFICIAL_URL,
      geographicCoverage: locationAreaLabel,
      weatherAlert: {
        phenomenonType: alert.event,
        warningLevel: alert.warningLevel,
        affectedZones: alert.areaDesc
          ? [alert.areaDesc]
          : [locationAreaLabel],
        issuedAt: alert.sentIso,
        validFrom: alert.onsetIso,
        validUntil: alert.expiresIso,
        issuingAgency: 'Servicio Meteorológico Nacional (SMN)',
        instructions: alert.instruction || undefined,
        officialUrl: alert.officialWeb || SMN_OFFICIAL_URL,
      },
    });
  }

  if (publications.length === 0 && snapshot.status !== 'unavailable') {
    publications.push({
      id: `smn-verde-${location.id}`,
      title: `Sin alertas meteorológicas vigentes en ${location.localidadName}`,
      description: `El sistema de alertas tempranas CAP del Servicio Meteorológico Nacional no registra alertas amarillas, naranjas ni rojas vigentes sobre las coordenadas de ${location.localidadName}, ${location.partidoName}.`,
      category: 'clima',
      severity: 'resuelto',
      verificationTier: 'official',
      geographicScope: 'local_specific',
      locationLabel: locationAreaLabel,
      publishedAt: snapshot.lastSuccessAt,
      publishedLabel: `Verificado ${formatArtShort(snapshot.lastCheckedAt)} hs`,
      lastCheckedAt: snapshot.lastCheckedAt,
      sourceUpdatedAt: snapshot.lastSuccessAt,
      freshness: 'vigente',
      validityLabel: 'Nivel Verde · Sin fenómenos de alerta para esta zona',
      sourceId: 'smn-wmo-alertas',
      sourceName: 'Servicio Meteorológico Nacional · Alertas (vía WMO CAP)',
      sourceAgency: 'Servicio Meteorológico Nacional (SMN)',
      sourceUrl: SMN_OFFICIAL_URL,
      geographicCoverage: locationAreaLabel,
      weatherAlert: {
        phenomenonType: 'Sin fenómenos de alerta',
        warningLevel: 'verde',
        affectedZones: [locationAreaLabel],
        issuedAt: snapshot.lastSuccessAt,
        validFrom: null,
        validUntil: null,
        issuingAgency: 'Servicio Meteorológico Nacional (SMN)',
        officialUrl: SMN_OFFICIAL_URL,
      },
    });
  }

  return {
    status: snapshot.status,
    lastCheckedAt: snapshot.lastCheckedAt,
    lastSuccessAt: snapshot.lastSuccessAt,
    publications,
    activeCountryAlertCount: snapshot.alerts.length,
    note: snapshot.note,
    sourceUrl: SMN_OFFICIAL_URL,
  };
}
