import L from 'leaflet';
import {
  AlertTriangle,
  Bookmark,
  Calendar,
  Clock,
  Compass,
  ExternalLink,
  Layers,
  Map as MapIcon,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppLocation } from '../context/AppLocationContext';
import {
  CATEGORY_LABELS,
  comparePublicationsByPriority,
  DIRECTORY_CATEGORY_LABELS,
  formatDistanceLabel,
  formatLocationSubtitle,
  GEOGRAPHIC_SCOPE_LABELS,
  haversineKm,
  isSameLocation,
  mapPlaceCategoryToPreference,
  VERIFICATION_LABELS,
} from '../data/locationCatalog';
import { formatCheckedAt } from '../services/civicFeedService';
import {
  AlertSeverity,
  CivicPublication,
  DirectoryCategory,
  DirectoryPlace,
  MapFocusTarget,
  PublicationCategory,
} from '../types';
import {
  BaseMapId,
  DEFAULT_BASE_MAP_ID,
  MAP_BASE_LAYERS,
  MAP_BASE_LAYER_ORDER,
  resolveNextFallbackBaseMap,
  shouldTriggerTileFallback,
} from '../utils/mapBaseLayers';
import {
  clusterMapMarkers,
  MapClusterNode,
  MapMarkerPoint,
} from '../utils/mapClustering';
import {
  getMapPlaceColor,
  getMapSeverityColor,
  isPlaceVisibleOnMap,
  isPublicationVisibleOnMap,
  MAP_COLORS,
} from '../utils/mapSymbology';
import {
  formatWeatherValidityWindow,
  WEATHER_LEVEL_VISUALS,
} from '../utils/weatherFormatting';
import { StatusIndicator } from './StatusIndicator';

interface MapaViewProps {
  focusTarget: MapFocusTarget | null;
  onClearFocusTarget: () => void;
  onOpenLocationPicker?: () => void;
}

type SelectedMapItem =
  | { kind: 'publication'; data: CivicPublication }
  | { kind: 'place'; data: DirectoryPlace };

const MAP_CATEGORY_FILTERS: PublicationCategory[] = [
  'clima',
  'transporte',
  'cortes',
  'servicios',
  'salud',
  'seguridad',
];

function createPublicationPinIcon(
  severity: AlertSeverity,
  isSelected: boolean
): L.DivIcon {
  const color = getMapSeverityColor(severity);
  const ring = isSelected
    ? 'box-shadow: 0 0 0 4px rgba(15, 23, 42, 0.24); transform: scale(1.12);'
    : 'box-shadow: 0 2px 6px rgba(15, 23, 42, 0.22);';
  const symbol =
    severity === 'urgente'
      ? '!'
      : severity === 'precaucion'
      ? '▲'
      : severity === 'resuelto'
      ? '✓'
      : 'i';

  return L.divIcon({
    className: 'custom-barrio-pin',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    html: `<div style="width:30px;height:30px;border-radius:9999px;background:${color};border:2.5px solid #ffffff;color:#ffffff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;line-height:1;transition:transform 150ms ease;${ring}">${symbol}</div>`,
  });
}

function createPlacePinIcon(
  category: DirectoryCategory,
  isSelected: boolean
): L.DivIcon {
  const color = getMapPlaceColor(category);
  const ring = isSelected
    ? 'box-shadow: 0 0 0 4px rgba(15, 23, 42, 0.24); transform: scale(1.12);'
    : 'box-shadow: 0 2px 6px rgba(15, 23, 42, 0.22);';

  return L.divIcon({
    className: 'custom-barrio-pin',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="width:28px;height:28px;border-radius:9px;background:${color};border:2px solid #ffffff;color:#ffffff;display:flex;align-items:center;justify-content:center;transition:transform 150ms ease;${ring}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg></div>`,
  });
}

function createClusterPinIcon(cluster: MapClusterNode): L.DivIcon {
  const bg =
    cluster.urgentCount > 0
      ? MAP_COLORS.urgent
      : cluster.cautionCount > 0
      ? MAP_COLORS.caution
      : cluster.publicationsCount > 0
      ? MAP_COLORS.informative
      : MAP_COLORS.healthAndPharmacy;
  const size = cluster.count >= 50 ? 40 : cluster.count >= 10 ? 36 : 32;
  const half = size / 2;

  return L.divIcon({
    className: 'custom-barrio-pin',
    iconSize: [size, size],
    iconAnchor: [half, half],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2.5px solid #ffffff;color:#ffffff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;font-variant-numeric:tabular-nums;box-shadow:0 3px 10px rgba(15,23,42,0.28);">${cluster.count}</div>`,
  });
}

