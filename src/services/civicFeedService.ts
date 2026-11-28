import {
  CivicFeedResponse,
  PartidoOption,
  ProvinceOption,
  ResolvedLocation,
  StreetOption,
} from '../types';

export async function fetchProvinces(): Promise<ProvinceOption[]> {
  const res = await fetch('/api/locations/provinces', {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`No se pudieron cargar las provincias (${res.status})`);
  }
  const data = (await res.json()) as { provinces: ProvinceOption[] };
  return data.provinces ?? [];
}

export async function fetchPartidos(provinceId: string): Promise<PartidoOption[]> {
  const res = await fetch(
    `/api/locations/partidos?provinceId=${encodeURIComponent(provinceId)}`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    throw new Error(`No se pudieron cargar los partidos (${res.status})`);
  }
  const data = (await res.json()) as { partidos: PartidoOption[] };
  return data.partidos ?? [];
}

export async function searchLocations(params: {
  query?: string;
  provinceId?: string;
  partidoId?: string;
}): Promise<ResolvedLocation[]> {
  const sp = new URLSearchParams();
  if (params.query) sp.set('q', params.query);
  if (params.provinceId) sp.set('provinceId', params.provinceId);
  if (params.partidoId) sp.set('partidoId', params.partidoId);

  const res = await fetch(`/api/locations/search?${sp.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Error al buscar localidades (${res.status})`);
  }
  const data = (await res.json()) as { locations: ResolvedLocation[] };
  return data.locations ?? [];
}

export async function fetchCalles(params: {
  query: string;
  provinceId?: string;
  partidoId?: string;
  localidadCensalId?: string;
}): Promise<StreetOption[]> {
  const sp = new URLSearchParams();
  sp.set('q', params.query);
  if (params.provinceId) sp.set('provinceId', params.provinceId);
  if (params.partidoId) sp.set('partidoId', params.partidoId);
  if (params.localidadCensalId) {
    sp.set('localidadCensalId', params.localidadCensalId);
  }

  const res = await fetch(`/api/locations/calles?${sp.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Error al consultar calles (${res.status})`);
  }
  const data = (await res.json()) as { calles: StreetOption[] };
  return data.calles ?? [];
}

export async function reverseGeocode(
  lat: number,
  lng: number
): Promise<ResolvedLocation> {
  const res = await fetch(
    `/api/locations/reverse?lat=${encodeURIComponent(
      String(lat)
    )}&lng=${encodeURIComponent(String(lng))}`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `No se pudo determinar la localidad (${res.status})`);
  }
  const data = (await res.json()) as { location: ResolvedLocation };
  return data.location;
}

export async function fetchCivicFeed(
  location: ResolvedLocation,
  forceRefresh = false,
  signal?: AbortSignal
): Promise<CivicFeedResponse> {
  const sp = new URLSearchParams({
    id: location.id,
    provinceId: location.provinceId,
    provinceName: location.provinceName,
    partidoName: location.partidoName,
    localidadName: location.localidadName,
    lat: String(location.coordinates.lat),
    lng: String(location.coordinates.lng),
    source: location.source,
  });

  if (location.partidoId) sp.set('partidoId', location.partidoId);
  if (location.municipioId) sp.set('municipioId', location.municipioId);
  if (location.municipioName) sp.set('municipioName', location.municipioName);
  if (location.localidadCensalId) {
    sp.set('localidadCensalId', location.localidadCensalId);
  }
  if (location.barrioLabel) sp.set('barrioLabel', location.barrioLabel);
  if (forceRefresh) sp.set('refresh', '1');

  const response = await fetch(`/api/feed?${sp.toString()}`, {
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(`No se pudo consultar el servidor (${response.status})`);
  }

  return (await response.json()) as CivicFeedResponse;
}

export function formatCheckedAt(isoString: string): string {
  const parsed = Date.parse(isoString);
  if (Number.isNaN(parsed)) return isoString;
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(parsed));
}
