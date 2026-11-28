import {
  Bell,
  Compass,
  Home,
  Map as MapIcon,
  Newspaper,
  Store,
} from 'lucide-react';
import { useCallback, useState } from 'react';
import { AlertasView } from './components/AlertasView';
import { ComerciosView } from './components/ComerciosView';
import { InicioView } from './components/InicioView';
import { LocationSelector } from './components/LocationSelector';
import { MapaView } from './components/MapaView';
import { NoticiasView } from './components/NoticiasView';
import { TuBarrioView } from './components/TuBarrioView';
import { AppLocationProvider, useAppLocation } from './context/AppLocationContext';
import {
  AgentNavigationAction,
  AlertSeverity,
  MapFocusTarget,
  NavSection,
  ResolvedLocation,
} from './types';

interface NavItem {
  id: NavSection;
  label: string;
  Icon: typeof Home;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'inicio', label: 'Inicio', Icon: Home },
  { id: 'alertas', label: 'Alertas', Icon: Bell },
  { id: 'mapa', label: 'Mapa', Icon: MapIcon },
  { id: 'comercios', label: 'Lugares', Icon: Store },
  { id: 'noticias', label: 'Noticias', Icon: Newspaper },
  { id: 'tu-barrio', label: 'Tu Barrio', Icon: Compass },
];

type LocationModalMode = 'primary' | 'explore' | 'add-zone' | null;

