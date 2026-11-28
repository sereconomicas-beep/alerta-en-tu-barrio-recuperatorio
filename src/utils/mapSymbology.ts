import {
  AlertSeverity,
  CivicPublication,
  DirectoryCategory,
  DirectoryPlace,
} from '../types';
import { isPublicationExpired } from './weatherFormatting';

export const EXCLUDED_MAP_PLACE_CATEGORIES: ReadonlySet<DirectoryCategory> =
  new Set<DirectoryCategory>([
    'educacion',
    'comercio',
    'organismo',
    'espacio_verde',
  ]);

export const VISIBLE_MAP_ALERT_SEVERITIES: ReadonlySet<AlertSeverity> =
  new Set<AlertSeverity>(['urgente', 'precaucion']);

export const MAP_COLORS = {
  urgent: '#dc2626',
  caution: '#ea580c',
  resolved: '#16a34a',
  informative: '#0f172a',
  healthAndPharmacy: '#0f766e',
  policeStation: '#1d4ed8',
  transport: '#334155',
  culture: '#78350f',
  neutral: '#64748b',
} as const;

export function getMapSeverityColor(severity: AlertSeverity): string {
  switch (severity) {
    case 'urgente':
      return MAP_COLORS.urgent;
    case 'precaucion':
      return MAP_COLORS.caution;
    case 'resuelto':
      return MAP_COLORS.resolved;
    case 'informativo':
      return MAP_COLORS.informative;
  }
}

export function getMapPlaceColor(category: DirectoryCategory): string {
  switch (category) {
    case 'hospital':
    case 'centro_salud':
    case 'farmacia':
      return MAP_COLORS.healthAndPharmacy;
    case 'seguridad':
      return MAP_COLORS.policeStation;
    case 'transporte':
      return MAP_COLORS.transport;
    case 'cultura':
      return MAP_COLORS.culture;
    default:
      return MAP_COLORS.neutral;
  }
}

export function isPlaceVisibleOnMap(
  place: Pick<DirectoryPlace, 'category' | 'coordinates'>
): boolean {
  return (
    Boolean(place.coordinates) &&
    !EXCLUDED_MAP_PLACE_CATEGORIES.has(place.category)
  );
}

export function isPublicationVisibleOnMap(
  publication: Pick<
    CivicPublication,
    'severity' | 'coordinates' | 'freshness' | 'expiresAt'
  >,
  nowMs = Date.now()
): boolean {
  return (
    Boolean(publication.coordinates) &&
    VISIBLE_MAP_ALERT_SEVERITIES.has(publication.severity) &&
    publication.freshness !== 'anterior' &&
    !isPublicationExpired(publication, nowMs)
  );
}
