import { useCallback, useEffect, useState } from 'react';
import {
  ALL_PUBLICATION_CATEGORIES,
  isSameLocation,
} from '../data/locationCatalog';
import {
  PublicationCategory,
  ResolvedLocation,
  SavedNeighborhoodZone,
  UserPreferences,
} from '../types';

const STORAGE_KEY_V3 = 'alerta_en_tu_barrio_universal_v3';
const CLIMA_MIGRATION_FLAG = 'alerta_en_tu_barrio_clima_migrated_v1';
const LEGACY_STORAGE_KEY_V2 = 'alerta_en_tu_barrio_virreyes_v2';

const VALID_CATEGORY_SET = new Set<string>(ALL_PUBLICATION_CATEGORIES);

function normalizeCategories(rawList: unknown): PublicationCategory[] {
  if (!Array.isArray(rawList)) {
    return [...ALL_PUBLICATION_CATEGORIES];
  }

  const mapped = new Set<PublicationCategory>();
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    if (VALID_CATEGORY_SET.has(item)) {
      mapped.add(item as PublicationCategory);
      continue;
    }
    // Smooth migration from previous category IDs
    switch (item) {
      case 'energia':
      case 'educacion':
        mapped.add('servicios');
        break;
      case 'obras':
        mapped.add('cortes');
        break;
      case 'comunidad':
        mapped.add('eventos');
        break;
      case 'novedades':
        mapped.add('noticias');
        break;
    }
  }

  return ALL_PUBLICATION_CATEGORIES.filter((c) => mapped.has(c));
}

function buildZoneLabel(location: ResolvedLocation): string {
  if (location.barrioLabel) {
    return `${location.barrioLabel}, ${location.localidadName}`;
  }
  if (
    location.partidoName &&
    location.partidoName.toLowerCase() !== location.localidadName.toLowerCase()
  ) {
    return `${location.localidadName} · ${location.partidoName}`;
  }
  return `${location.localidadName} · ${location.provinceName}`;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  primaryLocation: null,
  previousLocation: null,
  savedZones: [],
  activeZoneId: null,
  enabledCategories: [...ALL_PUBLICATION_CATEGORIES],
  includeGeneralJurisdictionNews: true,
  favoritePublicationIds: [],
  favoritePlaceIds: [],
};

