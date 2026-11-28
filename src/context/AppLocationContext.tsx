import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { isSameLocation } from '../data/locationCatalog';
import { useNeighborhoodPrefs } from '../hooks/useNeighborhoodPrefs';
import { fetchCivicFeed } from '../services/civicFeedService';
import {
  CivicFeedResponse,
  PublicationCategory,
  ResolvedLocation,
  UserPreferences,
} from '../types';

interface AppLocationContextValue {
  prefs: UserPreferences;
  effectiveLocation: ResolvedLocation | null;
  isExploringOther: boolean;
  feed: CivicFeedResponse | null;
  isLoading: boolean;
  isRefreshing: boolean;
  errorMessage: string | null;
  setPrimaryLocation: (loc: ResolvedLocation) => void;
  addSavedZone: (
    label: string,
    loc: ResolvedLocation,
    options?: { activate?: boolean }
  ) => void;
  removeSavedZone: (zoneId: string) => void;
  selectSavedZone: (zoneId: string | null) => void;
  promoteZoneToPrimary: (zoneId: string) => void;
  exploreLocation: (loc: ResolvedLocation) => void;
  clearExploredLocation: () => void;
  restorePreviousLocation: () => void;
  resetLocation: () => void;
  toggleCategory: (cat: PublicationCategory) => void;
  restoreCategories: () => void;
  toggleIncludeGeneralJurisdictionNews: () => void;
  toggleFavoritePublication: (id: string) => void;
  toggleFavoritePlace: (id: string) => void;
  refreshFeed: () => void;
}

export const AppLocationContext = createContext<AppLocationContextValue | null>(null);

export function AppLocationProvider({ children }: { children: ReactNode }) {
  const {
    prefs,
    setPrimaryLocation: setPrimaryPref,
    addSavedZone,
    removeSavedZone,
    setActiveZoneId,
    promoteZoneToPrimary: promoteZonePref,
    restorePreviousLocation: restorePreviousPref,
    resetLocation: resetLocationPref,
    toggleCategory,
    restoreCategories,
    toggleIncludeGeneralJurisdictionNews,
    toggleFavoritePublication,
    toggleFavoritePlace,
  } = useNeighborhoodPrefs();

  const [exploredLocation, setExploredLocation] =
    useState<ResolvedLocation | null>(null);
  const [rawFeed, setRawFeed] = useState<CivicFeedResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const activeSavedZone = useMemo(() => {
    if (!prefs.activeZoneId) return null;
    return prefs.savedZones.find((z) => z.id === prefs.activeZoneId) ?? null;
  }, [prefs.activeZoneId, prefs.savedZones]);

  const effectiveLocation: ResolvedLocation | null =
    exploredLocation ?? activeSavedZone?.location ?? prefs.primaryLocation;

  const isExploringOther = Boolean(exploredLocation);

  // Never expose stale feed data belonging to a previously selected location
  const feed = useMemo(() => {
    if (!rawFeed || !effectiveLocation) return null;
    return isSameLocation(rawFeed.location, effectiveLocation) ? rawFeed : null;
  }, [rawFeed, effectiveLocation]);

  const loadFeedForLocation = useCallback(
    async (loc: ResolvedLocation, forceRefresh = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      if (forceRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const data = await fetchCivicFeed(loc, forceRefresh, controller.signal);
        if (seq !== requestSeqRef.current) return;
        setRawFeed(data);
      } catch (err) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Error inesperado al consultar las fuentes oficiales.';
        setErrorMessage(msg);
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!effectiveLocation) {
      abortRef.current?.abort();
      setRawFeed(null);
      setIsLoading(false);
      setIsRefreshing(false);
      setErrorMessage(null);
      return;
    }
    void loadFeedForLocation(effectiveLocation, false);

    return () => {
      abortRef.current?.abort();
    };
  }, [effectiveLocation, loadFeedForLocation]);

  const setPrimaryLocation = useCallback(
    (loc: ResolvedLocation) => {
      setExploredLocation(null);
      setPrimaryPref(loc);
    },
    [setPrimaryPref]
  );

  const selectSavedZone = useCallback(
    (zoneId: string | null) => {
      setExploredLocation(null);
      setActiveZoneId(zoneId);
    },
    [setActiveZoneId]
  );

  const promoteZoneToPrimary = useCallback(
    (zoneId: string) => {
      setExploredLocation(null);
      promoteZonePref(zoneId);
    },
    [promoteZonePref]
  );

  const exploreLocation = useCallback((loc: ResolvedLocation) => {
    setExploredLocation(loc);
  }, []);

  const clearExploredLocation = useCallback(() => {
    setExploredLocation(null);
  }, []);

  const restorePreviousLocation = useCallback(() => {
    setExploredLocation(null);
    restorePreviousPref();
  }, [restorePreviousPref]);

  const resetLocation = useCallback(() => {
    setExploredLocation(null);
    setRawFeed(null);
    resetLocationPref();
  }, [resetLocationPref]);

  const refreshFeed = useCallback(() => {
    if (!effectiveLocation) return;
    void loadFeedForLocation(effectiveLocation, true);
  }, [effectiveLocation, loadFeedForLocation]);

  const value: AppLocationContextValue = {
    prefs,
    effectiveLocation,
    isExploringOther,
    feed,
    isLoading,
    isRefreshing,
    errorMessage,
    setPrimaryLocation,
    addSavedZone,
    removeSavedZone,
    selectSavedZone,
    promoteZoneToPrimary,
    exploreLocation,
    clearExploredLocation,
    restorePreviousLocation,
    resetLocation,
    toggleCategory,
    restoreCategories,
    toggleIncludeGeneralJurisdictionNews,
    toggleFavoritePublication,
    toggleFavoritePlace,
    refreshFeed,
  };

  return (
    <AppLocationContext.Provider value={value}>
      {children}
    </AppLocationContext.Provider>
  );
}

export function useAppLocation(): AppLocationContextValue {
  const ctx = useContext(AppLocationContext);
  if (!ctx) {
    throw new Error('useAppLocation debe usarse dentro de AppLocationProvider');
  }
  return ctx;
}
