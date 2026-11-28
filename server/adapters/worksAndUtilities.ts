import type {
  CivicPublication,
  Coordinates,
  DirectoryPlace,
  JurisdictionContext,
  ResolvedLocation,
  SourceHealthStatus,
} from '../../src/types.ts';

const SUBE_TERMINALS_GEOJSON_URL =
  'https://datos.transporte.gob.ar/dataset/fb9311f5-b99a-4746-b7c5-eace0035008c/resource/e2a67874-0b8b-485e-bace-a8e3a4cf86d1/download/sube_terminales_autoservicio_activas_2019-10-01.geojson';
const SUBE_DATASET_URL =
  'https://datos.transporte.gob.ar/dataset/terminales-automaticas-sube';
const GCBA_CORTES_URL =
  'https://datosabiertos-transporte-apis.buenosaires.gob.ar/transito/v1/cortes';

export const AYSA_INTERRUPTION_URL =
  'https://www.aysa.com.ar/usuarios/interrupcion_servicio';
export const VIALIDAD_RUTAS_URL =
  'https://www.argentina.gob.ar/obras-publicas/vialidad-nacional/estado-de-las-rutas';

const SUBE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const SUBE_ERROR_RETRY_TTL_MS = 2 * 60 * 1000;
const GCBA_CORTES_CACHE_TTL_MS = 5 * 60 * 1000;

const AYSA_CONCESSION_PARTIDOS = new Set([
  'almirante brown',
  'avellaneda',
  'berazategui',
  'esteban echeverria',
  'escobar',
  'ezeiza',
  'florencio varela',
  'general san martin',
  'hurlingham',
  'ituzaingo',
  'jose c paz',
  'la matanza',
  'lanus',
  'lomas de zamora',
  'malvinas argentinas',
  'merlo',
  'moreno',
  'moron',
  'pilar',
  'presidente peron',
  'quilmes',
  'san fernando',
  'san isidro',
  'san miguel',
  'tigre',
  'tres de febrero',
  'vicente lopez',
]);

interface SubeTerminalEntry {
  id: string;
  name: string;
  address: string;
  localidad: string;
  partido: string;
  placeType: string;
  modality: string;
  coordinates: Coordinates;
}

interface SubeCache {
  entries: SubeTerminalEntry[];
  status: SourceHealthStatus;
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  note: string;
}

interface GcbaCorteRaw {
  id?: string | number;
  calle?: string;
  entre?: string;
  barrio?: string;
  comuna?: string | number;
  tipo?: string;
  motivo?: string;
  descripcion?: string;
  estado?: string;
  fecha_inicio?: string;
  fecha_fin?: string;
  lat?: number | string;
  lon?: number | string;
  lng?: number | string;
}