export function MapaView({
  focusTarget,
  onClearFocusTarget,
  onOpenLocationPicker,
}: MapaViewProps) {
  const {
    effectiveLocation,
    isExploringOther,
    feed,
    isLoading,
    isRefreshing,
    errorMessage,
    prefs,
    refreshFeed,
    selectSavedZone,
    clearExploredLocation,
    toggleFavoritePublication,
    toggleFavoritePlace,
  } = useAppLocation();

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const wmsLayerInstancesRef = useRef<Map<string, L.TileLayer.WMS>>(new Map());
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const attemptedBaseMapsRef = useRef<Set<BaseMapId>>(new Set());

  const [mapReady, setMapReady] = useState(false);
  const [activeBaseMapId, setActiveBaseMapId] = useState<BaseMapId>(
    DEFAULT_BASE_MAP_ID
  );
  const [baseMapRetryNonce, setBaseMapRetryNonce] = useState(0);
  const [baseMapNotice, setBaseMapNotice] = useState<string | null>(null);
  const [baseMapError, setBaseMapError] = useState<string | null>(null);
  const [wmsErrorLayerNames, setWmsErrorLayerNames] = useState<string[]>([]);

  const [showPublications, setShowPublications] = useState(true);
  const [showPlaces, setShowPlaces] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<PublicationCategory | 'all'>('all');
  const [mapZoom, setMapZoom] = useState(14);
  const [activeWmsLayerIds, setActiveWmsLayerIds] = useState<string[]>([]);
  const [selectedItem, setSelectedItem] = useState<SelectedMapItem | null>(null);
  const [activeFocusLabel, setActiveFocusLabel] = useState<string>('center');
  const [activeListTab, setActiveListTab] = useState<'alerts' | 'places'>('alerts');

  const geolocatedPublications = useMemo(() => {
    const list = feed?.publications ?? [];
    return list
      .filter(
        (p) =>
          isPublicationVisibleOnMap(p) &&
          prefs.enabledCategories.includes(p.category) &&
          (categoryFilter === 'all' || p.category === categoryFilter)
      )
      .sort(comparePublicationsByPriority);
  }, [feed, prefs.enabledCategories, categoryFilter]);

  const geolocatedPlaces = useMemo(() => {
    const filtered = (feed?.places ?? []).filter((p) => {
      if (!isPlaceVisibleOnMap(p)) return false;
      const prefCat = mapPlaceCategoryToPreference(p.category);
      if (!prefs.enabledCategories.includes(prefCat)) return false;
      if (categoryFilter !== 'all' && prefCat !== categoryFilter) return false;
      return true;
    });
    if (!effectiveLocation) return filtered;
    return filtered.sort((a, b) => {
      const da = a.coordinates
        ? haversineKm(effectiveLocation.coordinates, a.coordinates)
        : 9999;
      const db = b.coordinates
        ? haversineKm(effectiveLocation.coordinates, b.coordinates)
        : 9999;
      return da - db;
    });
  }, [feed, prefs.enabledCategories, categoryFilter, effectiveLocation]);

  const subZones = feed?.jurisdiction.availableSubZones ?? [];

  // Initialize Leaflet map reactively once effectiveLocation and container are available
  useEffect(() => {
    if (!effectiveLocation) return;
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [
        effectiveLocation.coordinates.lat,
        effectiveLocation.coordinates.lng,
      ],
      zoom: 14,
      zoomControl: true,
    });

    const markersLayer = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    markersLayerRef.current = markersLayer;
    setMapZoom(map.getZoom());
    setMapReady(true);

    const handleZoomEnd = () => {
      setMapZoom(map.getZoom());
    };
    map.on('zoomend', handleZoomEnd);

    const handleResize = () => {
      map.invalidateSize({ pan: false });
    };
    window.addEventListener('resize', handleResize);

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => {
        map.invalidateSize({ pan: false });
      });
      observer.observe(container);
      resizeObserverRef.current = observer;
    }

    const timer = window.setTimeout(() => {
      map.invalidateSize({ pan: false });
    }, 100);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
      map.off('zoomend', handleZoomEnd);
    };
  }, [effectiveLocation]);

  // Clean up Leaflet instance & observers on component unmount
  useEffect(() => {
    return () => {
      resizeObserverRef.current?.disconnect();
      resizeObserverRef.current = null;
      if (baseLayerRef.current) {
        baseLayerRef.current.remove();
        baseLayerRef.current = null;
      }
      wmsLayerInstancesRef.current.clear();
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      markersLayerRef.current = null;
    };
  }, []);

  // Mount & manage active official base tile layer (IGN Argenmap + OpenStreetMap fallback)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!mapReady || !map) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }

    const def = MAP_BASE_LAYERS[activeBaseMapId];
    let cancelled = false;
    let loadedTiles = 0;
    let consecutiveErrors = 0;

    const tileLayer = L.tileLayer(def.urlTemplate, {
      attribution: def.attribution,
      minZoom: def.minZoom,
      maxZoom: def.maxZoom,
      tms: def.tms,
    });

    const handleTileLoad = () => {
      if (cancelled) return;
      loadedTiles += 1;
      consecutiveErrors = 0;
      setBaseMapError(null);
    };

    const handleTileError = () => {
      if (cancelled) return;
      consecutiveErrors += 1;
      if (!shouldTriggerTileFallback(consecutiveErrors, loadedTiles)) {
        return;
      }

      attemptedBaseMapsRef.current.add(activeBaseMapId);
      const nextFallback = resolveNextFallbackBaseMap(
        activeBaseMapId,
        attemptedBaseMapsRef.current
      );

      if (nextFallback) {
        setBaseMapNotice(
          `${def.label} no respondió al cargar los mosaicos. Se activó el respaldo automático (${nextFallback.label}).`
        );
        setActiveBaseMapId(nextFallback.id);
      } else {
        setBaseMapError(
          'No se pudieron cargar los mosaicos de IGN Argenmap ni de OpenStreetMap. Verificá tu conexión o reintentá.'
        );
      }
    };

    tileLayer.on('tileload', handleTileLoad);
    tileLayer.on('tileerror', handleTileError);
    tileLayer.addTo(map);
    tileLayer.bringToBack();
    baseLayerRef.current = tileLayer;

    return () => {
      cancelled = true;
      tileLayer.off('tileload', handleTileLoad);
      tileLayer.off('tileerror', handleTileError);
      if (map.hasLayer(tileLayer)) {
        map.removeLayer(tileLayer);
      }
      if (baseLayerRef.current === tileLayer) {
        baseLayerRef.current = null;
      }
    };
  }, [mapReady, activeBaseMapId, baseMapRetryNonce]);

  // Close selected marker panel cleanly on Escape key
  useEffect(() => {
    if (!selectedItem) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedItem(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedItem]);

  // Re-center map smoothly & reset transient WMS notices whenever active location changes
  useEffect(() => {
    if (!effectiveLocation) return;
    const map = mapInstanceRef.current;
    if (!map) return;
    setSelectedItem(null);
    setActiveFocusLabel('center');
    setWmsErrorLayerNames([]);
    map.flyTo(
      [effectiveLocation.coordinates.lat, effectiveLocation.coordinates.lng],
      14,
      { duration: 0.5 }
    );
  }, [
    effectiveLocation?.id,
    effectiveLocation?.coordinates.lat,
    effectiveLocation?.coordinates.lng,
  ]);

  // Synchronize Leaflet WMS overlays strictly against feed.mapLayers for the current jurisdiction
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!mapReady || !map) return;

    const availableLayers = feed?.mapLayers ?? [];
    const availableIds = new Set(
      availableLayers.filter((l) => l.status === 'ok').map((l) => l.id)
    );
    const activeSet = new Set(
      activeWmsLayerIds.filter((id) => availableIds.has(id))
    );

    // Remove deselected or out-of-jurisdiction WMS layers
    for (const [id, tileLayer] of wmsLayerInstancesRef.current.entries()) {
      if (!activeSet.has(id)) {
        map.removeLayer(tileLayer);
        wmsLayerInstancesRef.current.delete(id);
        const layerMeta = availableLayers.find((l) => l.id === id);
        if (layerMeta) {
          setWmsErrorLayerNames((prev) =>
            prev.filter((name) => name !== layerMeta.name)
          );
        }
      }
    }

    // Add newly enabled WMS layers with tileerror tracking
    for (const layerDef of availableLayers) {
      if (!activeSet.has(layerDef.id)) continue;
      if (wmsLayerInstancesRef.current.has(layerDef.id)) continue;

      let wmsLoaded = 0;
      let wmsErrors = 0;
      const wmsLayer = L.tileLayer.wms(layerDef.wmsUrl, {
        layers: layerDef.wmsLayers,
        format: 'image/png',
        transparent: true,
        version: '1.1.1',
        attribution: layerDef.attribution,
        opacity: 0.8,
      });

      wmsLayer.on('tileload', () => {
        wmsLoaded += 1;
        setWmsErrorLayerNames((prev) =>
          prev.filter((name) => name !== layerDef.name)
        );
      });

      wmsLayer.on('tileerror', () => {
        wmsErrors += 1;
        if (wmsLoaded === 0 && wmsErrors >= 3) {
          setWmsErrorLayerNames((prev) =>
            prev.includes(layerDef.name) ? prev : [...prev, layerDef.name]
          );
        }
      });

      wmsLayer.addTo(map);
      wmsLayerInstancesRef.current.set(layerDef.id, wmsLayer);
    }
  }, [mapReady, feed?.mapLayers, activeWmsLayerIds]);

  // Sync incoming focusTarget
  useEffect(() => {
    if (!focusTarget || !feed) return;
    const map = mapInstanceRef.current;

    if (focusTarget.kind === 'publication') {
      const targetPub = feed.publications.find(
        (p) => p.id === focusTarget.id && isPublicationVisibleOnMap(p)
      );
      if (targetPub?.coordinates) {
        setShowPublications(true);
        setSelectedItem({ kind: 'publication', data: targetPub });
        if (map) {
          map.flyTo([targetPub.coordinates.lat, targetPub.coordinates.lng], 16, {
            duration: 0.5,
          });
        }
      }
    } else {
      const targetPlace = feed.places.find(
        (pl) => pl.id === focusTarget.id && isPlaceVisibleOnMap(pl)
      );
      if (targetPlace?.coordinates) {
        setShowPlaces(true);
        setSelectedItem({ kind: 'place', data: targetPlace });
        if (map) {
          map.flyTo(
            [targetPlace.coordinates.lat, targetPlace.coordinates.lng],
            16,
            { duration: 0.5 }
          );
        }
      }
    }

    onClearFocusTarget();
  }, [focusTarget, feed, onClearFocusTarget]);

  const clusteredNodes = useMemo(() => {
    const points: MapMarkerPoint[] = [];

    if (showPlaces) {
      for (const place of geolocatedPlaces) {
        if (!place.coordinates) continue;
        points.push({
          id: place.id,
          kind: 'place',
          lat: place.coordinates.lat,
          lng: place.coordinates.lng,
          category: place.category,
          place,
        });
      }
    }

    if (showPublications) {
      for (const pub of geolocatedPublications) {
        if (!pub.coordinates) continue;
        points.push({
          id: pub.id,
          kind: 'publication',
          lat: pub.coordinates.lat,
          lng: pub.coordinates.lng,
          severity: pub.severity,
          publication: pub,
        });
      }
    }

    return clusterMapMarkers(points, mapZoom, {
      unclusterZoom: 16,
      radiusPx: 44,
    });
  }, [showPlaces, showPublications, geolocatedPlaces, geolocatedPublications, mapZoom]);

  // Render zoom-adaptive clusters & individual markers cleanly
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;

    layer.clearLayers();

    const severityZOffset: Record<AlertSeverity, number> = {
      urgente: 400,
      precaucion: 300,
      resuelto: 200,
      informativo: 100,
    };

    for (const node of clusteredNodes) {
      if (node.type === 'cluster') {
        const clusterMarker = L.marker([node.lat, node.lng], {
          icon: createClusterPinIcon(node),
          title: `${node.count} puntos agrupados (clic para acercar)`,
          zIndexOffset: node.urgentCount > 0 ? 500 : node.cautionCount > 0 ? 450 : 250,
        });

        clusterMarker.on('click', () => {
          const map = mapInstanceRef.current;
          if (!map) return;
          const latSpan = Math.abs(node.bounds.maxLat - node.bounds.minLat);
          const lngSpan = Math.abs(node.bounds.maxLng - node.bounds.minLng);
          if (latSpan < 0.0002 && lngSpan < 0.0002) {
            map.flyTo([node.lat, node.lng], Math.max(16, map.getZoom() + 2), {
              duration: 0.4,
            });
          } else {
            map.flyToBounds(
              [
                [node.bounds.minLat, node.bounds.minLng],
                [node.bounds.maxLat, node.bounds.maxLng],
              ],
              { padding: [48, 48], maxZoom: 17, duration: 0.4 }
            );
          }
        });

        clusterMarker.addTo(layer);
        continue;
      }

      const pt = node.point;
      if (pt.kind === 'publication' && pt.publication) {
        const pub = pt.publication;
        const isSelected =
          selectedItem?.kind === 'publication' && selectedItem.data.id === pub.id;
        const marker = L.marker([pt.lat, pt.lng], {
          icon: createPublicationPinIcon(pub.severity, isSelected),
          title: pub.title,
          zIndexOffset: isSelected ? 1000 : severityZOffset[pub.severity],
        });

        marker.on('click', () => {
          setSelectedItem({ kind: 'publication', data: pub });
          mapInstanceRef.current?.panTo([pt.lat, pt.lng], { animate: true });
        });

        marker.addTo(layer);
      } else if (pt.kind === 'place' && pt.place) {
        const place = pt.place;
        const isSelected =
          selectedItem?.kind === 'place' && selectedItem.data.id === place.id;
        const marker = L.marker([pt.lat, pt.lng], {
          icon: createPlacePinIcon(place.category, isSelected),
          title: place.name,
          zIndexOffset: isSelected ? 1000 : 50,
        });

        marker.on('click', () => {
          setSelectedItem({ kind: 'place', data: place });
          mapInstanceRef.current?.panTo([pt.lat, pt.lng], { animate: true });
        });

        marker.addTo(layer);
      }
    }
  }, [clusteredNodes, selectedItem]);

  if (!effectiveLocation) return null;

  const handleSelectBaseMap = (nextId: BaseMapId) => {
    attemptedBaseMapsRef.current.clear();
    setBaseMapNotice(null);
    setBaseMapError(null);
    setActiveBaseMapId(nextId);
    setBaseMapRetryNonce((prev) => prev + 1);
  };

  const handleFlyToCoords = (key: string, lat: number, lng: number, zoom = 15) => {
    setActiveFocusLabel(key);
    mapInstanceRef.current?.flyTo([lat, lng], zoom, { duration: 0.5 });
  };

  const isSelectedFavorite =
    selectedItem?.kind === 'publication'
      ? prefs.favoritePublicationIds.includes(selectedItem.data.id)
      : selectedItem?.kind === 'place'
      ? prefs.favoritePlaceIds.includes(selectedItem.data.id)
      : false;

  const handleToggleSelectedFavorite = () => {
    if (!selectedItem) return;
    if (selectedItem.kind === 'publication') {
      toggleFavoritePublication(selectedItem.data.id);
    } else {
      toggleFavoritePlace(selectedItem.data.id);
    }
  };

  return (
    <div className="space-y-3.5">
      <header className="flex items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>{formatLocationSubtitle(effectiveLocation)}</span>
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Mapa
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isExploringOther && prefs.primaryLocation && (
            <button
              type="button"
              onClick={clearExploredLocation}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              <span>Principal: {prefs.primaryLocation.localidadName}</span>
            </button>
          )}
          {onOpenLocationPicker && (
            <button
              type="button"
              onClick={onOpenLocationPicker}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              <Compass className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span>Cambiar territorio</span>
            </button>
          )}
          <button
            type="button"
            onClick={refreshFeed}
            disabled={isLoading || isRefreshing}
            aria-label="Actualizar mapa"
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

      {errorMessage && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50/70 px-4 py-3 text-xs font-medium text-orange-900">
          No se pudieron actualizar los puntos del mapa: {errorMessage}
        </div>
      )}

      {/* Compact Map Controls Rail: Layers, Category Filter & Territorial Focus */}
      <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] lg:px-3.5">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            <span className="inline-flex items-center gap-1 pr-1 text-xs font-medium text-slate-400 shrink-0">
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">Capas</span>
            </span>
            <button
              type="button"
              onClick={() => setShowPlaces((prev) => !prev)}
              aria-pressed={showPlaces}
              className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                showPlaces
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              Lugares verificados ({geolocatedPlaces.length})
            </button>
            <button
              type="button"
              onClick={() => setShowPublications((prev) => !prev)}
              aria-pressed={showPublications}
              className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                showPublications
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              Avisos geolocalizados ({geolocatedPublications.length})
            </button>
            <span className="hidden text-[11px] text-slate-400 tabular-nums sm:inline pl-1 whitespace-nowrap">
              {mapZoom >= 16
                ? `Zoom ${mapZoom} · Vista calle (sin agrupar)`
                : `Zoom ${mapZoom} · Agrupado automático`}
            </span>
          </div>

          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 pt-2 lg:border-t-0 lg:pt-0">
            <span className="inline-flex items-center gap-1 pr-1 text-xs font-medium text-slate-400 shrink-0">
              <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">Enfocar</span>
            </span>
            <button
              type="button"
              onClick={() =>
                handleFlyToCoords(
                  'center',
                  effectiveLocation.coordinates.lat,
                  effectiveLocation.coordinates.lng,
                  14
                )
              }
              className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeFocusLabel === 'center'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {effectiveLocation.localidadName}
            </button>

            {subZones.map((sz) => (
              <button
                key={sz.id}
                type="button"
                onClick={() =>
                  handleFlyToCoords(`sub-${sz.id}`, sz.center.lat, sz.center.lng, 15)
                }
                className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeFocusLabel === `sub-${sz.id}`
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {sz.shortName}
              </button>
            ))}

            {prefs.savedZones.length > 1 &&
              prefs.savedZones.map((zone) => {
                const isCurrent = isSameLocation(effectiveLocation, zone.location);
                if (isCurrent) return null;
                return (
                  <button
                    key={zone.id}
                    type="button"
                    onClick={() => selectSavedZone(zone.id)}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Ir a {zone.location.localidadName}
                  </button>
                );
              })}
          </div>
        </div>

        {/* Category filter chips */}
        <div
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 pt-2 md:flex-wrap"
          role="group"
          aria-label="Filtrar marcadores por categoría"
        >
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            aria-pressed={categoryFilter === 'all'}
            className={`h-7 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            }`}
          >
            Todas las categorías
          </button>
          {MAP_CATEGORY_FILTERS.filter((c) => prefs.enabledCategories.includes(c)).map(
            (cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                aria-pressed={categoryFilter === cat}
                className={`h-7 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === cat
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            )
          )}
        </div>
        {/* Base map provider selector (Official IGN Argenmap + OpenStreetMap backup) */}
        <div className="flex flex-col gap-2 border-t border-slate-100 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 shrink-0">
            <MapIcon className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>Mapa base:</span>
            <span className="text-[11px] font-normal text-slate-400">
              {MAP_BASE_LAYERS[activeBaseMapId].isOfficial
                ? 'Cartografía oficial IGN'
                : 'Respaldo OpenStreetMap'}
            </span>
          </div>

          <div
            role="group"
            aria-label="Seleccionar proveedor de mapa base"
            className="no-scrollbar flex items-center gap-1.5 overflow-x-auto"
          >
            {MAP_BASE_LAYER_ORDER.map((layer) => {
              const isSelected = activeBaseMapId === layer.id;
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => handleSelectBaseMap(layer.id)}
                  aria-pressed={isSelected}
                  title={layer.description}
                  className={`min-h-[36px] rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-slate-900 ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                  }`}
                >
                  {layer.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Toggleable Official WMS Cartographic Layers (IDEBA, GeoARBA, IGN) */}
      {feed && feed.mapLayers.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs font-semibold text-slate-700 shrink-0">
              Capas oficiales:
            </span>
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto sm:flex-wrap sm:justify-end">
              {feed.mapLayers.map((layer) => {
                const isEnabled =
                  layer.status === 'ok' && activeWmsLayerIds.includes(layer.id);
                const isUnavailable = layer.status === 'unavailable';
                return (
                  <button
                    key={layer.id}
                    type="button"
                    disabled={isUnavailable}
                    aria-pressed={isEnabled}
                    title={layer.description}
                    onClick={() =>
                      setActiveWmsLayerIds((prev) =>
                        prev.includes(layer.id)
                          ? prev.filter((id) => id !== layer.id)
                          : [...prev, layer.id]
                      )
                    }
                    className={`min-h-[36px] rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isUnavailable
                        ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'
                        : isEnabled
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900'
                    }`}
                  >
                    {layer.name}
                    {isUnavailable ? ' (No disponible)' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          {wmsErrorLayerNames.length > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-amber-800">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
              <span>
                No se pudieron dibujar mosaicos WMS para: {wmsErrorLayerNames.join(', ')}. Probá acercando o alejando el mapa.
              </span>
            </p>
          )}
        </div>
      )}

      {/* Prominent Map Stage + Detail Bottom Sheet */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-100 shadow-[0_2px_10px_rgba(15,23,42,0.05)]">
        <div
          ref={mapContainerRef}
          className="h-[62dvh] min-h-[420px] max-h-[660px] w-full"
          aria-label={`Mapa interactivo de ${effectiveLocation.localidadName}, ${effectiveLocation.partidoName}`}
        />

        {baseMapError ? (
          <div
            role="alert"
            className="absolute inset-x-4 top-4 z-[470] mx-auto max-w-md rounded-2xl border border-red-200 bg-white/95 p-4 text-xs text-slate-700 shadow-md backdrop-blur-xs"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <div className="space-y-2.5">
                <p className="font-semibold text-slate-900">{baseMapError}</p>
                <button
                  type="button"
                  onClick={() => handleSelectBaseMap(DEFAULT_BASE_MAP_ID)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reintentar Argenmap IGN</span>
                </button>
              </div>
            </div>
          </div>
        ) : baseMapNotice ? (
          <div
            role="status"
            className="absolute inset-x-4 top-4 z-[460] mx-auto flex max-w-lg flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white/95 px-3.5 py-2.5 text-xs text-slate-700 shadow-sm backdrop-blur-xs"
          >
            <span className="flex items-center gap-2 font-medium text-slate-800">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
              <span>{baseMapNotice}</span>
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleSelectBaseMap(DEFAULT_BASE_MAP_ID)}
                className="min-h-[32px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                Reintentar IGN
              </button>
              <button
                type="button"
                onClick={() => setBaseMapNotice(null)}
                aria-label="Cerrar aviso del mapa"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}

        {!isLoading &&
          !baseMapError &&
          !baseMapNotice &&
          geolocatedPlaces.length === 0 &&
          geolocatedPublications.length === 0 && (
            <div className="pointer-events-none absolute inset-x-4 top-4 z-[450] mx-auto max-w-md rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 text-center text-xs text-slate-700 shadow-sm backdrop-blur-xs">
              Centrado en {effectiveLocation.localidadName}. Todavía no hay puntos geolocalizados activos dentro de las categorías seleccionadas.
            </div>
          )}

        <AnimatePresence>
          {selectedItem && (
            <motion.div
              key={`${selectedItem.kind}-${selectedItem.data.id}`}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              role="dialog"
              aria-label="Detalle del punto seleccionado"
              className="absolute inset-x-0 bottom-0 z-[500] mx-auto max-h-[82%] w-full overflow-y-auto rounded-t-3xl border-t border-slate-200 bg-white p-5 shadow-[0_-10px_32px_rgba(15,23,42,0.14)] md:bottom-4 md:left-4 md:right-auto md:max-w-md md:rounded-2xl md:border"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-200 md:hidden" />

              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                  {selectedItem.kind === 'publication' ? (
                    <>
                      <StatusIndicator severity={selectedItem.data.severity} />
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-medium text-slate-700">
                        {CATEGORY_LABELS[selectedItem.data.category]}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span>
                        {GEOGRAPHIC_SCOPE_LABELS[selectedItem.data.geographicScope]}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-slate-900">
                        {DIRECTORY_CATEGORY_LABELS[selectedItem.data.category]}
                      </span>
                      {selectedItem.data.brand && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-medium text-slate-700">
                            {selectedItem.data.brand}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span>
                        {VERIFICATION_LABELS[selectedItem.data.verificationTier]}
                      </span>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  aria-label="Cerrar panel de detalle"
                  className="-mr-1.5 -mt-1.5 flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-slate-900 shrink-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <h2 className="mt-2 text-base font-bold leading-snug text-slate-900 sm:text-lg text-balance">
                {selectedItem.kind === 'publication'
                  ? selectedItem.data.title
                  : selectedItem.data.name}
              </h2>

              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {selectedItem.data.description}
              </p>

              <div className="mt-3.5 space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-600">
                <p className="flex items-start gap-2 font-medium text-slate-700">
                  <MapPin
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400"
                    aria-hidden="true"
                  />
                  <span>
                    {selectedItem.kind === 'publication'
                      ? selectedItem.data.locationLabel
                      : `${selectedItem.data.addressLabel} · ${selectedItem.data.localidadName}`}
                  </span>
                </p>

                {selectedItem.kind === 'place' && selectedItem.data.hoursLabel && (
                  <p className="flex items-start gap-2 tabular-nums text-slate-600">
                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span>{selectedItem.data.hoursLabel}</span>
                  </p>
                )}

                {selectedItem.kind === 'place' && selectedItem.data.phone && (
                  <p className="flex items-center gap-2 tabular-nums text-slate-600">
                    <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span>{selectedItem.data.phone}</span>
                  </p>
                )}

                {selectedItem.kind === 'publication' ? (
                  <>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar
                          className="h-3.5 w-3.5 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                        <span>Publicado: {selectedItem.data.publishedLabel}</span>
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span>
                        Consultado: {formatCheckedAt(selectedItem.data.lastCheckedAt)}
                      </span>
                    </div>
                    {selectedItem.data.weatherAlert && (
                      <p
                        className={`font-semibold ${
                          WEATHER_LEVEL_VISUALS[selectedItem.data.weatherAlert.warningLevel]
                            .textClass
                        }`}
                      >
                        {
                          WEATHER_LEVEL_VISUALS[selectedItem.data.weatherAlert.warningLevel]
                            .shortLabel
                        }{' '}
                        ·{' '}
                        {formatWeatherValidityWindow(
                          selectedItem.data.weatherAlert.validFrom,
                          selectedItem.data.weatherAlert.validUntil
                        )}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="flex items-center gap-1.5 tabular-nums text-slate-500">
                    <Calendar
                      className="h-3.5 w-3.5 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                    <span>
                      Revisión: {selectedItem.data.verifiedAt} · Consultado:{' '}
                      {formatCheckedAt(selectedItem.data.lastCheckedAt)}
                    </span>
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-500">
                  <span>Fuente: {selectedItem.data.sourceName}</span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <a
                    href={selectedItem.data.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-slate-800 underline underline-offset-4 hover:text-slate-950"
                  >
                    <span>Enlace original</span>
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </a>
                </div>

                {selectedItem.data.coordinates && (
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    Coordenadas verificadas ·{' '}
                    {selectedItem.data.coordinates.lat.toFixed(4)},{' '}
                    {selectedItem.data.coordinates.lng.toFixed(4)}
                  </p>
                )}
              </div>

              <div className="mt-4">
                <button
                  type="button"
                  onClick={handleToggleSelectedFavorite}
                  aria-pressed={isSelectedFavorite}
                  className={`inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-slate-900 ${
                    isSelectedFavorite
                      ? 'bg-slate-900 text-white hover:bg-slate-800'
                      : 'border border-slate-200 bg-white text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <Bookmark
                    className={`h-4 w-4 shrink-0 ${
                      isSelectedFavorite ? 'fill-current' : ''
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {isSelectedFavorite
                      ? 'Guardado en Tu Barrio'
                      : 'Guardar favorito'}
                  </span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Reference Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-xs text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <span className="font-semibold text-slate-900">Referencias:</span>
        <span className="inline-flex items-center gap-1.5 font-medium text-teal-700">
          <span className="h-2.5 w-2.5 rounded-[3px] bg-teal-700" aria-hidden="true" />
          <span>Salud y farmacias</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-blue-700">
          <span className="h-2.5 w-2.5 rounded-[3px] bg-blue-700" aria-hidden="true" />
          <span>Comisarías</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
          <span className="h-2.5 w-2.5 rounded-[3px] bg-slate-700" aria-hidden="true" />
          <span>Transporte</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-amber-900">
          <span className="h-2.5 w-2.5 rounded-[3px] bg-amber-900" aria-hidden="true" />
          <span>Cultura</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-red-600">
          <span className="h-2.5 w-2.5 rounded-full bg-red-600" aria-hidden="true" />
          <span>Urgente (corte o alerta)</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-orange-600">
          <span className="h-2.5 w-2.5 rounded-full bg-orange-600" aria-hidden="true" />
          <span>Precaución</span>
        </span>
      </div>

      {/* Synchronized Map Lists (strict priority order for alerts, distance for places) */}
      <section
        aria-label="Listas del mapa"
        className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
      >
        <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 sm:text-base">
              Listado en el mapa
            </h2>
            <p className="text-xs text-slate-500">
              {activeListTab === 'alerts'
                ? 'Alertas activas priorizadas: Urgente (corte total o alerta crítica) y Precaución (afectación parcial).'
                : 'Lugares públicos de salud, farmacias, comisarías, transporte y cultura por cercanía.'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Tipo de lista en el mapa"
            className="inline-flex rounded-xl bg-slate-100 p-1 self-start sm:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeListTab === 'alerts'}
              onClick={() => setActiveListTab('alerts')}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                activeListTab === 'alerts'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Avisos ({geolocatedPublications.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeListTab === 'places'}
              onClick={() => setActiveListTab('places')}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                activeListTab === 'places'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Lugares ({geolocatedPlaces.length})
            </button>
          </div>
        </div>

        {activeListTab === 'alerts' ? (
          geolocatedPublications.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {geolocatedPublications.map((pub) => {
                const isSelected =
                  selectedItem?.kind === 'publication' &&
                  selectedItem.data.id === pub.id;
                return (
                  <li key={pub.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPublications(true);
                        setSelectedItem({ kind: 'publication', data: pub });
                        if (pub.coordinates) {
                          mapInstanceRef.current?.flyTo(
                            [pub.coordinates.lat, pub.coordinates.lng],
                            16,
                            { duration: 0.4 }
                          );
                        }
                        mapContainerRef.current?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'nearest',
                        });
                      }}
                      className={`flex min-h-[56px] w-full flex-col gap-1 px-4 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-slate-900 ${
                        isSelected
                          ? 'bg-slate-50 ring-1 ring-inset ring-slate-300'
                          : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-slate-500">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <StatusIndicator severity={pub.severity} />
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="font-medium text-slate-700">
                            {CATEGORY_LABELS[pub.category]}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span>{GEOGRAPHIC_SCOPE_LABELS[pub.geographicScope]}</span>
                        </div>
                        <span className="tabular-nums text-[11px] text-slate-400">
                          {pub.publishedLabel}
                        </span>
                      </div>

                      <p className="text-sm font-semibold leading-snug text-slate-900">
                        {pub.title}
                      </p>

                      <p className="flex items-center gap-1.5 text-xs text-slate-500">
                        <MapPin
                          className="h-3.5 w-3.5 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                        <span className="truncate">{pub.locationLabel}</span>
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="px-4 py-8 text-center text-sm text-slate-500">
              No hay avisos geolocalizados activos para las categorías visibles en{' '}
              {effectiveLocation.localidadName}.
            </div>
          )
        ) : geolocatedPlaces.length > 0 ? (
          <ul className="divide-y divide-slate-100">
            {geolocatedPlaces.map((place) => {
              const isSelected =
                selectedItem?.kind === 'place' && selectedItem.data.id === place.id;
              const distKm = place.coordinates
                ? haversineKm(effectiveLocation.coordinates, place.coordinates)
                : null;
              return (
                <li key={place.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPlaces(true);
                      setSelectedItem({ kind: 'place', data: place });
                      if (place.coordinates) {
                        mapInstanceRef.current?.flyTo(
                          [place.coordinates.lat, place.coordinates.lng],
                          16,
                          { duration: 0.4 }
                        );
                      }
                      mapContainerRef.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'nearest',
                      });
                    }}
                    className={`flex min-h-[56px] w-full flex-col gap-1 px-4 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-slate-900 ${
                      isSelected
                        ? 'bg-slate-50 ring-1 ring-inset ring-slate-300'
                        : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-800 truncate">
                        {DIRECTORY_CATEGORY_LABELS[place.category]}
                        {place.brand ? ` · ${place.brand}` : ''}
                      </span>
                      {distKm !== null && (
                        <span className="tabular-nums text-slate-500 shrink-0">
                          {formatDistanceLabel(distKm)}
                        </span>
                      )}
                    </div>

                    <p className="text-sm font-semibold leading-snug text-slate-900">
                      {place.name}
                    </p>

                    <p className="flex items-center gap-1.5 text-xs text-slate-500">
                      <MapPin
                        className="h-3.5 w-3.5 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {place.addressLabel} · {place.localidadName}
                      </span>
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="px-4 py-8 text-center text-sm text-slate-500">
            No hay lugares geolocalizados visibles para {effectiveLocation.localidadName}.
          </div>
        )}
      </section>
    </div>
  );
}
