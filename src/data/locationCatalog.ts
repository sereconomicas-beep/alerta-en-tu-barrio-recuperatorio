import {
  AlertSeverity,
  CivicPublication,
  Coordinates,
  DirectoryCategory,
  GeographicScope,
  JurisdictionSource,
  PublicationCategory,
  ResolvedLocation,
  SourceHealthStatus,
  SourceIntegrationMethod,
  SourceJurisdictionGroup,
  SubZonePreset,
  VerificationTier,
} from '../types';

export const PILOT_LOCATIONS: ResolvedLocation[] = [
  {
    id: '0674901003',
    provinceId: '06',
    provinceName: 'Buenos Aires',
    partidoId: '06749',
    partidoName: 'San Fernando',
    municipioId: '060749',
    municipioName: 'San Fernando',
    localidadName: 'Virreyes',
    barrioLabel: 'Estación Virreyes',
    coordinates: { lat: -34.453752, lng: -58.55434 },
    source: 'pilot',
  },
  {
    id: '0680501010',
    provinceId: '06',
    provinceName: 'Buenos Aires',
    partidoId: '06805',
    partidoName: 'Tigre',
    municipioId: '060805',
    municipioName: 'Tigre',
    localidadName: 'Tigre',
    coordinates: { lat: -34.424813, lng: -58.575528 },
    source: 'pilot',
  },
  {
    id: '0603501002',
    provinceId: '06',
    provinceName: 'Buenos Aires',
    partidoId: '06035',
    partidoName: 'Avellaneda',
    municipioId: '060035',
    municipioName: 'Avellaneda',
    localidadName: 'Avellaneda',
    coordinates: { lat: -34.66383, lng: -58.362737 },
    source: 'pilot',
  },
  {
    id: '0644103015',
    provinceId: '06',
    provinceName: 'Buenos Aires',
    partidoId: '06441',
    partidoName: 'La Plata',
    municipioId: '060441',
    municipioName: 'La Plata',
    localidadName: 'La Plata',
    coordinates: { lat: -34.915496, lng: -57.947988 },
    source: 'pilot',
  },
  {
    id: '0209801001',
    provinceId: '02',
    provinceName: 'Ciudad Autónoma de Buenos Aires',
    partidoId: '02098',
    partidoName: 'Comuna 14',
    municipioId: '022098',
    municipioName: 'Comuna 14',
    localidadName: 'Palermo',
    coordinates: { lat: -34.581237, lng: -58.421015 },
    source: 'pilot',
  },
];

export const VIRREYES_SUBZONES: SubZonePreset[] = [
  {
    id: 'estacion',
    name: 'Estación Virreyes',
    shortName: 'Estación',
    referenceLabel: 'Línea Mitre (Ramal Tigre) · García Mansilla aprox.',
    description: 'Entorno ferroviario y paradas de colectivos sobre el corredor central.',
    center: { lat: -34.4506, lng: -58.5507 },
  },
  {
    id: 'avellaneda',
    name: 'Av. Avellaneda',
    shortName: 'Avellaneda',
    referenceLabel: 'Corredor Av. Nicolás Avellaneda',
    description: 'Eje comercial y de circulación central de Virreyes.',
    center: { lat: -34.4636, lng: -58.5762 },
  },
  {
    id: 'ruta202',
    name: 'Ruta 202 (Av. H. Yrigoyen)',
    shortName: 'Ruta 202',
    referenceLabel: 'Cruce Av. Avellaneda y Ruta Provincial 202',
    description: 'Eje transversal y límite oeste de la localidad.',
    center: { lat: -34.4678, lng: -58.5873 },
  },
  {
    id: 'acceso-tigre',
    name: 'Acceso Norte (Ramal Tigre)',
    shortName: 'Acceso Tigre',
    referenceLabel: 'Límite Virreyes Centro / Virreyes Oeste',
    description: 'Conexión vial directa con la Autopista Acceso Norte Ramal Tigre.',
    center: { lat: -34.4658, lng: -58.5855 },
  },
];

export const ALL_PUBLICATION_CATEGORIES: PublicationCategory[] = [
  'clima',
  'transporte',
  'cortes',
  'servicios',
  'noticias',
  'comercios',
  'eventos',
  'salud',
  'seguridad',
];

