import type {
  CivicPublication,
  Coordinates,
  DirectoryPlace,
  ResolvedLocation,
  SourceHealthStatus,
} from '../../src/types.ts';

const CKAN_BASE = 'https://catalogo.datos.gba.gob.ar/api/3/action/datastore_search';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ERROR_RETRY_TTL_MS = 2 * 60 * 1000;

export const PBA_DATASETS = {
  salud: {
    resourceId: 'c52f9497-9eab-4ecd-a382-b4e4c6033a02',
    url: 'https://catalogo.datos.gba.gob.ar/dataset/establecimientos-salud',
  },
  educacion: {
    resourceId: '3951210e-7e0e-4fed-bbf1-0183e704c9ae',
    url: 'https://catalogo.datos.gba.gob.ar/dataset/establecimientos-educativos',
  },
  cultura: {
    resourceId: 'f50c21a4-5fad-423b-9a9b-271e424c72e5',
    url: 'https://catalogo.datos.gba.gob.ar/dataset/establecimientos-culturales',
  },
  eventos: {
    resourceId: '97062c19-990c-4fb3-9fe5-32b39101f0be',
    url: 'https://catalogo.datos.gba.gob.ar/dataset/eventos-culturales',
  },
  comisarias: {
    resourceId: '8d31bb16-3489-4ede-9e63-072f7f17383d',
    url: 'https://catalogo.datos.gba.gob.ar/dataset/comisarias',
  },
  universidades: {
    resourceId: '4279f9f4-365b-4ce2-997c-5b83823f316b',
    url: 'https://catalogo.datos.gba.gob.ar/dataset/universidades',
  },
  vial: {
    resourceId: '400bead6-2916-4202-92d0-e9b79e8d0b42',
    url: 'https://catalogo.datos.gba.gob.ar/dataset/juzgados-seguridad-vial',
  },
  bapro: {
    resourceId: 'b6e51c67-7822-4239-a5e4-1e4387838f58',
    url: 'https://catalogo.datos.gba.gob.ar/dataset/sucursales-banco-provincia',
  },
} as const;

interface HealthRecord {
  id?: number;
  nor?: string;
  cat?: string;
  dom?: string;
  nba?: string;
  nde?: string;
  tel?: string;
  Esp?: string;
  Dep?: string;
  tes?: string;
  lat?: number;
  long?: number;
}

interface EduRecord {
  establecimiento_id?: number;
  establecimiento_nombre?: string;
  nivel?: string;
  tipo_organizacion?: string;
  sector?: string;
  municipio_nombre?: string;
  direccion?: string;
  telefono?: string;
  turnos?: string;
  latitud?: number;
  longitud?: number;
}

interface CulturaRecord {
  _id?: number;
  establecimiento_nombre?: string;
  establecimiento_tipo?: string;
  municipio_nombre?: string;
  direccion?: string;
  contacto?: string;
}

interface EventoRecord {
  _id?: number;
  evento_nombre?: string;
  evento_tipo?: string;
  municipio_nombre?: string;
  direccion?: string;
  fecha_realizacion?: string;
}

interface ComisariaRecord {
  _id?: number;
  dependencia?: string;
  direccion?: string;
  localidad?: string;
  telefono?: string;
  municipio_nombre?: string;
  latitud?: number;
  longitud?: number;
}

interface UniversidadRecord {
  _id?: number;
  nombre?: string;
  objeto?: string;
  municipio_nombre?: string;
  latitud?: number;
  longitud?: number;
}

interface JuzgadoVialRecord {
  _id?: number;
  juzgado?: string;
  tipo_juzgado?: string;
  domicilio?: string;
  teléfono?: string;
  telefono?: string;
  horario_atencion?: string;
  municipio_nombre?: string;
  latitud?: number;
  longitud?: number;
}

interface BaproRecord {
  _id?: number;
  nombre?: string;
  domicilio?: string;
  localidad?: string;
  horario?: string;
  telefono?: string;
  municipio_nombre?: string;
  latitud?: number;
  longitud?: number;
}

