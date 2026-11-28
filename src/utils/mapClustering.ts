import {
  AlertSeverity,
  CivicPublication,
  DirectoryCategory,
  DirectoryPlace,
} from '../types';

export interface MapMarkerPoint {
  id: string;
  kind: 'publication' | 'place';
  lat: number;
  lng: number;
  severity?: AlertSeverity;
  category?: DirectoryCategory;
  publication?: CivicPublication;
  place?: DirectoryPlace;
}

export interface MapSingleNode {
  type: 'single';
  id: string;
  point: MapMarkerPoint;
}

export interface MapClusterNode {
  type: 'cluster';
  id: string;
  lat: number;
  lng: number;
  count: number;
  urgentCount: number;
  cautionCount: number;
  publicationsCount: number;
  placesCount: number;
  points: MapMarkerPoint[];
  bounds: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
  };
}

export type MapRenderNode = MapSingleNode | MapClusterNode;

interface WorldPoint {
  point: MapMarkerPoint;
  px: number;
  py: number;
}

const MAX_LATITUDE = 85.05112878;

export function latLngToWorldPx(
  lat: number,
  lng: number,
  zoom: number
): { x: number; y: number } {
  const clampedLat = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = 256 * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const y =
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/**
 * Zoom-adaptive spatial proximity clustering for Leaflet markers.
 * - At street-level zoom (>= 16), markers stay unclustered so every point is directly clickable.
 * - Below zoom 16, markers within `radiusPx` screen pixels are merged into a cluster
 *   that tracks severity counts and bounding coordinates for zoom-in expansion.
 */
export function clusterMapMarkers(
  points: MapMarkerPoint[],
  zoom: number,
  options?: { unclusterZoom?: number; radiusPx?: number }
): MapRenderNode[] {
  const unclusterZoom = options?.unclusterZoom ?? 16;
  const radiusPx = options?.radiusPx ?? 46;

  if (points.length === 0) return [];

  if (zoom >= unclusterZoom || radiusPx <= 0) {
    return points.map((point) => ({
      type: 'single',
      id: `${point.kind}-${point.id}`,
      point,
    }));
  }

  const projected: WorldPoint[] = points.map((point) => {
    const { x, y } = latLngToWorldPx(point.lat, point.lng, zoom);
    return { point, px: x, py: y };
  });

  // Deterministic order: alerts first (urgente -> precaucion -> others), then places
  const severityRank: Record<AlertSeverity, number> = {
    urgente: 0,
    precaucion: 1,
    resuelto: 2,
    informativo: 3,
  };
  projected.sort((a, b) => {
    if (a.point.kind !== b.point.kind) {
      return a.point.kind === 'publication' ? -1 : 1;
    }
    if (a.point.kind === 'publication' && b.point.kind === 'publication') {
      const ra = a.point.severity ? severityRank[a.point.severity] : 9;
      const rb = b.point.severity ? severityRank[b.point.severity] : 9;
      if (ra !== rb) return ra - rb;
    }
    return a.point.id.localeCompare(b.point.id);
  });

  const gridSize = radiusPx;
  const grid = new Map<string, number[]>();
  const clusters: {
    members: WorldPoint[];
    centerPx: number;
    centerPy: number;
  }[] = [];

  for (const item of projected) {
    const gx = Math.floor(item.px / gridSize);
    const gy = Math.floor(item.py / gridSize);

    let bestClusterIdx = -1;
    let bestDistSq = radiusPx * radiusPx;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const key = `${gx + dx}:${gy + dy}`;
        const bucket = grid.get(key);
        if (!bucket) continue;
        for (const cIdx of bucket) {
          const cluster = clusters[cIdx];
          const ddx = item.px - cluster.centerPx;
          const ddy = item.py - cluster.centerPy;
          const distSq = ddx * ddx + ddy * ddy;
          if (distSq <= bestDistSq) {
            bestDistSq = distSq;
            bestClusterIdx = cIdx;
          }
        }
      }
    }

    if (bestClusterIdx >= 0) {
      const target = clusters[bestClusterIdx];
      target.members.push(item);
      const n = target.members.length;
      target.centerPx =
        target.members.reduce((acc, m) => acc + m.px, 0) / n;
      target.centerPy =
        target.members.reduce((acc, m) => acc + m.py, 0) / n;
    } else {
      const newIdx = clusters.length;
      clusters.push({
        members: [item],
        centerPx: item.px,
        centerPy: item.py,
      });
      const cellKey = `${gx}:${gy}`;
      const existingBucket = grid.get(cellKey) ?? [];
      existingBucket.push(newIdx);
      grid.set(cellKey, existingBucket);
    }
  }

  return clusters.map((cluster) => {
    if (cluster.members.length === 1) {
      const single = cluster.members[0].point;
      return {
        type: 'single',
        id: `${single.kind}-${single.id}`,
        point: single,
      };
    }

    const pts = cluster.members.map((m) => m.point);
    let minLat = pts[0].lat;
    let maxLat = pts[0].lat;
    let minLng = pts[0].lng;
    let maxLng = pts[0].lng;
    let sumLat = 0;
    let sumLng = 0;
    let urgentCount = 0;
    let cautionCount = 0;
    let publicationsCount = 0;
    let placesCount = 0;

    for (const pt of pts) {
      sumLat += pt.lat;
      sumLng += pt.lng;
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lng < minLng) minLng = pt.lng;
      if (pt.lng > maxLng) maxLng = pt.lng;

      if (pt.kind === 'publication') {
        publicationsCount += 1;
        if (pt.severity === 'urgente') urgentCount += 1;
        if (pt.severity === 'precaucion') cautionCount += 1;
      } else {
        placesCount += 1;
      }
    }

    return {
      type: 'cluster',
      id: `cluster-${pts.map((p) => p.id).slice(0, 3).join('_')}-${pts.length}`,
      lat: sumLat / pts.length,
      lng: sumLng / pts.length,
      count: pts.length,
      urgentCount,
      cautionCount,
      publicationsCount,
      placesCount,
      points: pts,
      bounds: { minLat, maxLat, minLng, maxLng },
    };
  });
}
