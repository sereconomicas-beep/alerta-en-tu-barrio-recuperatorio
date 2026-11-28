import { CivicPublication, WeatherWarningLevel } from '../types';

export interface WeatherLevelVisual {
  level: WeatherWarningLevel;
  shortLabel: string;
  fullLabel: string;
  textClass: string;
  accentBorderClass: string;
  surfaceClass: string;
}

export const WEATHER_LEVEL_VISUALS: Record<WeatherWarningLevel, WeatherLevelVisual> = {
  verde: {
    level: 'verde',
    shortLabel: 'Nivel Verde',
    fullLabel: 'Nivel Verde · Sin alertas vigentes',
    textClass: 'text-emerald-800',
    accentBorderClass: 'border-emerald-200/90',
    surfaceClass: 'bg-emerald-50/50',
  },
  amarillo: {
    level: 'amarillo',
    shortLabel: 'Nivel Amarillo',
    fullLabel: 'Nivel Amarillo · Precaución por fenómenos con capacidad de daño',
    textClass: 'text-amber-800',
    accentBorderClass: 'border-amber-300/90',
    surfaceClass: 'bg-amber-50/55',
  },
  naranja: {
    level: 'naranja',
    shortLabel: 'Nivel Naranja',
    fullLabel: 'Nivel Naranja · Fenómenos meteorológicos peligrosos',
    textClass: 'text-orange-800',
    accentBorderClass: 'border-orange-300/90',
    surfaceClass: 'bg-orange-50/60',
  },
  rojo: {
    level: 'rojo',
    shortLabel: 'Nivel Rojo',
    fullLabel: 'Nivel Rojo · Fenómenos excepcionales con alto impacto',
    textClass: 'text-red-800',
    accentBorderClass: 'border-red-300/90',
    surfaceClass: 'bg-red-50/65',
  },
};

export function isPublicationExpired(
  pub: Pick<CivicPublication, 'expiresAt'>,
  nowMs: number = Date.now()
): boolean {
  if (!pub.expiresAt) return false;
  const parsed = Date.parse(pub.expiresAt);
  if (!Number.isFinite(parsed)) return false;
  return parsed < nowMs;
}

export function formatArgentinaDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Sin horario especificado';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  try {
    return new Intl.DateTimeFormat('es-AR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'America/Argentina/Buenos_Aires',
    }).format(new Date(parsed));
  } catch {
    return iso;
  }
}

export function formatWeatherValidityWindow(
  validFrom: string | null | undefined,
  validUntil: string | null | undefined
): string {
  if (validFrom && validUntil) {
    return `Desde ${formatArgentinaDateTime(validFrom)} hasta ${formatArgentinaDateTime(validUntil)}`;
  }
  if (validUntil) {
    return `Vigente hasta ${formatArgentinaDateTime(validUntil)}`;
  }
  if (validFrom) {
    return `Desde ${formatArgentinaDateTime(validFrom)}`;
  }
  return 'Vigencia informada en el boletín oficial';
}