export interface PbaDirectoryResult {
  places: DirectoryPlace[];
  publications: CivicPublication[];
  healthStatus: SourceHealthStatus;
  eduStatus: SourceHealthStatus;
  culturaStatus: SourceHealthStatus;
  seguridadStatus: SourceHealthStatus;
  organismosStatus: SourceHealthStatus;
  lastCheckedAt: string;
  healthNote: string;
  eduNote: string;
  culturaNote: string;
  seguridadNote: string;
  organismosNote: string;
}

const pbaCache = new Map<
  string,
  { result: PbaDirectoryResult; fetchedAtMs: number; hasDegradation: boolean }
>();

export function clearPbaCacheForTest(): void {
  pbaCache.clear();
}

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

function cleanText(raw: unknown): string {
  if (typeof raw === 'number') return String(raw);
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim();
}

function safeCoord(lat: unknown, lng: unknown): Coordinates | undefined {
  const nLat = typeof lat === 'number' ? lat : Number(lat);
  const nLng = typeof lng === 'number' ? lng : Number(lng);
  if (
    !Number.isFinite(nLat) ||
    !Number.isFinite(nLng) ||
    nLat < -42 ||
    nLat > -33 ||
    nLng < -64 ||
    nLng > -56
  ) {
    return undefined;
  }
  return { lat: nLat, lng: nLng };
}