export const CATEGORY_LABELS: Record<PublicationCategory, string> = {
  clima: 'Alertas meteorológicas',
  transporte: 'Transporte',
  cortes: 'Cortes de calles',
  servicios: 'Servicios públicos',
  noticias: 'Noticias',
  comercios: 'Comercios',
  eventos: 'Eventos',
  salud: 'Salud',
  seguridad: 'Seguridad',
};

export const CATEGORY_DESCRIPTIONS: Record<PublicationCategory, string> = {
  clima: 'Alertas meteorológicas oficiales del Servicio Meteorológico Nacional (vía WMO CAP).',
  transporte: 'Trenes Argentinos, Red de Subtes (EMOVA), estaciones, ramales y avisos de movilidad.',
  cortes: 'Cortes de calles, desvíos de tránsito y obras en la vía pública.',
  servicios: 'Energía eléctrica (ENRE/OCEBA), agua (AySA), escuelas y espacios verdes.',
  noticias: 'Comunicados institucionales y novedades oficiales de la jurisdicción.',
  comercios: 'Comercios, farmacias y locales verificados de cercanía.',
  eventos: 'Actividades vecinales, cultura, ferias y propuestas comunitarias.',
  salud: 'Hospitales, centros de salud (C.A.P.S.) y comunicados sanitarios.',
  seguridad: 'Protección ciudadana, prevención y alertas de seguridad vial.',
};

export function mapPlaceCategoryToPreference(
  category: DirectoryCategory
): PublicationCategory {
  switch (category) {
    case 'hospital':
    case 'centro_salud':
      return 'salud';
    case 'transporte':
      return 'transporte';
    case 'farmacia':
    case 'comercio':
      return 'comercios';
    case 'cultura':
      return 'eventos';
    case 'seguridad':
      return 'seguridad';
    case 'espacio_verde':
    case 'educacion':
    case 'organismo':
    default:
      return 'servicios';
  }
}

export type LugaresFilterGroupId =
  | 'all'
  | 'farmacias'
  | 'salud'
  | 'escuelas'
  | 'transporte'
  | 'comercios'
  | 'espacios_verdes'
  | 'organismos'
  | 'cultura';

export interface LugaresFilterGroup {
  id: Exclude<LugaresFilterGroupId, 'all'>;
  label: string;
  categories: DirectoryCategory[];
}

export const LUGARES_FILTER_GROUPS: LugaresFilterGroup[] = [
  { id: 'farmacias', label: 'Farmacias', categories: ['farmacia'] },
  {
    id: 'salud',
    label: 'Hospitales y salud',
    categories: ['hospital', 'centro_salud'],
  },
  { id: 'escuelas', label: 'Escuelas', categories: ['educacion'] },
  {
    id: 'transporte',
    label: 'Transporte y estaciones',
    categories: ['transporte'],
  },
  { id: 'comercios', label: 'Comercios', categories: ['comercio'] },
  {
    id: 'espacios_verdes',
    label: 'Espacios verdes',
    categories: ['espacio_verde'],
  },
  {
    id: 'organismos',
    label: 'Organismos públicos',
    categories: ['organismo', 'seguridad'],
  },
  { id: 'cultura', label: 'Cultura', categories: ['cultura'] },
];

export const KNOWN_PHARMACY_BRANDS = [
  'Farmacity',
  'Farmaonline',
  'FarmaPlus',
  'Dr. Ahorro',
  'Openfarma',
  'Central Oeste',
  'Vantage',
] as const;

export function detectPharmacyBrand(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const norm = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (/\bfarmacity\b/.test(norm)) return 'Farmacity';
  if (/\bfarmaonline\b/.test(norm)) return 'Farmaonline';
  if (/\bfarmaplus\b/.test(norm) || /\bfarma\s+plus\b/.test(norm)) return 'FarmaPlus';
  if (/\bdr\.?\s*ahorro\b/.test(norm) || /\bdoctor\s+ahorro\b/.test(norm)) {
    return 'Dr. Ahorro';
  }
  if (/\bopenfarma\b/.test(norm)) return 'Openfarma';
  if (/\bcentral\s+oeste\b/.test(norm)) return 'Central Oeste';
  if (/\bvantage\b/.test(norm)) return 'Vantage';
  if (/\bsoy\s+tu\s+farmacia\b/.test(norm)) return 'Soy Tu Farmacia';
  if (/\bfarmacia\s+selma\b/.test(norm) || /\bselma\b/.test(norm)) return 'Selma';
  if (/\bzentner\b/.test(norm)) return 'Zentner';
  return undefined;
}

