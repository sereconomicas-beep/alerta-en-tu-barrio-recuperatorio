import { describe, expect, it } from 'vitest';
import { clusterMapMarkers, MapMarkerPoint } from '../src/utils/mapClustering';

const SAMPLE_POINTS: MapMarkerPoint[] = [
  {
    id: 'pub-urgent-1',
    kind: 'publication',
    lat: -34.5812,
    lng: -58.4210,
    severity: 'urgente',
  },
  {
    id: 'place-1',
    kind: 'place',
    lat: -34.5814,
    lng: -58.4212,
    category: 'farmacia',
  },
  {
    id: 'place-2',
    kind: 'place',
    lat: -34.5815,
    lng: -58.4213,
    category: 'hospital',
  },
  {
    id: 'place-far',
    kind: 'place',
    lat: -34.6200,
    lng: -58.4700,
    category: 'escuela' as never,
  },
];

describe('clusterMapMarkers', () => {
  it('agrupa marcadores cercanos en zoom bajo y conserva conteos de urgencia', () => {
    const nodes = clusterMapMarkers(SAMPLE_POINTS, 12);
    const clusters = nodes.filter((n) => n.type === 'cluster');
    const singles = nodes.filter((n) => n.type === 'single');

    expect(clusters.length).toBe(1);
    expect(clusters[0].count).toBe(3);
    expect(clusters[0].urgentCount).toBe(1);
    expect(clusters[0].publicationsCount).toBe(1);
    expect(clusters[0].placesCount).toBe(2);

    expect(singles.length).toBe(1);
    expect(singles[0].point.id).toBe('place-far');
  });

  it('desagrupa todos los marcadores en zoom cercano de calle (>= 16)', () => {
    const nodes = clusterMapMarkers(SAMPLE_POINTS, 16);
    expect(nodes.length).toBe(SAMPLE_POINTS.length);
    expect(nodes.every((n) => n.type === 'single')).toBe(true);
  });

  it('devuelve arreglo vacío si no hay puntos', () => {
    expect(clusterMapMarkers([], 14)).toEqual([]);
  });
});
