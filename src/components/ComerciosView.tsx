import {
  Compass,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  Store,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAppLocation } from '../context/AppLocationContext';
import {
  detectPharmacyBrand,
  formatLocationSubtitle,
  haversineKm,
  KNOWN_PHARMACY_BRANDS,
  LUGARES_FILTER_GROUPS,
  LugaresFilterGroupId,
  mapPlaceCategoryToPreference,
} from '../data/locationCatalog';
import { reverseGeocode } from '../services/civicFeedService';
import { NavSection } from '../types';
import { ComercioCard } from './ComercioCard';

interface ComerciosViewProps {
  onShowPlaceOnMap: (id: string) => void;
  onNavigate: (section: NavSection) => void;
  onOpenLocationPicker: () => void;
}

const INDEPENDENT_BRAND_KEY = '__independent__';

export function ComerciosView({
  onShowPlaceOnMap,
  onNavigate,
  onOpenLocationPicker,
}: ComerciosViewProps) {
  const {
    effectiveLocation,
    feed,
    isLoading,
    isRefreshing,
    errorMessage,
    prefs,
    refreshFeed,
    exploreLocation,
    toggleFavoritePlace,
  } = useAppLocation();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<LugaresFilterGroupId>('all');
  const [selectedBrand, setSelectedBrand] = useState<string>('all');
  const [comercioKindFilter, setComercioKindFilter] = useState<
    'all' | 'physical' | 'pickup'
  >('all');
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  useEffect(() => {
    setSearchQuery('');
    setSelectedGroup('all');
    setSelectedBrand('all');
    setComercioKindFilter('all');
    setGpsError(null);
  }, [effectiveLocation?.id, effectiveLocation?.coordinates.lat, effectiveLocation?.coordinates.lng]);

  useEffect(() => {
    if (selectedGroup !== 'farmacias') {
      setSelectedBrand('all');
    }
    if (selectedGroup !== 'comercios') {
      setComercioKindFilter('all');
    }
  }, [selectedGroup]);

  const allPlaces = feed?.places ?? [];

  // Respect user category preferences from Tu Barrio and sort nearest first
  const enabledPlaces = useMemo(() => {
    const filtered = allPlaces.filter((place) =>
      prefs.enabledCategories.includes(mapPlaceCategoryToPreference(place.category))
    );
    if (!effectiveLocation) return filtered;
    return [...filtered].sort((a, b) => {
      const da = a.coordinates
        ? haversineKm(effectiveLocation.coordinates, a.coordinates)
        : 9999;
      const db = b.coordinates
        ? haversineKm(effectiveLocation.coordinates, b.coordinates)
        : 9999;
      return da - db;
    });
  }, [allPlaces, prefs.enabledCategories, effectiveLocation]);

  const visibleFilterGroups = useMemo(
    () =>
      LUGARES_FILTER_GROUPS.filter((group) =>
        group.categories.some((cat) =>
          prefs.enabledCategories.includes(mapPlaceCategoryToPreference(cat))
        )
      ).filter((group) => {
        if (group.id !== 'cultura') return true;
        return enabledPlaces.some((p) => p.category === 'cultura');
      }),
    [prefs.enabledCategories, enabledPlaces]
  );

  const countsByGroup = useMemo(() => {
    const map = new Map<LugaresFilterGroupId, number>();
    for (const group of LUGARES_FILTER_GROUPS) {
      map.set(
        group.id,
        enabledPlaces.filter((p) => group.categories.includes(p.category)).length
      );
    }
    return map;
  }, [enabledPlaces]);

  const pharmacyPlaces = useMemo(
    () =>
      enabledPlaces.filter(
        (p) => p.category === 'farmacia' && p.placeKind !== 'pickup_point'
      ),
    [enabledPlaces]
  );

  const comercioStats = useMemo(() => {
    const list = enabledPlaces.filter((p) => p.category === 'comercio');
    const pickupCount = list.filter((p) => p.placeKind === 'pickup_point').length;
    return {
      total: list.length,
      pickupCount,
      physicalCount: list.length - pickupCount,
    };
  }, [enabledPlaces]);

  const brandOptions = useMemo(() => {
    const counts = new Map<string, number>();
    let independentCount = 0;

    for (const p of pharmacyPlaces) {
      if (p.brand) {
        counts.set(p.brand, (counts.get(p.brand) ?? 0) + 1);
      } else {
        independentCount += 1;
      }
    }

    const orderedKnown = KNOWN_PHARMACY_BRANDS.map((brand) => ({
      key: brand,
      label: brand,
      count: counts.get(brand) ?? 0,
    }));

    const extraBrands = Array.from(counts.keys())
      .filter(
        (b) =>
          !KNOWN_PHARMACY_BRANDS.includes(
            b as (typeof KNOWN_PHARMACY_BRANDS)[number]
          )
      )
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map((brand) => ({
        key: brand,
        label: brand,
        count: counts.get(brand) ?? 0,
      }));

    return {
      chains: [...orderedKnown, ...extraBrands],
      independentCount,
    };
  }, [pharmacyPlaces]);

  const activeGroupDef = useMemo(
    () => LUGARES_FILTER_GROUPS.find((g) => g.id === selectedGroup) ?? null,
    [selectedGroup]
  );

  const filteredPlaces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enabledPlaces.filter((place) => {
      if (activeGroupDef && !activeGroupDef.categories.includes(place.category)) {
        return false;
      }
      if (selectedGroup === 'farmacias') {
        if (place.placeKind === 'pickup_point') return false;
        if (selectedBrand !== 'all') {
          if (selectedBrand === INDEPENDENT_BRAND_KEY) {
            if (place.brand) return false;
          } else if (place.brand !== selectedBrand) {
            return false;
          }
        }
      }
      if (selectedGroup === 'comercios' && comercioKindFilter !== 'all') {
        if (comercioKindFilter === 'pickup' && place.placeKind !== 'pickup_point') {
          return false;
        }
        if (comercioKindFilter === 'physical' && place.placeKind === 'pickup_point') {
          return false;
        }
      }
      if (!q) return true;
      return (
        place.name.toLowerCase().includes(q) ||
        place.description.toLowerCase().includes(q) ||
        place.addressLabel.toLowerCase().includes(q) ||
        place.localidadName.toLowerCase().includes(q) ||
        (place.brand ?? '').toLowerCase().includes(q) ||
        (place.subcategory ?? '').toLowerCase().includes(q)
      );
    });
  }, [
    enabledPlaces,
    activeGroupDef,
    selectedGroup,
    selectedBrand,
    comercioKindFilter,
    searchQuery,
  ]);

  if (!effectiveLocation) return null;

  const searchedBrand = detectPharmacyBrand(searchQuery);

  const handleUseGps = () => {
    if (!('geolocation' in navigator)) {
      setGpsError('Tu navegador no admite geolocalización.');
      return;
    }
    setGpsError(null);
    setIsLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const resolved = await reverseGeocode(
            pos.coords.latitude,
            pos.coords.longitude
          );
          exploreLocation(resolved);
        } catch (err) {
          setGpsError(
            err instanceof Error
              ? err.message
              : 'No se pudo resolver tu ubicación actual.'
          );
        } finally {
          setIsLocatingGps(false);
        }
      },
      (geoErr) => {
        setIsLocatingGps(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGpsError(
            'Permiso de ubicación denegado. Podés elegir la localidad manualmente.'
          );
        } else {
          setGpsError('No se pudo obtener la posición GPS actual.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedGroup('all');
    setSelectedBrand('all');
    setComercioKindFilter('all');
  };

  const hasActiveFilters =
    Boolean(searchQuery) ||
    selectedGroup !== 'all' ||
    selectedBrand !== 'all' ||
    comercioKindFilter !== 'all';

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>
              {formatLocationSubtitle(effectiveLocation)}
              {effectiveLocation.source === 'gps' ? ' · GPS activo' : ''}
            </span>
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Lugares
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleUseGps}
            disabled={isLocatingGps || isLoading}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isLocatingGps ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Navigation className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            )}
            <span>{isLocatingGps ? 'Ubicando...' : 'Cerca de mí (GPS)'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenLocationPicker}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <Compass className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>Cambiar lugar</span>
          </button>

          <button
            type="button"
            onClick={refreshFeed}
            disabled={isLoading || isRefreshing}
            aria-label="Actualizar lugares"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'Actualizando...' : 'Actualizar'}</span>
          </button>
        </div>
      </header>

      {gpsError && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50/70 px-4 py-3 text-xs font-medium text-orange-900">
          {gpsError}
        </div>
      )}

      {errorMessage && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50/70 px-4 py-3 text-xs font-medium text-orange-900">
          No se pudieron actualizar los lugares: {errorMessage}
        </div>
      )}

      {/* Search & Category Filter Rail */}
      <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-4">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Buscar en ${effectiveLocation.localidadName}: farmacia, marca, hospital, plaza, escuela...`}
            aria-label="Buscar lugares verificados"
            className="h-10 w-full rounded-xl border border-slate-200 bg-[#F6F7F9] pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpiar búsqueda"
              className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5 md:flex-wrap"
          role="group"
          aria-label="Filtrar por categoría"
        >
          <button
            type="button"
            onClick={() => setSelectedGroup('all')}
            className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              selectedGroup === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            Todos ({enabledPlaces.length})
          </button>
          {visibleFilterGroups.map((group) => {
            const count = countsByGroup.get(group.id) ?? 0;
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => setSelectedGroup(group.id)}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  selectedGroup === group.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {group.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Pharmacy Brand / Chain Filter when Farmacias is active */}
        {selectedGroup === 'farmacias' && (
          <div className="border-t border-slate-100 pt-2.5">
            <div className="mb-1.5 text-[11px] font-semibold text-slate-500">
              Filtrar por marca o cadena
            </div>
            <div
              className="no-scrollbar flex items-center gap-1.5 overflow-x-auto md:flex-wrap"
              role="group"
              aria-label="Filtrar farmacias por marca o cadena"
            >
              <button
                type="button"
                onClick={() => setSelectedBrand('all')}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  selectedBrand === 'all'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                Todas ({pharmacyPlaces.length})
              </button>

              {brandOptions.chains.map((b) => (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => setSelectedBrand(b.key)}
                  className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    selectedBrand === b.key
                      ? 'bg-emerald-700 text-white'
                      : b.count === 0
                      ? 'bg-slate-50 text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70 hover:text-slate-900'
                  }`}
                >
                  {b.label} ({b.count})
                </button>
              ))}

              <button
                type="button"
                onClick={() => setSelectedBrand(INDEPENDENT_BRAND_KEY)}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  selectedBrand === INDEPENDENT_BRAND_KEY
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                Otras ({brandOptions.independentCount})
              </button>
            </div>
          </div>
        )}

        {/* Pickup points vs physical stores separation under Comercios */}
        {selectedGroup === 'comercios' && comercioStats.pickupCount > 0 && (
          <div className="border-t border-slate-100 pt-2.5">
            <div className="mb-1.5 text-[11px] font-semibold text-slate-500">
              Tipo de establecimiento (puntos de retiro separados de farmacias)
            </div>
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto md:flex-wrap">
              <button
                type="button"
                onClick={() => setComercioKindFilter('all')}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  comercioKindFilter === 'all'
                    ? 'bg-slate-800 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                Todos ({comercioStats.total})
              </button>
              <button
                type="button"
                onClick={() => setComercioKindFilter('physical')}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  comercioKindFilter === 'physical'
                    ? 'bg-slate-800 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                Locales comerciales ({comercioStats.physicalCount})
              </button>
              <button
                type="button"
                onClick={() => setComercioKindFilter('pickup')}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  comercioKindFilter === 'pickup'
                    ? 'bg-amber-700 text-white'
                    : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
                }`}
              >
                Puntos de retiro online ({comercioStats.pickupCount})
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span className="tabular-nums">
          Mostrando {filteredPlaces.length} de {enabledPlaces.length} registros verificados
        </span>

        <div className="flex items-center gap-3">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="font-medium text-slate-700 underline underline-offset-4 hover:text-slate-900"
            >
              Limpiar filtros
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('mapa')}
            className="inline-flex items-center gap-1 font-medium text-slate-800 hover:text-slate-950"
          >
            <MapPin className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>Ver en el mapa</span>
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-3.5 md:grid-cols-2">
          {[0, 1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-44 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-5"
            />
          ))}
        </div>
      ) : filteredPlaces.length > 0 ? (
        <div className="grid gap-3.5 md:grid-cols-2">
          {filteredPlaces.map((place) => (
            <ComercioCard
              key={place.id}
              place={place}
              referenceCoordinates={effectiveLocation.coordinates}
              isFavorite={prefs.favoritePlaceIds.includes(place.id)}
              onToggleFavorite={toggleFavoritePlace}
              onShowOnMap={place.coordinates ? onShowPlaceOnMap : undefined}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="mx-auto max-w-md space-y-3">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Store className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              {selectedGroup === 'farmacias' &&
              selectedBrand !== 'all' &&
              selectedBrand !== INDEPENDENT_BRAND_KEY
                ? `Sin sucursales verificadas de ${selectedBrand} en ${effectiveLocation.localidadName}`
                : searchedBrand
                ? `Sin sucursales verificadas de ${searchedBrand} en ${effectiveLocation.localidadName}`
                : allPlaces.length === 0
                ? `Sin lugares disponibles en ${effectiveLocation.localidadName}`
                : activeGroupDef
                ? `Sin ${activeGroupDef.label.toLowerCase()} en ${effectiveLocation.localidadName}`
                : 'No hay lugares visibles con los filtros actuales'}
            </h2>
            <p className="text-sm text-slate-600">
              {selectedGroup === 'farmacias' &&
              selectedBrand !== 'all' &&
              selectedBrand !== INDEPENDENT_BRAND_KEY
                ? `La cobertura pública de ${selectedBrand} no registra sucursales en esta ubicación o no se encuentra disponible sin acceso restringido.`
                : searchedBrand
                ? `No encontramos sucursales públicas verificadas de ${searchedBrand} dentro de ${effectiveLocation.localidadName}.`
                : allPlaces.length === 0
                ? 'Todavía no hay establecimientos cargados para esta localidad en los registros públicos integrados.'
                : 'Probá cambiar la búsqueda o revisar tus categorías activas.'}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex min-h-[40px] items-center rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                >
                  Ver todos ({enabledPlaces.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('tu-barrio')}
                className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Configurar en Tu Barrio
              </button>
              <button
                type="button"
                onClick={() => onNavigate('mapa')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ver en el mapa</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
