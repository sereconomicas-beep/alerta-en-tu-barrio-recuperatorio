import type {
  Coordinates,
  DirectoryPlace,
  ResolvedLocation,
  SourceHealthStatus,
} from '../../src/types.ts';

const DATOS_GOB_AR_CKAN =
  'https://datos.gob.ar/api/3/action/package_search?q=salud&rows=1';
const INFRA_SALUD_DATA_JSON = 'https://infra.datos.gob.ar/catalog/salud/data.json';
const TRANSPORTE_AEROPUERTOS_CSV =
  'https://servicios.transporte.gob.ar/gobierno_abierto/descargar.php?t=aeropuertos&d=detalle';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CKAN_PROBE_TTL_MS = 15 * 60 * 1000;
const ERROR_RETRY_TTL_MS = 2 * 60 * 1000;

export interface NacionOpenDataResult {
  places: DirectoryPlace[];
  ckanStatus: SourceHealthStatus;
  ckanLastCheckedAt: string;
  ckanLastSuccessAt: string | null;
  ckanNote: string;
  dcatStatus: SourceHealthStatus;
  dcatModifiedAt: string | null;
  dcatLastCheckedAt: string;
  dcatLastSuccessAt: string | null;
  dcatNote: string;
  airportsStatus: SourceHealthStatus;
  airportsLastCheckedAt: string;
  airportsLastSuccessAt: string | null;
  airportsNote: string;
}

interface AirportRow {
  denominacion: string;
  tipo: string;
  oaci: string;
  iata: string;
  provincia: string;
  latitud: number;
  longitud: number;
  condicion: string;
}

let ckanProbeCache: {
  status: SourceHealthStatus;
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  note: string;
} | null = null;

let dcatSaludCache: {
  status: SourceHealthStatus;
  modifiedAt: string | null;
  datasetCount: number;
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  note: string;
} | null = null;

let airportsCache: {
  rows: AirportRow[];
  status: SourceHealthStatus;
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  note: string;
} | null = null;

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleCase(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/(^|\s|\/|\.)([a-záéíóúñ])/g, (m) => m.toUpperCase())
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

function parseSemicolonCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ';' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

async function probeDatosArgentinaCkan(force = false) {
  const now = Date.now();
  const ttl = ckanProbeCache?.status === 'ok' ? CKAN_PROBE_TTL_MS : ERROR_RETRY_TTL_MS;
  if (!force && ckanProbeCache && now - ckanProbeCache.fetchedAtMs < ttl) {
    return ckanProbeCache;
  }
  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch(DATOS_GOB_AR_CKAN, {
      signal: AbortSignal.timeout(5500),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'AlertaEnTuBarrio/2.0',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      success?: boolean;
      result?: { count?: number };
    };
    if (!json.success) throw new Error('Respuesta CKAN inválida');
    ckanProbeCache = {
      status: 'ok',
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      note: `API CKAN de datos.gob.ar operativa (${json.result?.count ?? 0} datasets relacionados consultables sin autenticación).`,
    };
    return ckanProbeCache;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Timeout de conexión';
    ckanProbeCache = {
      status: 'unavailable',
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: ckanProbeCache?.lastSuccessAt ?? null,
      note: `El endpoint CKAN de datos.gob.ar no respondió dentro del tiempo límite (${msg}). Se mantiene el catálogo de infraestructura nacional.`,
    };
    return ckanProbeCache;
  }
}

