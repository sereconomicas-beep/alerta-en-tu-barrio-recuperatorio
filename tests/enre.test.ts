import { describe, expect, it } from 'vitest';
import {
  classifyEnreOutageSeverity,
  isExactEnreLocalidad,
  parseEnreHoursUntilWindow,
  parseEnreJsSafely,
  rowMatchesEnreLocation,
} from '../server/adapters/enre.ts';
import type { ResolvedLocation } from '../src/types.ts';

const sanFernandoLocation: ResolvedLocation = {
  id: '06749-virreyes',
  provinceId: '06',
  provinceName: 'Buenos Aires',
  partidoId: '06749',
  partidoName: 'San Fernando',
  localidadName: 'Virreyes',
  coordinates: { lat: -34.455, lng: -58.567 },
  source: 'manual',
};

const cabaPalermoLocation: ResolvedLocation = {
  id: '02014-palermo',
  provinceId: '02',
  provinceName: 'Ciudad Autónoma de Buenos Aires',
  partidoId: '02014',
  partidoName: 'Comuna 14',
  localidadName: 'Palermo',
  coordinates: { lat: -34.578, lng: -58.425 },
  source: 'manual',
};

describe('ENRE adapter parsing, matching and severity classification', () => {
  it('safely converts JS object literal without eval', () => {
    const rawJs = `var data = {
      empresa: 'Edenor',
      ultimaActualizacion: '14:30',
      cortesServicioMedia: [
        { partido: 'SAN FERNANDO', localidad: 'VIRREYES', usuarios: 140, normalizacion: '18:00 hs', },
      ],
    };`;
    const parsed = parseEnreJsSafely(rawJs);
    expect(parsed.empresa).toBe('Edenor');
    expect(parsed.cortesServicioMedia).toHaveLength(1);
    expect(parsed.cortesServicioMedia?.[0]?.partido).toBe('SAN FERNANDO');
  });

  it('rejects malformed non-object ENRE payloads', () => {
    expect(() => parseEnreJsSafely('alert("xss")')).toThrow();
  });

  it('matches partido and localidad accurately without false positives like Flores vs Floresta', () => {
    expect(isExactEnreLocalidad('Palermo Hollywood', 'Palermo')).toBe(true);
    expect(isExactEnreLocalidad('Floresta', 'Flores')).toBe(false);
    expect(isExactEnreLocalidad('La Boca', 'Boca')).toBe(true);

    expect(
      rowMatchesEnreLocation(
        { partido: 'Pdo. de San Fernando', localidad: 'VIRREYES' },
        sanFernandoLocation,
        false
      )
    ).toBe(true);

    expect(
      rowMatchesEnreLocation(
        { partido: 'CAPITAL FEDERAL', localidad: 'PALERMO' },
        cabaPalermoLocation,
        true
      )
    ).toBe(true);

    expect(
      rowMatchesEnreLocation(
        { partido: 'CAPITAL FEDERAL', localidad: 'PALERMO' },
        sanFernandoLocation,
        false
      )
    ).toBe(false);
  });

  it('classifies <=24h total outages as urgente and >24h or partial voltage issues as precaucion', () => {
    const fixedNow = Date.UTC(2026, 10, 23, 15, 0); // 12:00 ART
    expect(parseEnreHoursUntilWindow('en el día', fixedNow)).toBe(6);
    expect(parseEnreHoursUntilWindow('48 horas', fixedNow)).toBe(48);

    expect(
      classifyEnreOutageSeverity(
        'media',
        { localidad: 'VIRREYES', normalizacion: '16:30' },
        120,
        fixedNow
      )
    ).toBe('urgente');

    expect(
      classifyEnreOutageSeverity(
        'programado',
        { localidad: 'VIRREYES', normalizacion: 'en 48 horas' },
        80,
        fixedNow
      )
    ).toBe('precaucion');

    expect(
      classifyEnreOutageSeverity(
        'programado',
        {
          localidad: 'VIRREYES',
          subestacion_alimentador: 'Baja tensión parcial',
          normalizacion: '18:00',
        },
        40,
        fixedNow
      )
    ).toBe('precaucion');

    expect(
      classifyEnreOutageSeverity(
        'baja',
        { localidad: 'VIRREYES', normalizacion: '18:00' },
        650,
        fixedNow
      )
    ).toBe('urgente');
  });
});
