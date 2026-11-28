import { describe, expect, it } from 'vitest';
import {
  getMapPlaceColor,
  getMapSeverityColor,
  isPlaceVisibleOnMap,
  isPublicationVisibleOnMap,
  MAP_COLORS,
} from '../src/utils/mapSymbology';

describe('Map symbology and visibility rules', () => {
  it('assigns institutional blue to police stations and reserves red strictly for urgent alerts', () => {
    expect(getMapPlaceColor('seguridad')).toBe(MAP_COLORS.policeStation);
    expect(getMapPlaceColor('seguridad')).not.toBe(MAP_COLORS.urgent);
    expect(getMapSeverityColor('urgente')).toBe(MAP_COLORS.urgent);
  });

  it('unifies health facilities and pharmacies under the exact same sanitary green color', () => {
    const hospitalColor = getMapPlaceColor('hospital');
    const clinicColor = getMapPlaceColor('centro_salud');
    const pharmacyColor = getMapPlaceColor('farmacia');

    expect(hospitalColor).toBe(MAP_COLORS.healthAndPharmacy);
    expect(clinicColor).toBe(MAP_COLORS.healthAndPharmacy);
    expect(pharmacyColor).toBe(MAP_COLORS.healthAndPharmacy);
  });

  it('uses distinct colors across all visible map categories and assigns graphite gray to transport and earth brown to culture', () => {
    expect(getMapPlaceColor('transporte')).toBe('#334155');
    expect(getMapPlaceColor('cultura')).toBe('#78350f');

    const visibleColors = [
      getMapSeverityColor('urgente'),
      getMapSeverityColor('precaucion'),
      getMapPlaceColor('hospital'),
      getMapPlaceColor('seguridad'),
      getMapPlaceColor('transporte'),
      getMapPlaceColor('cultura'),
    ];
    expect(new Set(visibleColors).size).toBe(visibleColors.length);
  });

  it('excludes schools, shops, agencies and green spaces from the map while keeping police, health, pharmacies, transit and culture', () => {
    const coords = { lat: -34.6037, lng: -58.3816 };

    expect(isPlaceVisibleOnMap({ category: 'educacion', coordinates: coords })).toBe(false);
    expect(isPlaceVisibleOnMap({ category: 'comercio', coordinates: coords })).toBe(false);
    expect(isPlaceVisibleOnMap({ category: 'organismo', coordinates: coords })).toBe(false);
    expect(isPlaceVisibleOnMap({ category: 'espacio_verde', coordinates: coords })).toBe(false);

    expect(isPlaceVisibleOnMap({ category: 'seguridad', coordinates: coords })).toBe(true);
    expect(isPlaceVisibleOnMap({ category: 'hospital', coordinates: coords })).toBe(true);
    expect(isPlaceVisibleOnMap({ category: 'centro_salud', coordinates: coords })).toBe(true);
    expect(isPlaceVisibleOnMap({ category: 'farmacia', coordinates: coords })).toBe(true);
    expect(isPlaceVisibleOnMap({ category: 'transporte', coordinates: coords })).toBe(true);
    expect(isPlaceVisibleOnMap({ category: 'cultura', coordinates: coords })).toBe(true);
  });

  it('shows only active urgent and caution alerts on the map', () => {
    const coords = { lat: -34.6037, lng: -58.3816 };

    expect(
      isPublicationVisibleOnMap({
        severity: 'urgente',
        coordinates: coords,
        freshness: 'vigente',
      })
    ).toBe(true);
    expect(
      isPublicationVisibleOnMap({
        severity: 'precaucion',
        coordinates: coords,
        freshness: 'vigente',
      })
    ).toBe(true);
    expect(
      isPublicationVisibleOnMap({
        severity: 'resuelto',
        coordinates: coords,
        freshness: 'vigente',
      })
    ).toBe(false);
    expect(
      isPublicationVisibleOnMap({
        severity: 'informativo',
        coordinates: coords,
        freshness: 'vigente',
      })
    ).toBe(false);
  });
});