let subeCache: SubeCache | null = null;
let gcbaCortesCache: {
  rows: GcbaCorteRaw[];
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string;
} | null = null;

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanText(val: unknown): string {
  if (typeof val === 'number') return String(val);
  if (typeof val !== 'string') return '';
  return val.replace(/\uFFFD/g, '').replace(/\s+/g, ' ').trim();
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

export function isAysaConcessionArea(
  location: ResolvedLocation,
  isCaba: boolean
): boolean {
  if (isCaba) return true;
  if (location.provinceId !== '06') return false;
  const normPartido = normalizeKey(location.partidoName)
    .replace(/^partido de\s+/, '')
    .replace(/^municipio de\s+/, '');
  return AYSA_CONCESSION_PARTIDOS.has(normPartido);
}

/**
 * Filters out traffic cuts/works whose end date has already passed.
 */
export function isActiveClosureByWindow(
  fechaFinRaw: string | undefined,
  nowMs = Date.now()
): boolean {
  if (!fechaFinRaw) return true;
  const parsed = Date.parse(fechaFinRaw);
  if (!Number.isFinite(parsed)) return true;
  return parsed >= nowMs;
}

async function loadSubeTerminals(force = false): Promise<SubeCache> {
  const now = Date.now();
  const effectiveTtl =
    subeCache?.status === 'ok' ? SUBE_CACHE_TTL_MS : SUBE_ERROR_RETRY_TTL_MS;
  if (!force && subeCache && now - subeCache.fetchedAtMs < effectiveTtl) {
    return subeCache;
  }

  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch(SUBE_TERMINALS_GEOJSON_URL, {
      signal: AbortSignal.timeout(9500),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'AlertaEnTuBarrio/2.0',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      features?: Array<{
        properties?: Record<string, unknown>;
      }>;
    };

    const entries: SubeTerminalEntry[] = [];
    for (const f of json.features ?? []) {
      const p = f.properties ?? {};
      const lat = Number(p.Latitud ?? p.latitud);
      const lng = Number(p.Longitud ?? p.longitud);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -56 ||
        lat > -21 ||
        lng < -74 ||
        lng > -53
      ) {
        continue;
      }

      const name =
        cleanText(p['Ubicaci'] ?? p.Ubicacion ?? p.Ubicación) ||
        'Terminal Automática SUBE';
      const dir = cleanText(p['Direcci'] ?? p.Direccion ?? p.Dirección);
      const num = cleanText(p['Nmero'] ?? p.Numero ?? p.Número);
      const address = [dir, num && num !== '0' ? num : '']
        .filter(Boolean)
        .join(' ');
      const placeType =
        cleanText(p['Tipo Ubica'] ?? p.TipoUbicacion) || 'Terminal SUBE';
      const modalidad = cleanText(p.Modalidad) || 'TAS';
      const id =
        cleanText(p['Id Ubicaci'] ?? p.IdUbicacion) ||
        String(entries.length + 1);

      entries.push({
        id: `sube-tas-${id}`,
        name: `TAS SUBE · ${name}`,
        address: address || cleanText(p.Localidad) || 'Dirección oficial s/d',
        localidad: cleanText(p.Localidad),
        partido: cleanText(p.Partido),
        placeType,
        modality: modalidad,
        coordinates: { lat, lng },
      });
    }

    subeCache = {
      entries,
      status: 'ok',
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      note: `Padrón nacional de Terminales Automáticas SUBE operativo (${entries.length} puntos geolocalizados en Argentina).`,
    };
    return subeCache;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    subeCache = {
      entries: subeCache?.entries ?? [],
      status: subeCache?.entries.length ? 'degraded' : 'unavailable',
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: subeCache?.lastSuccessAt ?? null,
      note: `No se pudo consultar el dataset de Terminales Automáticas SUBE (${msg}).`,
    };
    return subeCache;
  }
}