export function haversineKm(a: Coordinates, b: Coordinates): number {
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

export function formatDistanceLabel(km: number): string {
  if (!Number.isFinite(km)) return '';
  if (km < 1) {
    const meters = Math.max(10, Math.round((km * 1000) / 10) * 10);
    return `A ${meters} m`;
  }
  return `A ${km.toFixed(1)} km`;
}

export const SEVERITY_LABELS: Record<AlertSeverity, string> = {
  urgente: 'Urgente',
  precaucion: 'Precaución',
  resuelto: 'Resuelto',
  informativo: 'Informativo',
};

export const SEVERITY_PRIORITY_ORDER: Record<AlertSeverity, number> = {
  urgente: 0,
  precaucion: 1,
  resuelto: 2,
  informativo: 3,
};

export const SCOPE_PRIORITY_ORDER: Record<GeographicScope, number> = {
  local_specific: 0,
  corridor_regional: 1,
  jurisdiction_general: 2,
  general_national: 3,
};

export function comparePublicationsByPriority(
  a: Pick<CivicPublication, 'severity' | 'geographicScope' | 'publishedAt'>,
  b: Pick<CivicPublication, 'severity' | 'geographicScope' | 'publishedAt'>
): number {
  const sevDiff =
    SEVERITY_PRIORITY_ORDER[a.severity] - SEVERITY_PRIORITY_ORDER[b.severity];
  if (sevDiff !== 0) return sevDiff;

  const scopeDiff =
    SCOPE_PRIORITY_ORDER[a.geographicScope] -
    SCOPE_PRIORITY_ORDER[b.geographicScope];
  if (scopeDiff !== 0) return scopeDiff;

  const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
  const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
  return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
}

export const VERIFICATION_LABELS: Record<VerificationTier, string> = {
  official: 'Oficial',
  manual_verified: 'Verificado',
  community_report: 'Reporte vecinal',
};

export const GEOGRAPHIC_SCOPE_LABELS: Record<GeographicScope, string> = {
  local_specific: 'Mi localidad',
  corridor_regional: 'Servicio regional',
  jurisdiction_general: 'Mi municipio',
  general_national: 'General',
};

export const DIRECTORY_CATEGORY_LABELS: Record<DirectoryCategory, string> = {
  hospital: 'Hospital',
  centro_salud: 'Centro de salud',
  farmacia: 'Farmacia',
  educacion: 'Escuela',
  cultura: 'Espacio cultural',
  seguridad: 'Seguridad',
  transporte: 'Transporte',
  organismo: 'Organismo público',
  espacio_verde: 'Espacio verde',
  comercio: 'Comercio',
};

export const SOURCE_METHOD_LABELS: Record<SourceIntegrationMethod, string> = {
  live_api: 'API oficial en vivo',
  live_scrape: 'Portal oficial consultado',
  official_reference: 'Referencia oficial verificada',
};

export const SOURCE_HEALTH_LABELS: Record<SourceHealthStatus, string> = {
  ok: 'Disponible',
  degraded: 'Parcial',
  unavailable: 'No disponible',
  reference_only: 'Solo referencia',
};

export type FiveStateSourceLabel =
  | 'Disponible'
  | 'Actualizada'
  | 'Parcial'
  | 'No disponible'
  | 'Solo referencia';

export function getSourceFiveStateLabel(
  source: Pick<JurisdictionSource, 'status' | 'cached' | 'lastSuccessAt'>
): FiveStateSourceLabel {
  if (source.status === 'unavailable') return 'No disponible';
  if (source.status === 'degraded') return 'Parcial';
  if (source.status === 'reference_only') return 'Solo referencia';
  if (source.cached || source.lastSuccessAt) return 'Actualizada';
  return 'Disponible';
}

export const SOURCE_GROUP_LABELS: Record<SourceJurisdictionGroup, string> = {
  nacion: 'Nación',
  pba: 'Provincia de Buenos Aires',
  caba: 'Ciudad Autónoma de Buenos Aires',
  municipal: 'Gobierno local / Municipal',
  medios: 'Medios periodísticos',
};

export type SourceHealthScope = 'alerts' | 'news' | 'places' | 'inicio' | 'all';

export interface ScopedSourceHealthSummary {
  liveOkSources: JurisdictionSource[];
  degradedSources: JurisdictionSource[];
  unavailableSources: JurisdictionSource[];
  referenceOnlySources: JurisdictionSource[];
  affectedSources: JurisdictionSource[];
  hasIssues: boolean;
  hasUnavailable: boolean;
  hasDegraded: boolean;
  allLiveVerifiedOk: boolean;
  onlyReferenceSources: boolean;
}

const PLACES_SOURCE_IDS = new Set([
  'pharmacy-chains-vtex',
  'openstreetmap',
  'ba-data-gcba',
  'pba-salud',
  'pba-educacion',
  'pba-cultura',
  'pba-seguridad',
  'pba-organismos',
  'trenes-argentinos',
  'emova-subte',
  'transporte-nacion-aeropuertos',
  'transporte-nacion-sube',
]);

export function matchesSourceHealthScope(
  source: Pick<JurisdictionSource, 'id'>,
  scope: SourceHealthScope
): boolean {
  if (scope === 'all') return true;
  const id = source.id;
  const isAlert =
    id.startsWith('enre-') ||
    id === 'smn-wmo-alertas' ||
    id === 'trenes-argentinos' ||
    id === 'emova-subte' ||
    id === 'gcba-transito-cortes' ||
    id === 'aysa-cortes' ||
    id === 'vialidad-nacional' ||
    id === 'san-fernando-noticias' ||
    id === 'oceba-pba' ||
    id.startsWith('municipal-coverage-');
  const isNews =
    id.startsWith('media-') ||
    id === 'san-fernando-noticias' ||
    id === 'emova-subte' ||
    id === 'pba-cultura';
  const isPlaces = PLACES_SOURCE_IDS.has(id);

  if (scope === 'alerts') return isAlert;
  if (scope === 'news') return isNews;
  if (scope === 'places') return isPlaces;
  // 'inicio': operational alerts + news + core directory sources
  return isAlert || isNews || isPlaces;
}

export function formatSourceShortLabel(
  source: Pick<JurisdictionSource, 'id' | 'name'>
): string {
  if (source.id === 'smn-wmo-alertas') return 'SMN · Alertas meteorológicas';
  if (source.id === 'enre-edenor') return 'ENRE (Edenor)';
  if (source.id === 'enre-edesur') return 'ENRE (Edesur)';
  if (source.id === 'trenes-argentinos') return 'Trenes Argentinos';
  if (source.id === 'emova-subte') return 'EMOVA · Subte';
  if (source.id === 'gcba-transito-cortes') return 'GCBA · Cortes de tránsito';
  if (source.id === 'aysa-cortes') return 'AySA · Servicio de agua';
  if (source.id === 'vialidad-nacional') return 'Vialidad Nacional';
  if (source.id === 'transporte-nacion-sube') return 'Transporte Nación · SUBE';
  if (source.id === 'san-fernando-noticias') return 'Municipalidad de San Fernando';
  if (source.id === 'pharmacy-chains-vtex') return 'Cadenas de farmacias';
  if (source.id === 'openstreetmap') return 'OpenStreetMap';
  if (source.id === 'ba-data-gcba') return 'BA Data (GCBA)';
  return source.name;
}

export function getSourceIssueDetail(
  source: Pick<JurisdictionSource, 'status' | 'note'>
): string {
  const cleanNote = (source.note ?? '').trim();
  if (cleanNote) return cleanNote;
  if (source.status === 'unavailable') {
    return 'La fuente no respondió en esta consulta.';
  }
  if (source.status === 'degraded') {
    return 'La fuente devolvió información parcial o con verificación incompleta.';
  }
  return '';
}

export function summarizeScopedSourceHealth(
  sources: JurisdictionSource[] | undefined,
  scope: SourceHealthScope
): ScopedSourceHealthSummary {
  const seenIds = new Set<string>();
  const liveOkSources: JurisdictionSource[] = [];
  const degradedSources: JurisdictionSource[] = [];
  const unavailableSources: JurisdictionSource[] = [];
  const referenceOnlySources: JurisdictionSource[] = [];

  for (const src of sources ?? []) {
    if (seenIds.has(src.id) || !matchesSourceHealthScope(src, scope)) {
      continue;
    }
    seenIds.add(src.id);

    if (src.status === 'ok') {
      liveOkSources.push(src);
    } else if (src.status === 'degraded') {
      degradedSources.push(src);
    } else if (src.status === 'unavailable') {
      unavailableSources.push(src);
    } else if (src.status === 'reference_only') {
      referenceOnlySources.push(src);
    }
  }

  const affectedSources = [...unavailableSources, ...degradedSources];
  const hasUnavailable = unavailableSources.length > 0;
  const hasDegraded = degradedSources.length > 0;
  const hasIssues = hasUnavailable || hasDegraded;
  const allLiveVerifiedOk = liveOkSources.length > 0 && !hasIssues;
  const onlyReferenceSources =
    liveOkSources.length === 0 &&
    !hasIssues &&
    referenceOnlySources.length > 0;

  return {
    liveOkSources,
    degradedSources,
    unavailableSources,
    referenceOnlySources,
    affectedSources,
    hasIssues,
    hasUnavailable,
    hasDegraded,
    allLiveVerifiedOk,
    onlyReferenceSources,
  };
}

export function buildSourceNoticeHeadline(
  summary: ScopedSourceHealthSummary,
  scope: 'alerts' | 'news' | 'inicio'
): string | null {
  if (!summary.hasIssues) return null;

  if (scope === 'alerts') {
    if (summary.hasUnavailable && summary.hasDegraded) {
      return 'Verificación incompleta del estado de alertas';
    }
    if (summary.hasUnavailable) {
      return 'Algunas fuentes de alertas no pudieron verificarse';
    }
    return 'Verificación parcial en fuentes de alertas';
  }

  if (scope === 'news') {
    if (summary.hasUnavailable && summary.hasDegraded) {
      return 'Consulta parcial de medios y comunicados';
    }
    if (summary.hasUnavailable) {
      return 'Algunas fuentes de noticias no respondieron';
    }
    return 'Consulta parcial en medios de noticias';
  }

  if (summary.hasUnavailable && summary.hasDegraded) {
    return 'Información parcialmente verificada en algunas fuentes';
  }
  if (summary.hasUnavailable) {
    return 'Algunas fuentes no pudieron verificarse en esta consulta';
  }
  return 'Verificación parcial en una o más fuentes';
}

export function isSameLocation(
  a: ResolvedLocation | null | undefined,
  b: ResolvedLocation | null | undefined
): boolean {
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.provinceId === b.provinceId &&
    a.localidadName.toLowerCase() === b.localidadName.toLowerCase() &&
    (a.barrioLabel ?? '').toLowerCase() === (b.barrioLabel ?? '').toLowerCase()
  );
}

export function formatLocationHeadline(loc: ResolvedLocation): string {
  const base = loc.barrioLabel
    ? `${loc.barrioLabel}, ${loc.localidadName}`
    : loc.localidadName;
  if (
    loc.partidoName &&
    loc.partidoName.toLowerCase() !== loc.localidadName.toLowerCase()
  ) {
    return `${base} · ${loc.partidoName}`;
  }
  return base;
}

export function formatLocationSubtitle(loc: ResolvedLocation): string {
  if (loc.provinceId === '02') {
    return `${loc.localidadName} · ${loc.partidoName}, CABA`;
  }
  if (
    loc.partidoName &&
    loc.partidoName.toLowerCase() !== loc.localidadName.toLowerCase()
  ) {
    return `${loc.localidadName}, ${loc.partidoName} · ${loc.provinceName}`;
  }
  return `${loc.localidadName} · ${loc.provinceName}`;
}
