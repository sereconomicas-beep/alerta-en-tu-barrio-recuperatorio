
import type {
  PartidoOption,
  ProvinceOption,
  ResolvedLocation,
  StreetOption,
} from '../src/types.ts';

const GEOREF_BASE = 'https://apis.datos.gob.ar/georef/api';
const REQUEST_HEADERS = {
  'User-Agent': 'AlertaEnTuBarrio/2.0 (Plataforma-Civica-Local)',
  Accept: 'application/json',
};

export class LocationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LocationValidationError';
  }
}

export class GeorefUpstreamError extends Error {
  constructor(message = 'El servicio externo de ubicaciones (Georef) no está disponible en este momento.') {
    super(message);
    this.name = 'GeorefUpstreamError';
  }
}

interface GeorefLocalidadRow {
  id: string;
  nombre: string;
  categoria?: string;
  centroide?: { lat: number; lon: number };
  provincia?: { id: string; nombre: string };
  departamento?: { id: string; nombre: string };
  municipio?: { id: string; nombre: string };
  localidad_censal?: { id: string; nombre: string };
}

interface GeorefCalleRow {
  id: string;
  nombre: string;
  categoria?: string;
  altura?: {
    inicio?: { izquierda?: number; derecha?: number };
    fin?: { izquierda?: number; derecha?: number };
  };
}

let provincesCache: { data: ProvinceOption[]; fetchedAtMs: number } | null = null;
const partidosCache = new Map<
  string,
  { data: PartidoOption[]; fetchedAtMs: number }
>();
const callesCache = new Map<
  string,
  { data: StreetOption[]; fetchedAtMs: number }
>();

let georefLastSuccessAt: string | null = null;
let georefLastCheckedAt: string | null = null;
let georefLastStatus: 'ok' | 'unavailable' = 'ok';

const TTL_CATALOG_MS = 12 * 60 * 60 * 1000;
const TTL_CALLES_MS = 6 * 60 * 60 * 1000;