async function queryCkanByMunicipio<T extends { municipio_nombre?: string }>(
  resourceId: string,
  municipioName: string,
  limit = 20,
  extraFilters: Record<string, string> = {}
): Promise<T[]> {
  const filters = { municipio_nombre: municipioName, ...extraFilters };
  const exactUrl = `${CKAN_BASE}?resource_id=${resourceId}&filters=${encodeURIComponent(
    JSON.stringify(filters)
  )}&limit=${limit}`;

  const res = await fetch(exactUrl, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: 'application/json', 'User-Agent': 'AlertaEnTuBarrio/2.0' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const json = (await res.json()) as { result?: { records?: T[] } };
  const exactRecords = json.result?.records ?? [];
  if (exactRecords.length > 0) return exactRecords;

  // Fallback query without accent sensitivity, strictly matched by normalized municipio_nombre
  const targetNorm = normalizeKey(municipioName);
  const qUrl = `${CKAN_BASE}?resource_id=${resourceId}&q=${encodeURIComponent(
    targetNorm
  )}&limit=150`;
  const qRes = await fetch(qUrl, {
    signal: AbortSignal.timeout(7000),
    headers: { Accept: 'application/json', 'User-Agent': 'AlertaEnTuBarrio/2.0' },
  });
  if (!qRes.ok) return [];
  const qJson = (await qRes.json()) as { result?: { records?: T[] } };
  return (qJson.result?.records ?? [])
    .filter((r) => normalizeKey(cleanText(r.municipio_nombre)) === targetNorm)
    .slice(0, limit);
}

async function fetchPbaHealthPlaces(
  location: ResolvedLocation,
  checkedAt: string
): Promise<{ places: DirectoryPlace[]; status: SourceHealthStatus; note: string }> {
  try {
    const targetKey = normalizeKey(location.partidoName);
    const partidoUpper = targetKey.toUpperCase();
    const url = `${CKAN_BASE}?resource_id=${
      PBA_DATASETS.salud.resourceId
    }&filters=${encodeURIComponent(JSON.stringify({ nde: partidoUpper }))}&limit=60`;

    const res = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json', 'User-Agent': 'AlertaEnTuBarrio/2.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const json = (await res.json()) as { result?: { records?: HealthRecord[] } };
    let records = json.result?.records ?? [];
    if (records.length === 0) {
      const qRes = await fetch(
        `${CKAN_BASE}?resource_id=${PBA_DATASETS.salud.resourceId}&q=${encodeURIComponent(
          targetKey
        )}&limit=150`,
        {
          signal: AbortSignal.timeout(7000),
          headers: { Accept: 'application/json', 'User-Agent': 'AlertaEnTuBarrio/2.0' },
        }
      );
      if (qRes.ok) {
        const qJson = (await qRes.json()) as { result?: { records?: HealthRecord[] } };
        records = (qJson.result?.records ?? []).filter(
          (r) => normalizeKey(r.nde ?? '') === targetKey
        );
      }
    }

    const targetLocKey = normalizeKey(location.localidadName);
    const sorted = [...records].sort((a, b) => {
      const aMatch = normalizeKey(a.nba ?? '').includes(targetLocKey) ? 0 : 1;
      const bMatch = normalizeKey(b.nba ?? '').includes(targetLocKey) ? 0 : 1;
      return aMatch - bMatch;
    });

    const places: DirectoryPlace[] = sorted.slice(0, 18).map((rec, idx) => {
      const catRaw = cleanText(rec.cat).toUpperCase();
      const isHospital = catRaw.includes('HOSPITAL') || catRaw.includes('MATERNIDAD');
      const nombre = titleCase(cleanText(rec.nor) || 'Establecimiento de salud');
      const barrio = titleCase(cleanText(rec.nba) || location.localidadName);
      const partido = titleCase(cleanText(rec.nde) || location.partidoName);
      const address = titleCase(cleanText(rec.dom) || `${barrio}, ${partido}`);
      const dep = cleanText(rec.tes || rec.Dep);
      const esp = cleanText(rec.Esp);

      return {
        id: `pba-salud-${rec.id ?? idx}`,
        name: nombre,
        category: isHospital ? 'hospital' : 'centro_salud',
        subcategory: catRaw || 'Salud pública',
        description: [
          dep ? `Dependencia ${dep}` : 'Establecimiento público de salud',
          esp ? `Especialidad principal: ${titleCase(esp)}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        addressLabel: address,
        localidadName: barrio,
        partidoName: partido,
        phone: cleanText(rec.tel) || undefined,
        coordinates: safeCoord(rec.lat, rec.long),
        verificationTier: 'official',
        sourceId: 'pba-salud',
        sourceName: 'Datos Abiertos PBA · Ministerio de Salud',
        sourceAgency: 'Ministerio de Salud PBA',
        sourceUrl: PBA_DATASETS.salud.url,
        geographicCoverage: 'Provincia de Buenos Aires',
        verifiedAt: '2025 (Padrón oficial PBA)',
        lastCheckedAt: checkedAt,
      };
    });

    return {
      places,
      status: 'ok',
      note: `${places.length} establecimientos públicos de salud consultados para ${location.partidoName} en catalogo.datos.gba.gob.ar.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    return {
      places: [],
      status: 'unavailable',
      note: `No se pudo consultar el padrón de salud PBA (${msg}).`,
    };
  }
}

async function fetchPbaEduPlaces(
  location: ResolvedLocation,
  checkedAt: string
): Promise<{ places: DirectoryPlace[]; status: SourceHealthStatus; note: string }> {
  try {
    const targetMuni = location.municipioName || location.partidoName;
    const records = await queryCkanByMunicipio<EduRecord>(
      PBA_DATASETS.educacion.resourceId,
      targetMuni,
      18,
      { sector: 'Estatal' }
    );

    const estatalOnly = records.filter(
      (r) => !r.sector || normalizeKey(r.sector) === 'estatal'
    );

    const places: DirectoryPlace[] = estatalOnly.slice(0, 12).map((rec, idx) => {
      const name = cleanText(rec.establecimiento_nombre) || 'Institución educativa';
      const nivel = cleanText(rec.nivel) || 'Educación oficial';
      const address = titleCase(cleanText(rec.direccion) || location.partidoName);
      const turns = cleanText(rec.turnos);

      return {
        id: `pba-edu-${rec.establecimiento_id ?? idx}`,
        name,
        category: 'educacion',
        subcategory: nivel,
        description: `${cleanText(rec.tipo_organizacion) || nivel} · Sector ${
          cleanText(rec.sector) || 'Estatal'
        }`,
        addressLabel: address,
        localidadName: location.localidadName,
        partidoName: cleanText(rec.municipio_nombre) || location.partidoName,
        phone: cleanText(rec.telefono) || undefined,
        hoursLabel: turns ? `Turnos: ${titleCase(turns)}` : undefined,
        coordinates: safeCoord(rec.latitud, rec.longitud),
        verificationTier: 'official',
        sourceId: 'pba-educacion',
        sourceName: 'Datos Abiertos PBA · Dir. Gral. de Cultura y Educación',
        sourceAgency: 'Dirección General de Cultura y Educación PBA',
        sourceUrl: PBA_DATASETS.educacion.url,
        geographicCoverage: 'Provincia de Buenos Aires',
        verifiedAt: '2026 (Padrón oficial DGCyE)',
        lastCheckedAt: checkedAt,
      };
    });

    return {
      places,
      status: 'ok',
      note: `${places.length} establecimientos educativos estatales consultados para ${location.partidoName}.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    return {
      places: [],
      status: 'unavailable',
      note: `No se pudo consultar el padrón educativo PBA (${msg}).`,
    };
  }
}

async function fetchPbaCulturaAndEventos(
  location: ResolvedLocation,
  checkedAt: string
): Promise<{
  places: DirectoryPlace[];
  publications: CivicPublication[];
  status: SourceHealthStatus;
  note: string;
}> {
  const targetMuni = location.municipioName || location.partidoName;
  const [cultRes, evRes] = await Promise.allSettled([
    queryCkanByMunicipio<CulturaRecord>(
      PBA_DATASETS.cultura.resourceId,
      targetMuni,
      14
    ),
    queryCkanByMunicipio<EventoRecord>(
      PBA_DATASETS.eventos.resourceId,
      targetMuni,
      10
    ),
  ]);

  const places: DirectoryPlace[] = [];
  const publications: CivicPublication[] = [];
  const anyOk = cultRes.status === 'fulfilled' || evRes.status === 'fulfilled';

  if (cultRes.status === 'fulfilled') {
    for (const [idx, rec] of cultRes.value.entries()) {
      const name = cleanText(rec.establecimiento_nombre);
      if (!name) continue;
      const tipo = cleanText(rec.establecimiento_tipo) || 'Espacio cultural';
      const contacto = cleanText(rec.contacto);
      places.push({
        id: `pba-cultura-${rec._id ?? idx}`,
        name: titleCase(name),
        category: 'cultura',
        subcategory: titleCase(tipo),
        description: `${titleCase(tipo)} registrado en el padrón oficial del Instituto Cultural PBA.`,
        addressLabel: cleanText(rec.direccion) || location.partidoName,
        localidadName: location.localidadName,
        partidoName: cleanText(rec.municipio_nombre) || location.partidoName,
        phone: contacto && /\d/.test(contacto) ? contacto : undefined,
        verificationTier: 'official',
        sourceId: 'pba-cultura',
        sourceName: 'Datos Abiertos PBA · Instituto Cultural',
        sourceAgency: 'Instituto Cultural de la Provincia de Buenos Aires',
        sourceUrl: PBA_DATASETS.cultura.url,
        geographicCoverage: 'Provincia de Buenos Aires',
        verifiedAt: '2026-11 (Padrón oficial PBA)',
        lastCheckedAt: checkedAt,
      });
    }
  }

  if (evRes.status === 'fulfilled') {
    for (const [idx, rec] of evRes.value.entries()) {
      const name = cleanText(rec.evento_nombre);
      if (!name) continue;
      const tipo = cleanText(rec.evento_tipo) || 'Actividad cultural';
      const fecha = cleanText(rec.fecha_realizacion) || 'Agenda provincial';
      const dir = cleanText(rec.direccion);
      publications.push({
        id: `pba-evento-${rec._id ?? idx}`,
        title: titleCase(name),
        description: `${titleCase(tipo)} en ${
          cleanText(rec.municipio_nombre) || location.partidoName
        }${dir ? ` · Lugar: ${dir}` : ''}. Registro de agenda cultural abierta (confirmar horarios en el Instituto Cultural).`,
        category: 'eventos',
        severity: 'informativo',
        verificationTier: 'official',
        geographicScope: 'jurisdiction_general',
        locationLabel: `${cleanText(rec.municipio_nombre) || location.partidoName}, Buenos Aires`,
        publishedAt: null,
        publishedLabel: `Referencia: ${fecha}`,
        lastCheckedAt: checkedAt,
        freshness: 'reciente',
        validityLabel: 'Agenda cultural abierta (no tiempo real)',
        sourceId: 'pba-cultura',
        sourceName: 'Datos Abiertos PBA · Eventos Culturales',
        sourceAgency: 'Instituto Cultural de la Provincia de Buenos Aires',
        sourceUrl: PBA_DATASETS.eventos.url,
        geographicCoverage: 'Provincia de Buenos Aires',
      });
    }
  }

  const okCount =
    (cultRes.status === 'fulfilled' ? 1 : 0) +
    (evRes.status === 'fulfilled' ? 1 : 0);
  const culturaStatus: SourceHealthStatus =
    okCount === 2 ? 'ok' : okCount === 1 ? 'degraded' : 'unavailable';

  return {
    places,
    publications,
    status: culturaStatus,
    note:
      culturaStatus === 'ok'
        ? `${places.length} espacios culturales y ${publications.length} registros de agenda cultural consultados para ${location.partidoName}.`
        : culturaStatus === 'degraded'
        ? `Consulta parcial del catálogo cultural PBA (${okCount}/2 datasets respondieron: ${places.length} espacios y ${publications.length} eventos para ${location.partidoName}).`
        : 'No se pudo consultar el catálogo cultural PBA en catalogo.datos.gba.gob.ar.',
  };
}

async function fetchPbaSeguridad(
  location: ResolvedLocation,
  checkedAt: string
): Promise<{ places: DirectoryPlace[]; status: SourceHealthStatus; note: string }> {
  try {
    const targetMuni = location.municipioName || location.partidoName;
    const records = await queryCkanByMunicipio<ComisariaRecord>(
      PBA_DATASETS.comisarias.resourceId,
      targetMuni,
      16
    );

    const targetLocKey = normalizeKey(location.localidadName);
    const sorted = [...records].sort((a, b) => {
      const aMatch = normalizeKey(cleanText(a.localidad)).includes(targetLocKey)
        ? 0
        : 1;
      const bMatch = normalizeKey(cleanText(b.localidad)).includes(targetLocKey)
        ? 0
        : 1;
      return aMatch - bMatch;
    });

    const places: DirectoryPlace[] = sorted.slice(0, 12).map((rec, idx) => {
      const name = cleanText(rec.dependencia) || 'Dependencia policial PBA';
      const loc = cleanText(rec.localidad) || location.localidadName;
      return {
        id: `pba-comi-${rec._id ?? idx}`,
        name: titleCase(name),
        category: 'seguridad',
        subcategory: 'Comisaría · Policía PBA',
        description: `Dependencia del Ministerio de Seguridad de la Provincia de Buenos Aires en ${titleCase(
          loc
        )}.`,
        addressLabel: titleCase(cleanText(rec.direccion) || loc),
        localidadName: titleCase(loc),
        partidoName: cleanText(rec.municipio_nombre) || location.partidoName,
        phone: cleanText(rec.telefono) || undefined,
        coordinates: safeCoord(rec.latitud, rec.longitud),
        verificationTier: 'official',
        sourceId: 'pba-seguridad',
        sourceName: 'Datos Abiertos PBA · Ministerio de Seguridad',
        sourceAgency: 'Ministerio de Seguridad PBA',
        sourceUrl: PBA_DATASETS.comisarias.url,
        geographicCoverage: 'Provincia de Buenos Aires',
        verifiedAt: '2026-06 (Padrón oficial PBA)',
        lastCheckedAt: checkedAt,
      };
    });

    return {
      places,
      status: 'ok',
      note: `${places.length} comisarías/dependencias consultadas para ${location.partidoName} en datos.gba.gob.ar.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    return {
      places: [],
      status: 'unavailable',
      note: `No se pudo consultar el padrón de comisarías PBA (${msg}).`,
    };
  }
}

async function fetchPbaOrganismos(
  location: ResolvedLocation,
  checkedAt: string
): Promise<{ places: DirectoryPlace[]; status: SourceHealthStatus; note: string }> {
  const targetMuni = location.municipioName || location.partidoName;
  const [uniRes, vialRes, baproRes] = await Promise.allSettled([
    queryCkanByMunicipio<UniversidadRecord>(
      PBA_DATASETS.universidades.resourceId,
      targetMuni,
      8
    ),
    queryCkanByMunicipio<JuzgadoVialRecord>(
      PBA_DATASETS.vial.resourceId,
      targetMuni,
      6
    ),
    queryCkanByMunicipio<BaproRecord>(
      PBA_DATASETS.bapro.resourceId,
      targetMuni,
      10
    ),
  ]);

  const places: DirectoryPlace[] = [];
  const anyOk =
    uniRes.status === 'fulfilled' ||
    vialRes.status === 'fulfilled' ||
    baproRes.status === 'fulfilled';

  if (uniRes.status === 'fulfilled') {
    for (const [idx, rec] of uniRes.value.entries()) {
      const name = cleanText(rec.nombre);
      if (!name) continue;
      places.push({
        id: `pba-uni-${rec._id ?? idx}`,
        name,
        category: 'educacion',
        subcategory: cleanText(rec.objeto) || 'Sede universitaria',
        description: `Establecimiento universitario registrado en IDEBA / PBA (${
          cleanText(rec.municipio_nombre) || location.partidoName
        }).`,
        addressLabel: cleanText(rec.municipio_nombre) || location.partidoName,
        localidadName: location.localidadName,
        partidoName: cleanText(rec.municipio_nombre) || location.partidoName,
        coordinates: safeCoord(rec.latitud, rec.longitud),
        verificationTier: 'official',
        sourceId: 'pba-organismos',
        sourceName: 'Datos Abiertos PBA · Universidades (IDEBA)',
        sourceAgency: 'IDEBA / Provincia de Buenos Aires',
        sourceUrl: PBA_DATASETS.universidades.url,
        geographicCoverage: 'Provincia de Buenos Aires',
        verifiedAt: '2026-11 (Padrón oficial IDEBA)',
        lastCheckedAt: checkedAt,
      });
    }
  }

  if (vialRes.status === 'fulfilled') {
    for (const [idx, rec] of vialRes.value.entries()) {
      const name = cleanText(rec.juzgado);
      if (!name) continue;
      places.push({
        id: `pba-vial-${rec._id ?? idx}`,
        name,
        category: 'organismo',
        subcategory: cleanText(rec.tipo_juzgado) || 'Juzgado de faltas viales',
        description: `Juzgado administrativo de infracciones de tránsito del Ministerio de Transporte PBA.`,
        addressLabel: cleanText(rec.domicilio) || location.partidoName,
        localidadName: location.localidadName,
        partidoName: cleanText(rec.municipio_nombre) || location.partidoName,
        phone: cleanText(rec.teléfono ?? rec.telefono) || undefined,
        hoursLabel: cleanText(rec.horario_atencion) || undefined,
        coordinates: safeCoord(rec.latitud, rec.longitud),
        verificationTier: 'official',
        sourceId: 'pba-organismos',
        sourceName: 'Datos Abiertos PBA · Ministerio de Transporte',
        sourceAgency: 'Ministerio de Transporte PBA',
        sourceUrl: PBA_DATASETS.vial.url,
        geographicCoverage: 'Provincia de Buenos Aires',
        verifiedAt: '2026-11 (Padrón oficial PBA)',
        lastCheckedAt: checkedAt,
      });
    }
  }

  if (baproRes.status === 'fulfilled') {
    for (const [idx, rec] of baproRes.value.entries()) {
      const name = cleanText(rec.nombre);
      if (!name) continue;
      places.push({
        id: `pba-bapro-${rec._id ?? idx}`,
        name: `Banco Provincia · ${titleCase(name)}`,
        category: 'organismo',
        subcategory: 'Sucursal Banco Provincia',
        description: `Sucursal oficial del Banco de la Provincia de Buenos Aires en ${
          titleCase(cleanText(rec.localidad) || location.partidoName)
        }.`,
        addressLabel: titleCase(cleanText(rec.domicilio) || location.partidoName),
        localidadName: titleCase(cleanText(rec.localidad) || location.localidadName),
        partidoName: cleanText(rec.municipio_nombre) || location.partidoName,
        phone: cleanText(rec.telefono) || undefined,
        hoursLabel: cleanText(rec.horario) || undefined,
        coordinates: safeCoord(rec.latitud, rec.longitud),
        verificationTier: 'official',
        sourceId: 'pba-organismos',
        sourceName: 'Datos Abiertos PBA · Banco Provincia',
        sourceAgency: 'Banco de la Provincia de Buenos Aires',
        sourceUrl: PBA_DATASETS.bapro.url,
        geographicCoverage: 'Provincia de Buenos Aires',
        verifiedAt: '2026-06 (Padrón oficial BAPRO)',
        lastCheckedAt: checkedAt,
      });
    }
  }

  const orgOkCount =
    (uniRes.status === 'fulfilled' ? 1 : 0) +
    (vialRes.status === 'fulfilled' ? 1 : 0) +
    (baproRes.status === 'fulfilled' ? 1 : 0);
  const orgStatus: SourceHealthStatus =
    orgOkCount === 3 ? 'ok' : orgOkCount > 0 ? 'degraded' : 'unavailable';

  return {
    places,
    status: orgStatus,
    note:
      orgStatus === 'ok'
        ? `${places.length} sedes universitarias, juzgados viales y sucursales Banco Provincia consultadas para ${location.partidoName}.`
        : orgStatus === 'degraded'
        ? `Consulta parcial de organismos PBA (${orgOkCount}/3 datasets respondieron; ${places.length} registros para ${location.partidoName}).`
        : 'No se pudo consultar el catálogo de organismos y servicios PBA.',
  };
}

export async function queryPbaDirectoryForLocation(
  location: ResolvedLocation,
  force = false
): Promise<PbaDirectoryResult> {
  const key = normalizeKey(`${location.partidoName}:${location.localidadName}`);
  const now = Date.now();
  const cached = pbaCache.get(key);
  const effectiveTtl = cached?.hasDegradation ? ERROR_RETRY_TTL_MS : CACHE_TTL_MS;
  if (!force && cached && now - cached.fetchedAtMs < effectiveTtl) {
    return cached.result;
  }

  const checkedAt = new Date().toISOString();
  const [healthS, eduS, culturaS, seguridadS, organismosS] = await Promise.allSettled([
    fetchPbaHealthPlaces(location, checkedAt),
    fetchPbaEduPlaces(location, checkedAt),
    fetchPbaCulturaAndEventos(location, checkedAt),
    fetchPbaSeguridad(location, checkedAt),
    fetchPbaOrganismos(location, checkedAt),
  ]);

  const emptySection = (note: string) => ({
    places: [] as DirectoryPlace[],
    status: 'unavailable' as const,
    note,
  });

  const health =
    healthS.status === 'fulfilled'
      ? healthS.value
      : emptySection('No se pudo consultar el dataset de salud PBA.');
  const edu =
    eduS.status === 'fulfilled'
      ? eduS.value
      : emptySection('No se pudo consultar el dataset educativo PBA.');
  const cultura =
    culturaS.status === 'fulfilled'
      ? culturaS.value
      : {
          places: [] as DirectoryPlace[],
          publications: [] as CivicPublication[],
          status: 'unavailable' as const,
          note: 'No se pudo consultar el dataset cultural PBA.',
        };
  const seguridad =
    seguridadS.status === 'fulfilled'
      ? seguridadS.value
      : emptySection('No se pudo consultar el dataset de comisarías PBA.');
  const organismos =
    organismosS.status === 'fulfilled'
      ? organismosS.value
      : emptySection('No se pudo consultar el catálogo de organismos PBA.');

  const result: PbaDirectoryResult = {
    places: [
      ...health.places,
      ...edu.places,
      ...cultura.places,
      ...seguridad.places,
      ...organismos.places,
    ],
    publications: cultura.publications,
    healthStatus: health.status,
    eduStatus: edu.status,
    culturaStatus: cultura.status,
    seguridadStatus: seguridad.status,
    organismosStatus: organismos.status,
    lastCheckedAt: checkedAt,
    healthNote: health.note,
    eduNote: edu.note,
    culturaNote: cultura.note,
    seguridadNote: seguridad.note,
    organismosNote: organismos.note,
  };

  const hasDegradation = [
    result.healthStatus,
    result.eduStatus,
    result.culturaStatus,
    result.seguridadStatus,
    result.organismosStatus,
  ].some((status) => status !== 'ok');

  pbaCache.set(key, { result, fetchedAtMs: now, hasDegradation });
  return result;
}