function loadPreferences(): UserPreferences {
  try {
    const rawV3 = window.localStorage.getItem(STORAGE_KEY_V3);
    if (rawV3) {
      const parsed = JSON.parse(rawV3) as Partial<UserPreferences>;
      let normalizedCategories = normalizeCategories(parsed.enabledCategories);
      const climaMigrated =
        window.localStorage.getItem(CLIMA_MIGRATION_FLAG) === '1';
      if (!climaMigrated) {
        if (!normalizedCategories.includes('clima')) {
          normalizedCategories = ALL_PUBLICATION_CATEGORIES.filter(
            (c) => c === 'clima' || normalizedCategories.includes(c)
          );
        }
        window.localStorage.setItem(CLIMA_MIGRATION_FLAG, '1');
      }
      return {
        primaryLocation: parsed.primaryLocation ?? null,
        previousLocation: parsed.previousLocation ?? null,
        savedZones: Array.isArray(parsed.savedZones) ? parsed.savedZones : [],
        activeZoneId:
          typeof parsed.activeZoneId === 'string' ? parsed.activeZoneId : null,
        enabledCategories: normalizedCategories,
        includeGeneralJurisdictionNews:
          typeof parsed.includeGeneralJurisdictionNews === 'boolean'
            ? parsed.includeGeneralJurisdictionNews
            : true,
        favoritePublicationIds: Array.isArray(parsed.favoritePublicationIds)
          ? parsed.favoritePublicationIds
          : [],
        favoritePlaceIds: Array.isArray(parsed.favoritePlaceIds)
          ? parsed.favoritePlaceIds
          : [],
      };
    }

    // Migrate only categories/favorites from legacy v2 without forcing Virreyes as default location
    const rawV2 = window.localStorage.getItem(LEGACY_STORAGE_KEY_V2);
    if (rawV2) {
      const parsedV2 = JSON.parse(rawV2) as {
        enabledCategories?: unknown;
        includeSanFernandoGeneral?: boolean;
        favoritePublicationIds?: string[];
        favoritePlaceIds?: string[];
      };
      return {
        ...DEFAULT_PREFERENCES,
        enabledCategories: normalizeCategories(parsedV2.enabledCategories),
        includeGeneralJurisdictionNews:
          typeof parsedV2.includeSanFernandoGeneral === 'boolean'
            ? parsedV2.includeSanFernandoGeneral
            : true,
        favoritePublicationIds: Array.isArray(parsedV2.favoritePublicationIds)
          ? parsedV2.favoritePublicationIds
          : [],
        favoritePlaceIds: Array.isArray(parsedV2.favoritePlaceIds)
          ? parsedV2.favoritePlaceIds
          : [],
      };
    }

    return DEFAULT_PREFERENCES;
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function useNeighborhoodPrefs() {
  const [prefs, setPrefs] = useState<UserPreferences>(loadPreferences);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_V3, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota or private mode errors cleanly
    }
  }, [prefs]);

  const setPrimaryLocation = useCallback((location: ResolvedLocation) => {
    setPrefs((prev) => {
      const currentActive =
        (prev.activeZoneId
          ? prev.savedZones.find((z) => z.id === prev.activeZoneId)?.location
          : null) ?? prev.primaryLocation;

      const nextPrevious =
        currentActive && !isSameLocation(currentActive, location)
          ? currentActive
          : prev.previousLocation;

      const existingZone = prev.savedZones.find((z) =>
        isSameLocation(z.location, location)
      );

      const zoneId =
        existingZone?.id ??
        `zone-${location.id}-${Date.now().toString(36)}`;

      const nextSaved = existingZone
        ? prev.savedZones
        : [
            {
              id: zoneId,
              label: buildZoneLabel(location),
              location,
              createdAt: new Date().toISOString(),
            },
            ...prev.savedZones,
          ];

      return {
        ...prev,
        primaryLocation: location,
        previousLocation: nextPrevious,
        savedZones: nextSaved,
        activeZoneId: zoneId,
      };
    });
  }, []);

  const addSavedZone = useCallback(
    (
      label: string,
      location: ResolvedLocation,
      options?: { activate?: boolean }
    ) => {
      setPrefs((prev) => {
        const existing = prev.savedZones.find((z) =>
          isSameLocation(z.location, location)
        );
        if (existing) {
          return options?.activate
            ? {
                ...prev,
                previousLocation:
                  prev.primaryLocation &&
                  !isSameLocation(prev.primaryLocation, existing.location)
                    ? prev.primaryLocation
                    : prev.previousLocation,
                activeZoneId: existing.id,
              }
            : prev;
        }

        const cleanLabel = label.trim() || buildZoneLabel(location);
        const newZone: SavedNeighborhoodZone = {
          id: `zone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: cleanLabel,
          location,
          createdAt: new Date().toISOString(),
        };

        const currentActive =
          (prev.activeZoneId
            ? prev.savedZones.find((z) => z.id === prev.activeZoneId)?.location
            : null) ?? prev.primaryLocation;

        return {
          ...prev,
          primaryLocation: prev.primaryLocation ?? location,
          previousLocation:
            options?.activate &&
            currentActive &&
            !isSameLocation(currentActive, location)
              ? currentActive
              : prev.previousLocation,
          savedZones: [...prev.savedZones, newZone],
          activeZoneId: options?.activate ? newZone.id : prev.activeZoneId,
        };
      });
    },
    []
  );

  const removeSavedZone = useCallback((zoneId: string) => {
    setPrefs((prev) => {
      const removed = prev.savedZones.find((z) => z.id === zoneId);
      const remaining = prev.savedZones.filter((z) => z.id !== zoneId);

      let nextPrimary = prev.primaryLocation;
      if (
        removed &&
        prev.primaryLocation &&
        isSameLocation(prev.primaryLocation, removed.location)
      ) {
        nextPrimary = remaining[0]?.location ?? null;
      }

      const nextActiveZoneId =
        prev.activeZoneId === zoneId
          ? remaining[0]?.id ?? null
          : prev.activeZoneId;

      return {
        ...prev,
        primaryLocation: nextPrimary,
        savedZones: remaining,
        activeZoneId: nextActiveZoneId,
      };
    });
  }, []);

  const setActiveZoneId = useCallback((zoneId: string | null) => {
    setPrefs((prev) => {
      const currentActive =
        (prev.activeZoneId
          ? prev.savedZones.find((z) => z.id === prev.activeZoneId)?.location
          : null) ?? prev.primaryLocation;

      const nextTarget = zoneId
        ? prev.savedZones.find((z) => z.id === zoneId)?.location ?? null
        : prev.primaryLocation;

      const nextPrevious =
        currentActive &&
        nextTarget &&
        !isSameLocation(currentActive, nextTarget)
          ? currentActive
          : prev.previousLocation;

      return {
        ...prev,
        previousLocation: nextPrevious,
        activeZoneId: zoneId,
      };
    });
  }, []);

  const promoteZoneToPrimary = useCallback((zoneId: string) => {
    setPrefs((prev) => {
      const zone = prev.savedZones.find((z) => z.id === zoneId);
      if (!zone) return prev;
      const nextPrevious =
        prev.primaryLocation &&
        !isSameLocation(prev.primaryLocation, zone.location)
          ? prev.primaryLocation
          : prev.previousLocation;

      return {
        ...prev,
        primaryLocation: zone.location,
        previousLocation: nextPrevious,
        activeZoneId: zone.id,
      };
    });
  }, []);

  const restorePreviousLocation = useCallback(() => {
    setPrefs((prev) => {
      if (!prev.previousLocation) return prev;
      const target = prev.previousLocation;
      const currentActive =
        (prev.activeZoneId
          ? prev.savedZones.find((z) => z.id === prev.activeZoneId)?.location
          : null) ?? prev.primaryLocation;

      const matchingZone = prev.savedZones.find((z) =>
        isSameLocation(z.location, target)
      );
      const zoneId =
        matchingZone?.id ??
        `zone-${target.id}-${Date.now().toString(36)}`;

      const nextSaved = matchingZone
        ? prev.savedZones
        : [
            {
              id: zoneId,
              label: buildZoneLabel(target),
              location: target,
              createdAt: new Date().toISOString(),
            },
            ...prev.savedZones,
          ];

      return {
        ...prev,
        primaryLocation: target,
        previousLocation:
          currentActive && !isSameLocation(currentActive, target)
            ? currentActive
            : null,
        savedZones: nextSaved,
        activeZoneId: zoneId,
      };
    });
  }, []);

  const resetLocation = useCallback(() => {
    setPrefs((prev) => ({
      ...prev,
      primaryLocation: null,
      previousLocation: null,
      savedZones: [],
      activeZoneId: null,
    }));
  }, []);

  const toggleCategory = useCallback((category: PublicationCategory) => {
    setPrefs((prev) => {
      const exists = prev.enabledCategories.includes(category);
      const enabledCategories = exists
        ? prev.enabledCategories.filter((c) => c !== category)
        : ALL_PUBLICATION_CATEGORIES.filter(
            (c) => c === category || prev.enabledCategories.includes(c)
          );
      return { ...prev, enabledCategories };
    });
  }, []);

  const restoreCategories = useCallback(() => {
    setPrefs((prev) => ({
      ...prev,
      enabledCategories: [...ALL_PUBLICATION_CATEGORIES],
      includeGeneralJurisdictionNews: true,
    }));
  }, []);

  const toggleIncludeGeneralJurisdictionNews = useCallback(() => {
    setPrefs((prev) => ({
      ...prev,
      includeGeneralJurisdictionNews: !prev.includeGeneralJurisdictionNews,
    }));
  }, []);

  const toggleFavoritePublication = useCallback((publicationId: string) => {
    setPrefs((prev) => {
      const exists = prev.favoritePublicationIds.includes(publicationId);
      const favoritePublicationIds = exists
        ? prev.favoritePublicationIds.filter((id) => id !== publicationId)
        : [...prev.favoritePublicationIds, publicationId];
      return { ...prev, favoritePublicationIds };
    });
  }, []);

  const toggleFavoritePlace = useCallback((placeId: string) => {
    setPrefs((prev) => {
      const exists = prev.favoritePlaceIds.includes(placeId);
      const favoritePlaceIds = exists
        ? prev.favoritePlaceIds.filter((id) => id !== placeId)
        : [...prev.favoritePlaceIds, placeId];
      return { ...prev, favoritePlaceIds };
    });
  }, []);

  return {
    prefs,
    setPrimaryLocation,
    addSavedZone,
    removeSavedZone,
    setActiveZoneId,
    promoteZoneToPrimary,
    restorePreviousLocation,
    resetLocation,
    toggleCategory,
    restoreCategories,
    toggleIncludeGeneralJurisdictionNews,
    toggleFavoritePublication,
    toggleFavoritePlace,
  };
}
