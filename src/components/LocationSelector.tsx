import {
  Check,
  Compass,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatLocationSubtitle,
  PILOT_LOCATIONS,
  VIRREYES_SUBZONES,
} from '../data/locationCatalog';
import {
  fetchCalles,
  fetchPartidos,
  fetchProvinces,
  reverseGeocode,
  searchLocations,
} from '../services/civicFeedService';
import {
  PartidoOption,
  ProvinceOption,
  ResolvedLocation,
  StreetOption,
} from '../types';

interface LocationSelectorProps {
  mode: 'onboarding' | 'modal' | 'inline';
  title?: string;
  subtitle?: string;
  confirmLabel?: string;
  initialLocation?: ResolvedLocation | null;
  previousLocation?: ResolvedLocation | null;
  onSelectLocation: (location: ResolvedLocation) => void;
  onExploreLocation?: (location: ResolvedLocation) => void;
  onAddZone?: (location: ResolvedLocation) => void;
  onRestorePrevious?: () => void;
  onResetLocation?: () => void;
  onCancel?: () => void;
}

export function LocationSelector({
  mode,
  title,
  subtitle,
  confirmLabel = 'Confirmar ubicación',
  initialLocation,
  previousLocation,
  onSelectLocation,
  onExploreLocation,
  onAddZone,
  onRestorePrevious,
  onResetLocation,
  onCancel,
}: LocationSelectorProps) {
  const [provinces, setProvinces] = useState<ProvinceOption[]>([]);
  const [partidos, setPartidos] = useState<PartidoOption[]>([]);
  const [partidoLocalidades, setPartidoLocalidades] = useState<ResolvedLocation[]>(
    []
  );
  const [searchResults, setSearchResults] = useState<ResolvedLocation[]>([]);

  const [selectedProvinceId, setSelectedProvinceId] = useState<string>(
    initialLocation?.provinceId ?? ''
  );
  const [selectedPartidoId, setSelectedPartidoId] = useState<string>(
    initialLocation?.partidoId ?? ''
  );
  const [selectedLocalidadId, setSelectedLocalidadId] = useState<string>(
    initialLocation?.id ?? ''
  );

  const [cityQuery, setCityQuery] = useState<string>('');
  const [isLoadingPartidos, setIsLoadingPartidos] = useState(false);
  const [isLoadingLocalidades, setIsLoadingLocalidades] = useState(false);
  const [isSearchingText, setIsSearchingText] = useState(false);

  const [draftLocation, setDraftLocation] = useState<ResolvedLocation | null>(
    initialLocation ?? null
  );
  const [barrioInput, setBarrioInput] = useState<string>(
    initialLocation?.barrioLabel ?? ''
  );
  const [streetQuery, setStreetQuery] = useState<string>('');
  const [streetResults, setStreetResults] = useState<StreetOption[]>([]);
  const [isSearchingStreets, setIsSearchingStreets] = useState(false);

  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Sync if initialLocation changes externally (e.g. clicking a saved zone)
  useEffect(() => {
    if (!initialLocation) return;
    setSelectedProvinceId(initialLocation.provinceId);
    setSelectedPartidoId(initialLocation.partidoId ?? '');
    setSelectedLocalidadId(initialLocation.id);
    setDraftLocation(initialLocation);
    setBarrioInput(initialLocation.barrioLabel ?? '');
    setCityQuery('');
  }, [
    initialLocation?.id,
    initialLocation?.provinceId,
    initialLocation?.partidoId,
    initialLocation?.barrioLabel,
  ]);

  // Close modal on Escape key
  useEffect(() => {
    if (mode !== 'modal' || !onCancel) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, onCancel]);

  // Load all Argentine provinces once
  useEffect(() => {
    let active = true;
    fetchProvinces()
      .then((list) => {
        if (active) setProvinces(list);
      })
      .catch((err) => {
        if (active) {
          setCatalogError(
            err instanceof Error
              ? err.message
              : 'No se pudo cargar el listado de provincias.'
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Load municipios/partidos/comunas whenever province changes
  useEffect(() => {
    if (!selectedProvinceId) {
      setPartidos([]);
      return;
    }
    let active = true;
    setIsLoadingPartidos(true);
    fetchPartidos(selectedProvinceId)
      .then((list) => {
        if (active) setPartidos(list);
      })
      .catch(() => {
        if (active) setPartidos([]);
      })
      .finally(() => {
        if (active) setIsLoadingPartidos(false);
      });
    return () => {
      active = false;
    };
  }, [selectedProvinceId]);

  // Load all localidades of the selected municipio/partido automatically (cascading)
  useEffect(() => {
    if (!selectedProvinceId || !selectedPartidoId) {
      setPartidoLocalidades([]);
      return;
    }
    let active = true;
    setIsLoadingLocalidades(true);
    setCatalogError(null);

    searchLocations({
      provinceId: selectedProvinceId,
      partidoId: selectedPartidoId,
    })
      .then((list) => {
        if (!active) return;
        setPartidoLocalidades(list);
        // If there is only 1 localidad in that partido/comuna (e.g., Palermo in Comuna 14), auto-pick it cleanly
        if (list.length === 1) {
          setSelectedLocalidadId(list[0].id);
          setDraftLocation((prev) =>
            prev && prev.id === list[0].id ? prev : list[0]
          );
        }
      })
      .catch((err) => {
        if (!active) return;
        setPartidoLocalidades([]);
        setCatalogError(
          err instanceof Error
            ? err.message
            : 'No se pudieron cargar las localidades del municipio.'
        );
      })
      .finally(() => {
        if (active) setIsLoadingLocalidades(false);
      });

    return () => {
      active = false;
    };
  }, [selectedProvinceId, selectedPartidoId]);

  // Optional free-text city search inside chosen province (or nationwide if none chosen)
  useEffect(() => {
    const trimmed = cityQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return;
    }

    const timer = window.setTimeout(() => {
      setIsSearchingText(true);
      setCatalogError(null);
      searchLocations({
        query: trimmed,
        provinceId: selectedProvinceId || undefined,
        partidoId: selectedPartidoId || undefined,
      })
        .then((results) => {
          setSearchResults(results);
        })
        .catch((err) => {
          setCatalogError(
            err instanceof Error
              ? err.message
              : 'Error al buscar localidades oficiales.'
          );
        })
        .finally(() => {
          setIsSearchingText(false);
        });
    }, 220);

    return () => window.clearTimeout(timer);
  }, [cityQuery, selectedProvinceId, selectedPartidoId]);

  // Optional Georef street lookup once a locality is drafted
  useEffect(() => {
    const trimmed = streetQuery.trim();
    if (!draftLocation || trimmed.length < 2) {
      setStreetResults([]);
      return;
    }

    const timer = window.setTimeout(() => {
      setIsSearchingStreets(true);
      fetchCalles({
        query: trimmed,
        provinceId: draftLocation.provinceId,
        partidoId: draftLocation.partidoId,
        localidadCensalId: draftLocation.localidadCensalId,
      })
        .then((list) => setStreetResults(list))
        .catch(() => setStreetResults([]))
        .finally(() => setIsSearchingStreets(false));
    }, 240);

    return () => window.clearTimeout(timer);
  }, [
    streetQuery,
    draftLocation?.id,
    draftLocation?.provinceId,
    draftLocation?.partidoId,
    draftLocation?.localidadCensalId,
  ]);

  const handleProvinceChange = (provId: string) => {
    setSelectedProvinceId(provId);
    setSelectedPartidoId('');
    setSelectedLocalidadId('');
    setPartidoLocalidades([]);
    setSearchResults([]);
    setCityQuery('');
    setDraftLocation(null);
    setBarrioInput('');
  };

  const handlePartidoChange = (partidoId: string) => {
    setSelectedPartidoId(partidoId);
    setSelectedLocalidadId('');
    setSearchResults([]);
    setCityQuery('');
    setDraftLocation(null);
    setBarrioInput('');
  };

  const handleLocalidadSelectById = (locId: string) => {
    setSelectedLocalidadId(locId);
    const found =
      partidoLocalidades.find((l) => l.id === locId) ??
      searchResults.find((l) => l.id === locId) ??
      null;
    if (found) {
      setDraftLocation(found);
      setBarrioInput('');
      setGpsError(null);
    } else {
      setDraftLocation(null);
    }
  };

  const handlePickLocation = (loc: ResolvedLocation) => {
    setSelectedProvinceId(loc.provinceId);
    setSelectedPartidoId(loc.partidoId ?? '');
    setSelectedLocalidadId(loc.id);
    setDraftLocation(loc);
    setBarrioInput(loc.barrioLabel ?? '');
    setCityQuery('');
    setSearchResults([]);
    setStreetQuery('');
    setStreetResults([]);
    setGpsError(null);
  };

  const handleUseGps = () => {
    if (!('geolocation' in navigator)) {
      setGpsError('Tu navegador no admite geolocalización o fue deshabilitada.');
      return;
    }

    setGpsLoading(true);
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const resolved = await reverseGeocode(
            pos.coords.latitude,
            pos.coords.longitude
          );
          handlePickLocation(resolved);
        } catch (err) {
          setGpsError(
            err instanceof Error
              ? err.message
              : 'No se pudo identificar tu localidad con esas coordenadas.'
          );
        } finally {
          setGpsLoading(false);
        }
      },
      (err) => {
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(
            'No autorizaste el acceso a la ubicación. Podés elegir tu ciudad manualmente arriba.'
          );
        } else {
          setGpsError(
            'No pudimos obtener tu ubicación en este momento. Elegila manualmente.'
          );
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  };

  const buildConfirmedLocation = (): ResolvedLocation | null => {
    if (!draftLocation) return null;
    const cleanBarrio = barrioInput.trim();
    return {
      ...draftLocation,
      barrioLabel: cleanBarrio || undefined,
    };
  };

  const handleConfirm = () => {
    const loc = buildConfirmedLocation();
    if (!loc) return;
    onSelectLocation(loc);
  };

  const isVirreyesDraft =
    draftLocation &&
    draftLocation.partidoName.toLowerCase() === 'san fernando' &&
    draftLocation.localidadName.toLowerCase() === 'virreyes';

  const body = (
    <div className="space-y-5">
      {mode !== 'inline' && (
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Compass className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Alerta en tu Barrio</span>
            </p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance">
              {title ?? 'Elegí tu ubicación'}
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              {subtitle ??
                'Seleccioná tu provincia, municipio o partido, localidad y barrio para ver información real de esa zona.'}
            </p>
          </div>

          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cerrar selector de ubicación"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Selección jerárquica real: Provincia -> Municipio/Partido -> Localidad -> Barrio */}
      <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-[#F6F7F9] p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1.5 text-xs">
            <span className="font-semibold text-slate-700">1. Provincia</span>
            <select
              aria-label="Seleccionar provincia"
              value={selectedProvinceId}
              onChange={(e) => handleProvinceChange(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              <option value="">Seleccioná una provincia...</option>
              {provinces.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-semibold text-slate-700">
              {selectedProvinceId === '02'
                ? '2. Comuna'
                : '2. Municipio o partido'}
            </span>
            <select
              aria-label={
                selectedProvinceId === '02'
                  ? 'Seleccionar comuna'
                  : 'Seleccionar municipio o partido'
              }
              disabled={!selectedProvinceId || isLoadingPartidos}
              value={selectedPartidoId}
              onChange={(e) => handlePartidoChange(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
            >
              <option value="">
                {!selectedProvinceId
                  ? 'Primero elegí una provincia'
                  : isLoadingPartidos
                  ? 'Cargando municipios...'
                  : selectedProvinceId === '02'
                  ? 'Elegí una comuna...'
                  : 'Elegí un municipio o partido...'}
              </option>
              {partidos.map((part) => (
                <option key={part.id} value={part.id}>
                  {part.nombre}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Paso 3A: Localidades cargadas del municipio/partido elegido */}
        {selectedPartidoId && (
          <div className="space-y-2">
            <label className="block space-y-1.5 text-xs">
              <span className="font-semibold text-slate-700">
                3. {selectedProvinceId === '02' ? 'Barrio oficial' : 'Localidad'}
              </span>
              <select
                aria-label="Seleccionar localidad"
                disabled={isLoadingLocalidades || partidoLocalidades.length === 0}
                value={selectedLocalidadId}
                onChange={(e) => handleLocalidadSelectById(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
              >
                <option value="">
                  {isLoadingLocalidades
                    ? 'Cargando localidades...'
                    : partidoLocalidades.length === 0
                    ? 'Sin localidades registradas en Georef'
                    : 'Elegí una localidad...'}
                </option>
                {partidoLocalidades.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.localidadName}
                  </option>
                ))}
              </select>
            </label>

            {partidoLocalidades.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {partidoLocalidades.slice(0, 12).map((loc) => {
                  const isActive = draftLocation?.id === loc.id;
                  return (
                    <button
                      key={loc.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handlePickLocation(loc)}
                      className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        isActive
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900'
                      }`}
                    >
                      {loc.localidadName}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Paso 3B: Búsqueda directa por nombre de ciudad */}
        <div className="space-y-1.5">
          <label
            htmlFor={`city-search-${mode}`}
            className="block text-xs font-semibold text-slate-700"
          >
            O escribí el nombre de tu ciudad o localidad
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id={`city-search-${mode}`}
              type="search"
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              placeholder="Ej. Palermo, Tigre, La Plata, Rosario, Córdoba..."
              className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
            {isSearchingText && (
              <Loader2
                className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-400"
                aria-hidden="true"
              />
            )}
          </div>
        </div>

        {catalogError && (
          <p className="text-xs font-medium text-red-700">{catalogError}</p>
        )}

        {searchResults.length > 0 && (
          <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
            {searchResults.map((loc) => {
              const isSelected = draftLocation?.id === loc.id;
              return (
                <button
                  key={`${loc.id}-${loc.partidoId ?? loc.partidoName}`}
                  type="button"
                  onClick={() => handlePickLocation(loc)}
                  className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                    isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {loc.localidadName}
                    </p>
                    <p
                      className={`truncate text-xs ${
                        isSelected ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {formatLocationSubtitle(loc)}
                    </p>
                  </div>
                  <span className="text-xs font-medium shrink-0">
                    {isSelected ? 'Seleccionada' : 'Elegir'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!isSearchingText &&
          cityQuery.trim().length >= 2 &&
          searchResults.length === 0 && (
            <p className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-600">
              No encontramos localidades con ese nombre en la selección actual. Probá quitar el filtro de provincia/municipio o revisar la ortografía.
            </p>
          )}

        {/* Paso 4: Barrio o zona cuando corresponda */}
        {draftLocation && (
          <div className="space-y-3 rounded-xl border border-slate-900/20 bg-white p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ubicación seleccionada</span>
                </p>
                <p className="text-sm font-bold text-slate-900">
                  {barrioInput.trim()
                    ? `${barrioInput.trim()}, ${draftLocation.localidadName}`
                    : draftLocation.localidadName}
                </p>
                <p className="text-xs text-slate-500">
                  {formatLocationSubtitle(draftLocation)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setDraftLocation(null);
                  setSelectedLocalidadId('');
                  setBarrioInput('');
                }}
                className="text-xs font-medium text-slate-500 underline underline-offset-4 hover:text-slate-900"
              >
                Limpiar
              </button>
            </div>

            {isVirreyesDraft ? (
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-slate-600">
                  4. Barrio o zona disponible en {draftLocation.localidadName}:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {VIRREYES_SUBZONES.map((sz) => {
                    const active = barrioInput === sz.name;
                    return (
                      <button
                        key={sz.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setBarrioInput(active ? '' : sz.name)
                        }
                        className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                        }`}
                      >
                        {sz.shortName}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Esta localidad no tiene subzonas predefinidas; podés indicar un barrio manualmente si lo deseás.
              </p>
            )}

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700">
                4. Barrio, zona o referencia (opcional)
              </span>
              <input
                type="text"
                value={barrioInput}
                onChange={(e) => setBarrioInput(e.target.value)}
                placeholder="Ej. Centro, Zona Norte, Estación..."
                className="h-10 w-full rounded-xl border border-slate-200 bg-[#F6F7F9] px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </label>

            <div className="space-y-1.5 border-t border-slate-100 pt-2.5">
              <label
                htmlFor={`street-search-${mode}`}
                className="block text-[11px] font-medium text-slate-600"
              >
                Buscar calle oficial de {draftLocation.localidadName} en Georef (opcional)
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id={`street-search-${mode}`}
                  type="search"
                  value={streetQuery}
                  onChange={(e) => setStreetQuery(e.target.value)}
                  placeholder="Escribí al menos 2 letras de una calle o avenida..."
                  className="h-9 w-full rounded-xl border border-slate-200 bg-[#F6F7F9] pl-8 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
                {isSearchingStreets && (
                  <Loader2
                    className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-slate-400"
                    aria-hidden="true"
                  />
                )}
              </div>

              {streetResults.length > 0 && (
                <div className="max-h-36 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                  {streetResults.slice(0, 8).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setBarrioInput(st.nombre);
                        setStreetQuery('');
                        setStreetResults([]);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50"
                    >
                      <span className="font-medium text-slate-800">{st.nombre}</span>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                        {st.categoria}
                        {st.alturaInicio && st.alturaFin
                          ? ` · ${st.alturaInicio}–${st.alturaFin}`
                          : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* GPS opcional con autorización expresa */}
        <div className="flex flex-col gap-2 border-t border-slate-200/80 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={handleUseGps}
            disabled={gpsLoading}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:text-slate-900 disabled:opacity-50"
          >
            {gpsLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {gpsLoading
                ? 'Detectando localidad...'
                : 'Usar ubicación del dispositivo (opcional)'}
            </span>
          </button>

          <span className="text-[11px] text-slate-500">
            Nunca se solicita GPS automáticamente.
          </span>
        </div>

        {gpsError && (
          <p className="text-xs font-medium text-orange-700">{gpsError}</p>
        )}
      </section>

      {/* Ejemplos piloto rápidos (nunca obligatorios) */}
      <section className="space-y-2">
        <p className="text-xs font-semibold text-slate-600">
          Accesos rápidos de referencia (opcional)
        </p>
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap">
          {PILOT_LOCATIONS.map((pilot) => {
            const active = draftLocation?.id === pilot.id;
            return (
              <button
                key={pilot.id}
                type="button"
                aria-pressed={active}
                onClick={() => handlePickLocation(pilot)}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {pilot.localidadName}
                  {pilot.partidoName !== pilot.localidadName
                    ? ` · ${pilot.partidoName}`
                    : ''}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Botones de acción */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          {previousLocation && onRestorePrevious && (
            <button
              type="button"
              onClick={onRestorePrevious}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Volver a {previousLocation.localidadName}</span>
            </button>
          )}
          {onResetLocation && (
            <button
              type="button"
              onClick={onResetLocation}
              className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-red-50 hover:text-red-700"
            >
              Restablecer ubicación
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
          )}

          {onExploreLocation && (
            <button
              type="button"
              disabled={!draftLocation}
              onClick={() => {
                const loc = buildConfirmedLocation();
                if (loc) onExploreLocation(loc);
              }}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Solo consultar</span>
            </button>
          )}

          {onAddZone && (
            <button
              type="button"
              disabled={!draftLocation}
              onClick={() => {
                const loc = buildConfirmedLocation();
                if (loc) onAddZone(loc);
              }}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Guardar como zona</span>
            </button>
          )}

          <button
            type="button"
            disabled={!draftLocation}
            onClick={handleConfirm}
            className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );

  if (mode === 'inline') {
    return (
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        {body}
      </div>
    );
  }

  if (mode === 'onboarding') {
    return (
      <div className="min-h-screen bg-[#F6F7F9] px-4 py-8 sm:px-6 sm:py-12">
        <div className="mx-auto max-w-2xl rounded-3xl border border-slate-200/90 bg-white p-6 shadow-[0_6px_30px_rgba(15,23,42,0.06)] sm:p-8">
          {body}
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Seleccionar ubicación"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7">
        {body}
      </div>
    </div>
  );
}