async function queryGcbaTransitoCortes(
  location: ResolvedLocation,
  force = false
): Promise<{
  status: SourceHealthStatus;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  publications: CivicPublication[];
  note: string;
}> {
  const clientId = process.env.GCBA_TRANSPORTE_CLIENT_ID?.trim();
  const clientSecret = process.env.GCBA_TRANSPORTE_CLIENT_SECRET?.trim();
  const checkedAt = new Date().toISOString();

  if (!clientId || !clientSecret) {
    return {
      status: 'reference_only',
      lastCheckedAt: checkedAt,
      lastSuccessAt: null,
      publications: [],
      note: 'Endpoint /transito/v1/cortes requiere credenciales gratuitas GCBA_TRANSPORTE_CLIENT_ID y GCBA_TRANSPORTE_CLIENT_SECRET.',
    };
  }

  const now = Date.now();
  let rows: GcbaCorteRaw[];
  let successAt = checkedAt;

  if (
    !force &&
    gcbaCortesCache &&
    now - gcbaCortesCache.fetchedAtMs < GCBA_CORTES_CACHE_TTL_MS
  ) {
    rows = gcbaCortesCache.rows;
    successAt = gcbaCortesCache.lastSuccessAt;
  } else {
    try {
      const url = `${GCBA_CORTES_URL}?client_id=${encodeURIComponent(
        clientId
      )}&client_secret=${encodeURIComponent(clientSecret)}`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(8000),
        headers: { Accept: 'application/json', 'User-Agent': 'AlertaEnTuBarrio/2.0' },
      });
      if (!res.ok) throw new Error(`GCBA Tránsito HTTP ${res.status}`);
      const json = (await res.json()) as GcbaCorteRaw[] | { cortes?: GcbaCorteRaw[] };
      rows = Array.isArray(json) ? json : json.cortes ?? [];
      gcbaCortesCache = {
        rows,
        fetchedAtMs: now,
        lastCheckedAt: checkedAt,
        lastSuccessAt: checkedAt,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error de conexión';
      return {
        status: 'unavailable',
        lastCheckedAt: checkedAt,
        lastSuccessAt: gcbaCortesCache?.lastSuccessAt ?? null,
        publications: [],
        note: `No se pudo consultar la API de cortes de tránsito GCBA (${msg}).`,
      };
    }
  }

  const targetBarrio = normalizeKey(location.localidadName);
  const publications: CivicPublication[] = [];

  for (const row of rows) {
    if (!isActiveClosureByWindow(row.fecha_fin, now)) continue;
    const rowBarrio = normalizeKey(cleanText(row.barrio));
    const lat = Number(row.lat);
    const lng = Number(row.lon ?? row.lng);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);
    const nearByCoords =
      hasCoords && haversineKm(location.coordinates, { lat, lng }) <= 3;

    if (
      targetBarrio &&
      rowBarrio &&
      !rowBarrio.includes(targetBarrio) &&
      !targetBarrio.includes(rowBarrio) &&
      !nearByCoords
    ) {
      continue;
    }

    const calle = cleanText(row.calle) || 'Calzada afectada';
    const entre = cleanText(row.entre);
    const tipo = cleanText(row.tipo) || 'Corte / obra vial';
    const motivo = cleanText(row.motivo || row.descripcion);

    publications.push({
      id: `gcba-corte-${row.id ?? Buffer.from(calle).toString('base64url').slice(0, 10)}`,
      title: `${tipo}: ${calle}${entre ? ` (${entre})` : ''}`,
      description:
        motivo ||
        `Afectación de tránsito informada por la API oficial de Movilidad GCBA en ${cleanText(row.barrio) || location.localidadName}.`,
      category: 'cortes',
      severity: /total/i.test(tipo) ? 'urgente' : 'precaucion',
      verificationTier: 'official',
      geographicScope: 'local_specific',
      locationLabel: `${cleanText(row.barrio) || location.localidadName}, CABA`,
      coordinates: hasCoords ? { lat, lng } : undefined,
      coordinateSource: hasCoords ? 'GCBA Tránsito API' : undefined,
      publishedAt: row.fecha_inicio ?? null,
      publishedLabel: row.fecha_inicio
        ? `Inicio ${new Date(row.fecha_inicio).toLocaleDateString('es-AR')}`
        : 'Corte activo informado por GCBA',
      lastCheckedAt: checkedAt,
      expiresAt: row.fecha_fin ?? null,
      freshness: 'vigente',
      validityLabel: row.fecha_fin
        ? `Vigente hasta ${new Date(row.fecha_fin).toLocaleDateString('es-AR')}`
        : 'Vigencia informada por GCBA',
      sourceId: 'gcba-transito-cortes',
      sourceName: 'GCBA · API de Tránsito y Cortes',
      sourceAgency: 'Secretaría de Transporte y Obras Públicas (GCBA)',
      sourceUrl:
        'https://buenosaires.gob.ar/desarrollourbano/transporte/apitransporte',
    });
  }

  return {
    status: 'ok',
    lastCheckedAt: checkedAt,
    lastSuccessAt: successAt,
    publications: publications.slice(0, 15),
    note: `API oficial de cortes GCBA consultada (${publications.length} cortes vigentes filtrados para ${location.localidadName}).`,
  };
}

