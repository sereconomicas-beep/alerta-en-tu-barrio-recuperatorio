import { describe, expect, it } from 'vitest';
import {
  alertMatchesCoordinates,
  mapWmoSeverityToLevel,
  parseCapPolygon,
  parseSmnCapXml,
  pointInPolygon,
} from '../server/adapters/smnWeather.ts';
import {
  isActiveClosureByWindow,
  isAysaConcessionArea,
} from '../server/adapters/worksAndUtilities.ts';
import type { ResolvedLocation } from '../src/types.ts';

const sampleCapXml = `<?xml version="1.0"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>urn:oid:2.49.0.1.32.0.2026.11.23.12.00.00.1</identifier>
  <sender>smn@smn.gob.ar</sender>
  <sent>2026-11-23T12:00:00-03:00</sent>
  <info>
    <language>es-AR</language>
    <event>Tormentas</event>
    <severity>Severe</severity>
    <onset>2026-11-23T14:00:00-03:00</onset>
    <expires>2026-11-23T23:59:59-03:00</expires>
    <senderName>Servicio Meteorologico Nacional (SMN) de Argentina</senderName>
    <headline>Tormentas fuertes</headline>
    <description>Se esperan tormentas localmente fuertes con ráfagas y caída de granizo.</description>
    <instruction>Permanecé en construcciones cerradas y evitá circular por calles anegadas.</instruction>
    <web>https://www.smn.gob.ar/alertas</web>
    <area>
      <areaDesc>AMBA y Norte de Buenos Aires</areaDesc>
      <polygon>-34.30,-58.80 -34.30,-58.20 -34.80,-58.20 -34.80,-58.80 -34.30,-58.80</polygon>
    </area>
  </info>
</alert>`;

describe('SMN CAP Weather Alert parsing and spatial matching', () => {
  it('parses CAP XML polygon, warning level, dates, and instructions', () => {
    const parsed = parseSmnCapXml(
      sampleCapXml,
      'https://severeweather.wmo.int/v2/cap-alerts/ar-smn-es/sample.xml'
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.event).toBe('Tormentas');
    expect(parsed?.warningLevel).toBe('naranja');
    expect(parsed?.areaDesc).toBe('AMBA y Norte de Buenos Aires');
    expect(parsed?.polygons).toHaveLength(1);
    expect(parsed?.instruction).toContain('calles anegadas');
  });

  it('matches coordinates inside CAP polygon and rejects coordinates outside', () => {
    const parsed = parseSmnCapXml(
      sampleCapXml,
      'https://severeweather.wmo.int/v2/cap-alerts/ar-smn-es/sample.xml'
    )!;

    // Palermo (-34.58, -58.42) is inside the sample box
    expect(alertMatchesCoordinates(parsed, { lat: -34.58, lng: -58.42 })).toBe(true);
    // Córdoba (-31.42, -64.18) is outside
    expect(alertMatchesCoordinates(parsed, { lat: -31.42, lng: -64.18 })).toBe(false);

    const poly = parseCapPolygon('-34.0,-58.0 -34.0,-59.0 -35.0,-59.0 -35.0,-58.0');
    expect(pointInPolygon({ lat: -34.5, lng: -58.5 }, poly)).toBe(true);
    expect(pointInPolygon({ lat: -36.0, lng: -58.5 }, poly)).toBe(false);
  });

  it('maps CAP severity labels and WMO numeric codes accurately', () => {
    expect(mapWmoSeverityToLevel('Minor', 1)).toBe('verde');
    expect(mapWmoSeverityToLevel('Moderate', 2)).toBe('amarillo');
    expect(mapWmoSeverityToLevel('Severe', 3)).toBe('naranja');
    expect(mapWmoSeverityToLevel('Extreme', 4)).toBe('rojo');
  });
});

describe('Works, closures expiration filtering and AySA territorial scope', () => {
  it('filters out expired works/closures by fecha_fin', () => {
    const now = Date.UTC(2026, 10, 23, 15, 0);
    expect(isActiveClosureByWindow('2026-11-22T23:59:00-03:00', now)).toBe(false);
    expect(isActiveClosureByWindow('2026-11-24T18:00:00-03:00', now)).toBe(true);
    expect(isActiveClosureByWindow(undefined, now)).toBe(true);
  });

  it('detects AySA concession area honestly for CABA and GBA partidos only', () => {
    const caba: ResolvedLocation = {
      id: 'caba',
      provinceId: '02',
      provinceName: 'Ciudad Autónoma de Buenos Aires',
      partidoName: 'Comuna 14',
      localidadName: 'Palermo',
      coordinates: { lat: -34.58, lng: -58.42 },
      source: 'manual',
    };
    const sanFernando: ResolvedLocation = {
      id: 'sf',
      provinceId: '06',
      provinceName: 'Buenos Aires',
      partidoName: 'San Fernando',
      localidadName: 'Virreyes',
      coordinates: { lat: -34.45, lng: -58.55 },
      source: 'manual',
    };
    const cordoba: ResolvedLocation = {
      id: 'cba',
      provinceId: '14',
      provinceName: 'Córdoba',
      partidoName: 'Capital',
      localidadName: 'Córdoba',
      coordinates: { lat: -31.42, lng: -64.18 },
      source: 'manual',
    };

    expect(isAysaConcessionArea(caba, true)).toBe(true);
    expect(isAysaConcessionArea(sanFernando, false)).toBe(true);
    expect(isAysaConcessionArea(cordoba, false)).toBe(false);
  });
});