function sanitizeQueryParam(raw: string, maxLen = 64): string {
  return raw
    .replace(/[^\p{L}\p{N}\s.,-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function recordGeorefSuccess() {
  const now = new Date().toISOString();
  georefLastCheckedAt = now;
  georefLastSuccessAt = now;
  georefLastStatus = 'ok';
}

function recordGeorefFailure(context: string, err: unknown) {
  georefLastCheckedAt = new Date().toISOString();
  georefLastStatus = 'unavailable';
  console.error(`[georef] Fallo en ${context}:`, err);
}

export function getGeorefHealthSnapshot() {
  return {
    status: georefLastStatus,
    lastCheckedAt: georefLastCheckedAt ?? new Date().toISOString(),
    lastSuccessAt: georefLastSuccessAt,
  };
}

function normalizeGeorefRow(
  row: GeorefLocalidadRow,
  source: 'manual' | 'gps'
): ResolvedLocation | null {
  if (!row.centroide || !row.provincia) return null;
  const partidoName =
    row.municipio?.nombre ||
    row.departamento?.nombre ||
    row.nombre;

  return {
    id: row.id,
    provinceId: row.provincia.id,
    provinceName: row.provincia.nombre,
    partidoId: row.departamento?.id,
    partidoName,
    municipioId: row.municipio?.id,
    municipioName: row.municipio?.nombre,
    localidadCensalId: row.localidad_censal?.id,
    localidadName: row.nombre,
    coordinates: {
      lat: row.centroide.lat,
      lng: row.centroide.lon,
    },
    source,
  };
}

export async function getProvinces(): Promise<ProvinceOption[]> {
  const now = Date.now();
  if (provincesCache && now - provincesCache.fetchedAtMs < TTL_CATALOG_MS) {
    return provincesCache.data;
  }

  try {
    const res = await fetch(
      `${GEOREF_BASE}/provincias?campos=id,nombre&orden=nombre&max=30`,
      {
        signal: AbortSignal.timeout(8000),
        headers: REQUEST_HEADERS,
      }
    );
    if (!res.ok) {
      throw new Error(`Georef provincias devolvió HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      provincias?: ProvinceOption[];
    };
    const raw = json.provincias ?? [];

    const priorityIds = new Set(['06', '02']);
    const priority = raw
      .filter((p) => priorityIds.has(p.id))
      .sort((a, b) => (a.id === '06' ? -1 : b.id === '06' ? 1 : 0));
    const others = raw.filter((p) => !priorityIds.has(p.id));
    const ordered = [...priority, ...others];

    provincesCache = { data: ordered, fetchedAtMs: now };
    recordGeorefSuccess();
    return ordered;
  } catch (err) {
    recordGeorefFailure('getProvinces', err);
    if (provincesCache) return provincesCache.data;
    throw new GeorefUpstreamError();
  }
}

export async function getPartidosByProvince(
  rawProvinceId: string
): Promise<PartidoOption[]> {
  const provinceId = sanitizeQueryParam(rawProvinceId, 10);
  if (!/^\d{2}$/.test(provinceId)) {
    throw new LocationValidationError('Código de provincia inválido.');
  }

  const now = Date.now();
  const cached = partidosCache.get(provinceId);
  if (cached && now - cached.fetchedAtMs < TTL_CATALOG_MS) {
    return cached.data;
  }

  try {
    const res = await fetch(
      `${GEOREF_BASE}/departamentos?provincia=${encodeURIComponent(
        provinceId
      )}&campos=id,nombre,centroide&orden=nombre&max=200`,
      {
        signal: AbortSignal.timeout(8000),
        headers: REQUEST_HEADERS,
      }
    );
    if (!res.ok) {
      throw new Error(`Georef departamentos devolvió HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      departamentos?: Array<{
        id: string;
        nombre: string;
        centroide?: { lat: number; lon: number };
      }>;
    };

    const list: PartidoOption[] = (json.departamentos ?? [])
      .map((d) => ({
        id: d.id,
        nombre: d.nombre,
        centroide: d.centroide
          ? { lat: d.centroide.lat, lng: d.centroide.lon }
          : undefined,
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));

    partidosCache.set(provinceId, { data: list, fetchedAtMs: now });
    recordGeorefSuccess();
    return list;
  } catch (err) {
    recordGeorefFailure('getPartidosByProvince', err);
    if (cached) return cached.data;
    throw new GeorefUpstreamError();
  }
}

export async function searchLocalidades(params: {
  query?: string;
  provinceId?: string;
  partidoId?: string;
}): Promise<ResolvedLocation[]> {
  const query = sanitizeQueryParam(params.query ?? '', 60);
  const provinceId = params.provinceId
    ? sanitizeQueryParam(params.provinceId, 10)
    : '';
  const partidoId = params.partidoId
    ? sanitizeQueryParam(params.partidoId, 12)
    : '';

  const search = new URLSearchParams({
    campos:
      'id,nombre,categoria,centroide,provincia,departamento,municipio,localidad_censal',
    max: partidoId || query.length < 2 ? '100' : '30',
    orden: 'nombre',
  });

  if (query.length >= 2) {
    search.set('nombre', query);
  }
  if (/^\d{2}$/.test(provinceId)) {
    search.set('provincia', provinceId);
  }
  if (/^\d{5}$/.test(partidoId)) {
    search.set('departamento', partidoId);
  }

  if (
    !search.has('nombre') &&
    !search.has('departamento') &&
    !search.has('provincia')
  ) {
    return [];
  }

  try {
    const res = await fetch(`${GEOREF_BASE}/localidades?${search.toString()}`, {
      signal: AbortSignal.timeout(8000),
      headers: REQUEST_HEADERS,
    });

    if (!res.ok) {
      throw new Error(`Georef localidades devolvió HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      localidades?: GeorefLocalidadRow[];
    };

    const results: ResolvedLocation[] = [];
    const seenKeys = new Set<string>();

    for (const row of json.localidades ?? []) {
      const mapped = normalizeGeorefRow(row, 'manual');
      if (!mapped) continue;
      const dedupeKey = `${mapped.provinceId}:${mapped.partidoName}:${mapped.localidadName}`.toLowerCase();
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      results.push(mapped);
    }

    const qNorm = query
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    results.sort((a, b) => {
      if (qNorm.length >= 2) {
        const aNorm = a.localidadName
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        const bNorm = b.localidadName
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        const aExact = aNorm === qNorm ? 0 : aNorm.startsWith(qNorm) ? 1 : 2;
        const bExact = bNorm === qNorm ? 0 : bNorm.startsWith(qNorm) ? 1 : 2;
        if (aExact !== bExact) return aExact - bExact;
      }
      return a.localidadName.localeCompare(b.localidadName, 'es');
    });

    recordGeorefSuccess();
    return results;
  } catch (err) {
    recordGeorefFailure('searchLocalidades', err);
    throw new GeorefUpstreamError();
  }
}

export async function searchCalles(params: {
  query: string;
  provinceId?: string;
  partidoId?: string;
  localidadCensalId?: string;
}): Promise<StreetOption[]> {
  const query = sanitizeQueryParam(params.query, 60);
  if (query.length < 2) return [];

  const provinceId = params.provinceId
    ? sanitizeQueryParam(params.provinceId, 10)
    : '';
  const partidoId = params.partidoId
    ? sanitizeQueryParam(params.partidoId, 12)
    : '';
  const localidadCensalId = params.localidadCensalId
    ? sanitizeQueryParam(params.localidadCensalId, 14)
    : '';

  const cacheKey = `${provinceId}:${partidoId}:${localidadCensalId}:${query.toLowerCase()}`;
  const now = Date.now();
  const cached = callesCache.get(cacheKey);
  if (cached && now - cached.fetchedAtMs < TTL_CALLES_MS) {
    return cached.data;
  }

  const sp = new URLSearchParams({
    nombre: query,
    campos: 'id,nombre,categoria,altura',
    max: '20',
  });
  if (/^\d{8}$/.test(localidadCensalId)) {
    sp.set('localidad_censal', localidadCensalId);
  } else if (/^\d{5}$/.test(partidoId)) {
    sp.set('departamento', partidoId);
  } else if (/^\d{2}$/.test(provinceId)) {
    sp.set('provincia', provinceId);
  }

  try {
    const res = await fetch(`${GEOREF_BASE}/calles?${sp.toString()}`, {
      signal: AbortSignal.timeout(7000),
      headers: REQUEST_HEADERS,
    });
    if (!res.ok) {
      throw new Error(`Georef calles devolvió HTTP ${res.status}`);
    }
    const json = (await res.json()) as { calles?: GeorefCalleRow[] };
    const seen = new Set<string>();
    const list: StreetOption[] = [];

    for (const c of json.calles ?? []) {
      const name = (c.nombre ?? '').trim();
      if (!name) continue;
      const dedupe = name.toLowerCase();
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);

      const minH = Math.min(
        c.altura?.inicio?.izquierda ?? Infinity,
        c.altura?.inicio?.derecha ?? Infinity
      );
      const maxH = Math.max(
        c.altura?.fin?.izquierda ?? 0,
        c.altura?.fin?.derecha ?? 0
      );

      list.push({
        id: c.id,
        nombre: name,
        categoria: c.categoria ?? 'CALLE',
        alturaInicio: Number.isFinite(minH) && minH > 0 ? minH : undefined,
        alturaFin: maxH > 0 ? maxH : undefined,
      });
    }

    callesCache.set(cacheKey, { data: list, fetchedAtMs: now });
    recordGeorefSuccess();
    return list;
  } catch (err) {
    recordGeorefFailure('searchCalles', err);
    if (cached) return cached.data;
    throw new GeorefUpstreamError();
  }
}

export async function reverseGeocodeLocation(
  lat: number,
  lng: number
): Promise<ResolvedLocation> {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -56 ||
    lat > -21 ||
    lng < -74 ||
    lng > -53
  ) {
    throw new LocationValidationError(
      'Las coordenadas están fuera del territorio argentino o no son válidas.'
    );
  }

  let json: {
    ubicacion?: {
      provincia?: { id: string; nombre: string };
      departamento?: { id: string; nombre: string };
      municipio?: { id: string; nombre: string };
      localidad_censal?: { id: string; nombre: string };
    };
  };

  try {
    const res = await fetch(
      `${GEOREF_BASE}/ubicacion?lat=${encodeURIComponent(
        lat.toFixed(6)
      )}&lon=${encodeURIComponent(lng.toFixed(6))}`,
      {
        signal: AbortSignal.timeout(8000),
        headers: REQUEST_HEADERS,
      }
    );

    if (!res.ok) {
      throw new Error(`Georef ubicación devolvió HTTP ${res.status}`);
    }

    json = (await res.json()) as typeof json;
  } catch (err) {
    recordGeorefFailure('reverseGeocodeLocation', err);
    throw new GeorefUpstreamError();
  }

  const u = json.ubicacion;
  if (!u?.provincia || !u?.departamento) {
    throw new LocationValidationError(
      'No se pudo identificar la jurisdicción para esas coordenadas.'
    );
  }

  recordGeorefSuccess();

  const candidates = await searchLocalidades({
    provinceId: u.provincia.id,
    partidoId: u.departamento.id,
    query: u.localidad_censal?.nombre ?? '',
  });

  if (candidates.length > 0) {
    let best = candidates[0];
    let bestDist = Infinity;
    for (const c of candidates) {
      const d =
        (c.coordinates.lat - lat) ** 2 + (c.coordinates.lng - lng) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return {
      ...best,
      localidadCensalId: best.localidadCensalId ?? u.localidad_censal?.id,
      barrioLabel: 'Ubicación GPS',
      coordinates: { lat, lng },
      source: 'gps',
    };
  }

  return {
    id: u.localidad_censal?.id || u.departamento.id,
    provinceId: u.provincia.id,
    provinceName: u.provincia.nombre,
    partidoId: u.departamento.id,
    partidoName: u.municipio?.nombre || u.departamento.nombre,
    municipioId: u.municipio?.id,
    municipioName: u.municipio?.nombre,
    localidadCensalId: u.localidad_censal?.id,
    localidadName:
      u.localidad_censal?.nombre || u.municipio?.nombre || u.departamento.nombre,
    coordinates: { lat, lng },
    source: 'gps',
  };
}