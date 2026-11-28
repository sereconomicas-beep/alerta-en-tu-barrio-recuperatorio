export type BaseMapId = 'argenmap' | 'argenmap-gris' | 'osm';

export interface BaseMapDefinition {
  id: BaseMapId;
  label: string;
  shortLabel: string;
  description: string;
  urlTemplate: string;
  tms: boolean;
  minZoom: number;
  maxZoom: number;
  attribution: string;
  fallbackId: BaseMapId;
  isOfficial: boolean;
}

export const DEFAULT_BASE_MAP_ID: BaseMapId = 'argenmap';
export const TILE_ERROR_FALLBACK_THRESHOLD = 4;

export const MAP_BASE_LAYERS: Record<BaseMapId, BaseMapDefinition> = {
  argenmap: {
    id: 'argenmap',
    label: 'Argenmap IGN',
    shortLabel: 'Argenmap IGN',
    description:
      'Cartografía topográfica oficial del Instituto Geográfico Nacional (IGN)',
    urlTemplate:
      'https://wms.ign.gob.ar/geoserver/gwc/service/tms/1.0.0/capabaseargenmap@EPSG%3A3857@png/{z}/{x}/{y}.png',
    tms: true,
    minZoom: 0,
    maxZoom: 20,
    attribution: '© Instituto Geográfico Nacional (IGN) · Argenmap',
    fallbackId: 'osm',
    isOfficial: true,
  },
  'argenmap-gris': {
    id: 'argenmap-gris',
    label: 'Argenmap Gris',
    shortLabel: 'IGN Gris',
    description:
      'Cartografía oficial IGN en escala de grises para destacar alertas y capas WMS',
    urlTemplate:
      'https://wms.ign.gob.ar/geoserver/gwc/service/tms/1.0.0/mapabase_gris@EPSG%3A3857@png/{z}/{x}/{y}.png',
    tms: true,
    minZoom: 0,
    maxZoom: 20,
    attribution: '© Instituto Geográfico Nacional (IGN) · Argenmap Gris',
    fallbackId: 'osm',
    isOfficial: true,
  },
  osm: {
    id: 'osm',
    label: 'OpenStreetMap',
    shortLabel: 'OpenStreetMap',
    description: 'Cartografía abierta de respaldo (OpenStreetMap)',
    urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    tms: false,
    minZoom: 0,
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors',
    fallbackId: 'argenmap',
    isOfficial: false,
  },
};

export const MAP_BASE_LAYER_ORDER: BaseMapDefinition[] = [
  MAP_BASE_LAYERS.argenmap,
  MAP_BASE_LAYERS['argenmap-gris'],
  MAP_BASE_LAYERS.osm,
];

export function resolveNextFallbackBaseMap(
  currentId: BaseMapId,
  attemptedIds: ReadonlySet<BaseMapId>
): BaseMapDefinition | null {
  const candidateId = MAP_BASE_LAYERS[currentId].fallbackId;
  if (attemptedIds.has(candidateId)) {
    return null;
  }
  return MAP_BASE_LAYERS[candidateId];
}

export function shouldTriggerTileFallback(
  consecutiveErrors: number,
  loadedTiles: number,
  threshold = TILE_ERROR_FALLBACK_THRESHOLD
): boolean {
  return loadedTiles === 0 && consecutiveErrors >= threshold;
}