function AppShell() {
  const [activeSection, setActiveSection] = useState<NavSection>('inicio');
  const [initialAlertSeverity, setInitialAlertSeverity] = useState<
    AlertSeverity | 'all'
  >('all');
  const [mapFocusTarget, setMapFocusTarget] = useState<MapFocusTarget | null>(
    null
  );
  const [locationModalMode, setLocationModalMode] =
    useState<LocationModalMode>(null);

  const {
    prefs,
    effectiveLocation,
    setPrimaryLocation,
    addSavedZone,
    exploreLocation,
    restorePreviousLocation,
  } = useAppLocation();

  const handleNavigate = useCallback((section: NavSection) => {
    setInitialAlertSeverity('all');
    setActiveSection(section);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOpenAlertsWithSeverity = useCallback((severity: AlertSeverity) => {
    setInitialAlertSeverity(severity);
    setActiveSection('alertas');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleShowPublicationOnMap = useCallback((id: string) => {
    setMapFocusTarget({ kind: 'publication', id });
    setActiveSection('mapa');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleShowPlaceOnMap = useCallback((id: string) => {
    setMapFocusTarget({ kind: 'place', id });
    setActiveSection('mapa');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleAgentNavigate = useCallback((action: AgentNavigationAction) => {
  if (action.focusTarget) {
    setMapFocusTarget(action.focusTarget);
    setActiveSection('mapa');
  } else if (action.targetSection === 'alertas' && action.severityFilter) {
    setInitialAlertSeverity(action.severityFilter);
    setActiveSection('alertas');
  } else {
    setInitialAlertSeverity('all');
    setActiveSection(action.targetSection);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}, []);

  const handleClearFocusTarget = useCallback(() => {
    setMapFocusTarget(null);
  }, []);

  const handleClearInitialSeverity = useCallback(() => {
    setInitialAlertSeverity('all');
  }, []);

  const handleLocationModalConfirm = (loc: ResolvedLocation) => {
    if (locationModalMode === 'primary') {
      setPrimaryLocation(loc);
    } else if (locationModalMode === 'explore') {
      exploreLocation(loc);
    } else if (locationModalMode === 'add-zone') {
      const label = loc.barrioLabel
        ? `${loc.barrioLabel}, ${loc.localidadName}`
        : `${loc.localidadName} · ${loc.partidoName}`;
      addSavedZone(label, loc, { activate: true });
    }
    setLocationModalMode(null);
  };

  // Guided initial location selection when no location is saved in localStorage
  if (!effectiveLocation) {
    return (
      <LocationSelector
        mode="onboarding"
        title="Elegí tu provincia, ciudad y barrio"
        subtitle="Información real y verificada según la localidad que elijas en Argentina. Podés cambiar de ciudad o guardar varias zonas en cualquier momento."
        confirmLabel="Ver información de esta ubicación"
        onSelectLocation={(loc) => {
          setPrimaryLocation(loc);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900">
      {/* Desktop Top Navigation */}
      <header className="hidden border-b border-slate-200/80 bg-white/95 backdrop-blur-md md:sticky md:top-0 md:z-30 md:block">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-6 px-6">
          <button
            type="button"
            onClick={() => handleNavigate('inicio')}
            className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-slate-900"
          >
            Alerta en tu Barrio
          </button>

          <nav aria-label="Navegación principal" className="flex items-center gap-6">
            {NAV_ITEMS.map(({ id, label }) => {
              const isActive = activeSection === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNavigate(id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-slate-900 ${
                    isActive
                      ? 'text-slate-900 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:rounded-full after:bg-slate-900'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() =>
                handleNavigate(activeSection === 'mapa' ? 'alertas' : 'mapa')
              }
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-slate-900 whitespace-nowrap shrink-0"
            >
              {activeSection === 'mapa' ? 'Ver Alertas' : 'Abrir Mapa'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-4 pt-5 pb-28 sm:px-6 md:py-8 md:pb-14">
        {activeSection === 'inicio' && (
          <InicioView
            onNavigate={handleNavigate}
            onOpenLocationPicker={() => setLocationModalMode('explore')}
            onOpenAlertsWithSeverity={handleOpenAlertsWithSeverity}
            onShowPublicationOnMap={handleShowPublicationOnMap}
            onShowPlaceOnMap={handleShowPlaceOnMap}
            onAgentNavigate={handleAgentNavigate}
          />
        )}

        {activeSection === 'alertas' && (
          <AlertasView
            initialSeverityFilter={initialAlertSeverity}
            onClearInitialSeverity={handleClearInitialSeverity}
            onShowOnMap={handleShowPublicationOnMap}
            onNavigate={handleNavigate}
          />
        )}

        {activeSection === 'mapa' && (
          <MapaView
            focusTarget={mapFocusTarget}
            onClearFocusTarget={handleClearFocusTarget}
            onOpenLocationPicker={() => setLocationModalMode('explore')}
          />
        )}

        {activeSection === 'comercios' && (
          <ComerciosView
            onShowPlaceOnMap={handleShowPlaceOnMap}
            onNavigate={handleNavigate}
            onOpenLocationPicker={() => setLocationModalMode('explore')}
          />
        )}

        {activeSection === 'noticias' && (
          <NoticiasView
            onShowOnMap={handleShowPublicationOnMap}
            onNavigate={handleNavigate}
          />
        )}

        {activeSection === 'tu-barrio' && (
          <TuBarrioView
            onShowPublicationOnMap={handleShowPublicationOnMap}
            onShowPlaceOnMap={handleShowPlaceOnMap}
          />
        )}
      </main>

      {/* Desktop Quiet Footer */}
      <footer className="hidden border-t border-slate-200/80 bg-white md:block">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4 text-xs text-slate-500">
          <span>
            Alerta en tu Barrio · {effectiveLocation.localidadName},{' '}
            {effectiveLocation.partidoName}
          </span>
          <span>Preferencias guardadas localmente en este dispositivo</span>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label="Menú inferior de secciones"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200/80 bg-white/95 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] backdrop-blur-md pb-safe md:hidden"
      >
        <div className="grid h-16 grid-cols-6 items-center">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const isActive = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleNavigate(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 px-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-slate-900 ${
                  isActive
                    ? 'font-semibold text-slate-900'
                    : 'font-medium text-slate-500 hover:text-slate-800'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 h-0.5 w-6 rounded-full bg-slate-900"
                  />
                )}
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 transition-transform ${
                    isActive ? 'stroke-[2.2]' : 'stroke-[1.75]'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-[10px] leading-none tracking-tight whitespace-nowrap">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Reusable Location Picker Modal */}
      {locationModalMode && (
        <LocationSelector
          mode="modal"
          title={
            locationModalMode === 'primary'
              ? 'Cambiar ubicación principal'
              : locationModalMode === 'add-zone'
              ? 'Agregar zona de interés'
              : 'Consultar otra localidad'
          }
          subtitle={
            locationModalMode === 'primary'
              ? 'Actualizá la localidad que se abrirá por defecto en este dispositivo.'
              : locationModalMode === 'add-zone'
              ? 'Guardá un nuevo barrio o localidad frecuente en Tu Barrio.'
              : 'Mirá avisos, red eléctrica y lugares verificados de otra ciudad.'
          }
          confirmLabel={
            locationModalMode === 'primary'
              ? 'Guardar como principal'
              : locationModalMode === 'add-zone'
              ? 'Agregar a mis zonas'
              : 'Consultar esta localidad'
          }
          initialLocation={
            locationModalMode === 'primary' ? prefs.primaryLocation : null
          }
          previousLocation={prefs.previousLocation}
          onSelectLocation={handleLocationModalConfirm}
          onRestorePrevious={
            prefs.previousLocation
              ? () => {
                  restorePreviousLocation();
                  setLocationModalMode(null);
                }
              : undefined
          }
          onCancel={() => setLocationModalMode(null)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppLocationProvider>
      <AppShell />
    </AppLocationProvider>
  );
}