async function loadInfraDcatCatalog(force = false) {
  const now = Date.now();
  const ttl = dcatSaludCache?.status === 'ok' ? CACHE_TTL_MS : ERROR_RETRY_TTL_MS;
  if (!force && dcatSaludCache && now - dcatSaludCache.fetchedAtMs < ttl) {
    return dcatSaludCache;
  }
  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch(INFRA_SALUD_DATA_JSON, {
      signal: AbortSignal.timeout(7000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'AlertaEnTuBarrio/2.0',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      modified?: string;
      dataset?: Array<{ identifier?: string }>;
    };
    const count = json.dataset?.length ?? 0;
    const mod = json.modified ?? null;
    dcatSaludCache = {
      status: 'ok',
      modifiedAt: mod,
      datasetCount: count,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      note: `Catálogo DCAT nacional (infra.datos.gob.ar) operativo con ${count} datasets documentados (última actualización informada: ${
        mod ? mod.slice(0, 10) : 'histórica'
      }).`,
    };
    return dcatSaludCache;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    dcatSaludCache = {
      status: 'unavailable',
      modifiedAt: dcatSaludCache?.modifiedAt ?? null,
      datasetCount: dcatSaludCache?.datasetCount ?? 0,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: dcatSaludCache?.lastSuccessAt ?? null,
      note: `No se pudo consultar infra.datos.gob.ar (${msg}).`,
    };
    return dcatSaludCache;
  }
}

async function loadAirportsCatalog(force = false) {
  const now = Date.now();
  const ttl = airportsCache?.status === 'ok' ? CACHE_TTL_MS : ERROR_RETRY_TTL_MS;
  if (!force && airportsCache && now - airportsCache.fetchedAtMs < ttl) {
    return airportsCache;
  }
  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch(TRANSPORTE_AEROPUERTOS_CSV, {
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: 'text/csv,*/*',
        'User-Agent': 'AlertaEnTuBarrio/2.0',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const lines = text.split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) throw new Error('CSV vacío');

    const headers = parseSemicolonCsvLine(lines[0]).map((h) => normalizeKey(h));
    const idxDen = headers.indexOf('denominacion');
    const idxTipo = headers.indexOf('tipo');
    const idxOaci = headers.indexOf('oaci');
    const idxIata = headers.indexOf('iata');
    const idxProv = headers.indexOf('provincia');
    const idxLat = headers.indexOf('latitud');
    const idxLng = headers.indexOf('longitud');
    const idxCond = headers.indexOf('condicion');

    const rows: AirportRow[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseSemicolonCsvLine(lines[i]);
      const denom = cols[idxDen] ?? '';
      const lat = Number(String(cols[idxLat] ?? '').replace(',', '.'));
      const lng = Number(String(cols[idxLng] ?? '').replace(',', '.'));
      if (
        !denom ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -56 ||
        lat > -21 ||
        lng < -74 ||
        lng > -53
      ) {
        continue;
      }
      rows.push({
        denominacion: denom,
        tipo: cols[idxTipo] || 'Aeródromo',
        oaci: cols[idxOaci] || '',
        iata: cols[idxIata] || '',
        provincia: cols[idxProv] || '',
        latitud: lat,
        longitud: lng,
        condicion: cols[idxCond] || 'Público',
      });
    }

    airportsCache = {
      rows,
      status: 'ok',
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      note: `Padrón nacional de aeropuertos y aeródromos de Transporte Nación operativo (${rows.length} registros geolocalizados).`,
    };
    return airportsCache;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    airportsCache = {
      rows: airportsCache?.rows ?? [],
      status: 'unavailable',
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: airportsCache?.lastSuccessAt ?? null,
      note: `No se pudo consultar el listado de aeropuertos/aeródromos nacionales (${msg}).`,
    };
    return airportsCache;
  }
}

export async function queryNacionOpenDataForLocation(
  location: ResolvedLocation,
  force = false
): Promise<NacionOpenDataResult> {
  const fallbackCheckedAt = new Date().toISOString();
  const [ckanS, dcatS, airportsS] = await Promise.allSettled([
    probeDatosArgentinaCkan(force),
    loadInfraDcatCatalog(force),
    loadAirportsCatalog(force),
  ]);

  const ckan =
    ckanS.status === 'fulfilled'
      ? ckanS.value
      : {
          status: 'unavailable' as const,
          fetchedAtMs: Date.now(),
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: null,
          note: 'No se pudo consultar el catálogo CKAN de datos.gob.ar.',
        };
  const dcat =
    dcatS.status === 'fulfilled'
      ? dcatS.value
      : {
          status: 'unavailable' as const,
          modifiedAt: null,
          fetchedAtMs: Date.now(),
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: null,
          note: 'No se pudo consultar el catálogo DCAT de datos.gob.ar.',
        };
  const airports =
    airportsS.status === 'fulfilled'
      ? airportsS.value
      : {
          rows: [],
          status: 'unavailable' as const,
          fetchedAtMs: Date.now(),
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: null,
          note: 'No se pudo consultar el padrón de aeropuertos nacionales.',
        };

  const nearbyAirports: DirectoryPlace[] = [];
  if (airports.rows.length > 0) {
    const withDist = airports.rows
      .filter((a) => normalizeKey(a.condicion) !== 'privado')
      .map((a) => ({
        row: a,
        distKm: haversineKm(location.coordinates, {
          lat: a.latitud,
          lng: a.longitud,
        }),
      }))
      .filter((x) => x.distKm <= 25)
      .sort((a, b) => a.distKm - b.distKm)
      .slice(0, 3);

    for (const { row, distKm } of withDist) {
      const code = [row.iata, row.oaci].filter(Boolean).join(' / ');
      nearbyAirports.push({
        id: `nacion-aero-${normalizeKey(row.denominacion).replace(/\s+/g, '-').slice(0, 24)}`,
        name: titleCase(row.denominacion),
        category: 'transporte',
        subcategory: row.tipo,
        description: `${row.tipo} (${row.condicion})${
          code ? ` · Código ${code}` : ''
        } · A ${distKm.toFixed(1)} km de ${location.localidadName}`,
        addressLabel: `${titleCase(row.provincia || location.provinceName)}`,
        localidadName: location.localidadName,
        partidoName: location.partidoName,
        coordinates: { lat: row.latitud, lng: row.longitud },
        verificationTier: 'official',
        sourceId: 'transporte-nacion-aeropuertos',
        sourceName: 'Ministerio de Transporte de la Nación · Datos Abiertos',
        sourceAgency: 'Ministerio de Transporte de la Nación / ANAC',
        sourceUrl: 'https://datos.gob.ar/dataset/transporte-lista-aeropuertos',
        geographicCoverage: 'República Argentina',
        verifiedAt: '2019 (Padrón oficial nacional)',
        lastCheckedAt: airports.lastCheckedAt,
      });
    }
  }

  return {
    places: nearbyAirports,
    ckanStatus: ckan.status,
    ckanLastCheckedAt: ckan.lastCheckedAt,
    ckanLastSuccessAt: ckan.lastSuccessAt,
    ckanNote: ckan.note,
    dcatStatus: dcat.status,
    dcatModifiedAt: dcat.modifiedAt,
    dcatLastCheckedAt: dcat.lastCheckedAt,
    dcatLastSuccessAt: dcat.lastSuccessAt,
    dcatNote: dcat.note,
    airportsStatus: airports.status,
    airportsLastCheckedAt: airports.lastCheckedAt,
    airportsLastSuccessAt: airports.lastSuccessAt,
    airportsNote: airports.note,
  };
}