export interface WorksAndUtilitiesResult {
  subePlaces: DirectoryPlace[];
  subeStatus: SourceHealthStatus;
  subeLastCheckedAt: string;
  subeLastSuccessAt: string | null;
  subeNote: string;
  gcbaCortesPublications: CivicPublication[];
  gcbaCortesStatus: SourceHealthStatus;
  gcbaCortesLastCheckedAt: string;
  gcbaCortesLastSuccessAt: string | null;
  gcbaCortesNote: string;
  aysaApplies: boolean;
}

export async function queryWorksAndUtilitiesForLocation(
  location: ResolvedLocation,
  jurisdiction: JurisdictionContext,
  force = false
): Promise<WorksAndUtilitiesResult> {
  const [subeSettled, gcbaSettled] = await Promise.allSettled([
    loadSubeTerminals(force),
    jurisdiction.isCaba
      ? queryGcbaTransitoCortes(location, force)
      : Promise.resolve(null),
  ]);

  const fallbackNow = new Date().toISOString();
  const subeRes: SubeCache =
    subeSettled.status === 'fulfilled'
      ? subeSettled.value
      : {
          entries: [],
          status: 'unavailable',
          fetchedAtMs: Date.now(),
          lastCheckedAt: fallbackNow,
          lastSuccessAt: null,
          note: 'No se pudo consultar Terminales Automáticas SUBE.',
        };

  const nearbySube: DirectoryPlace[] = subeRes.entries
    .map((entry) => ({
      entry,
      distKm: haversineKm(location.coordinates, entry.coordinates),
    }))
    .filter((x) => x.distKm <= 5)
    .sort((a, b) => a.distKm - b.distKm)
    .slice(0, 8)
    .map(({ entry, distKm }) => ({
      id: entry.id,
      name: entry.name,
      category: 'transporte',
      placeKind: 'service_place',
      subcategory: `Terminal Automática SUBE (${entry.placeType})`,
      description: `Acreditación de carga y consulta de saldo SUBE (${entry.modality}) · A ${distKm.toFixed(1)} km de ${location.localidadName}.`,
      addressLabel: entry.address,
      localidadName: entry.localidad || location.localidadName,
      partidoName: entry.partido || location.partidoName,
      coordinates: entry.coordinates,
      verificationTier: 'official',
      sourceId: 'transporte-nacion-sube',
      sourceName: 'Secretaría de Transporte de la Nación · SUBE',
      sourceAgency: 'Secretaría de Transporte de la Nación',
      sourceUrl: SUBE_DATASET_URL,
      geographicCoverage: 'Red Nacional SUBE (Argentina)',
      verifiedAt: '2019-10 (Padrón oficial Transporte Nación)',
      lastCheckedAt: subeRes.lastCheckedAt,
    }));

  const gcbaVal = gcbaSettled.status === 'fulfilled' ? gcbaSettled.value : null;

  return {
    subePlaces: nearbySube,
    subeStatus: subeRes.status,
    subeLastCheckedAt: subeRes.lastCheckedAt,
    subeLastSuccessAt: subeRes.lastSuccessAt,
    subeNote: subeRes.note,
    gcbaCortesPublications: gcbaVal?.publications ?? [],
    gcbaCortesStatus: gcbaVal?.status ?? 'reference_only',
    gcbaCortesLastCheckedAt: gcbaVal?.lastCheckedAt ?? fallbackNow,
    gcbaCortesLastSuccessAt: gcbaVal?.lastSuccessAt ?? null,
    gcbaCortesNote:
      gcbaVal?.note ??
      'API de cortes de tránsito exclusiva de la Ciudad Autónoma de Buenos Aires.',
    aysaApplies: isAysaConcessionArea(location, jurisdiction.isCaba),
  };
}
