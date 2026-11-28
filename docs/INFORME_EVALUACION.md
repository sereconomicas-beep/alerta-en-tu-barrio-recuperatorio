# Auditoría integral de Alerta en tu Barrio

**Fecha de revisión y actualización:** 27/11/2026  
**Equipo:** 2 integrantes  
**Harness de desarrollo:** `AGENTS.md` (roles secuenciales `@auditor`, `@implementador` y `@verificador`)  
**Objetivo:** auditar la aplicación, priorizar problemas con evidencia verificable, corregir problemas técnicos y de producto, reforzar la capa de IA agéntica y el valor diferencial, y alinear toda la documentación con el código real.

> **Regla de honestidad (Cero Humo):** este documento distingue estrictamente entre implementación verificada en código, pruebas automatizadas efectivamente ejecutadas en este entorno y pruebas manuales de navegador/despliegue aún pendientes. No se documentan rutas ni funciones inexistentes.

## 1. Alcance y método de auditoría

Se aplicó un flujo auditado bajo las reglas de `AGENTS.md`:

1. **Inspección estática y coherencia documental (`@auditor`):** contraste de informes y parches previos contra los archivos vivos de `server/`, `src/`, `tests/`, `metadata.json` y `.env.example`.
2. **Revisión de seguridad y resiliencia:** verificación de `trust proxy`, validaciones de `/api/locations/reverse`, separación de errores `400`/`502`, políticas Helmet/CSP y fallbacks en adaptadores y agente.
3. **Evaluación de IA y valor diferencial:** auditoría de `server/agent/civicAgent.ts`, `server/agent/tools.ts`, `src/components/NeighborhoodAssistant.tsx` y `server/adapters/emova.ts`.
4. **Implementación y verificación automatizada (`@implementador` + `@verificador`):** ejecución real de `npx tsc --noEmit` y `npx vitest run` sobre la suite completa, con registro en `docs/evidence/verification-status.txt` y extractos actualizados en `docs/evidence/after/`.

### Alcance documental

La consigna original completa del TP no está incluida como archivo dentro del repositorio. La matriz de alcance utiliza los requisitos del TP compartidos por el equipo: foco inicial en Virreyes/San Fernando; secciones Inicio, Alertas, Mapa, Comercios y Tu Barrio; búsquedas y filtros; mapa con marcadores y atribución OpenStreetMap; preferencias en `localStorage`; datos demo identificados; stack Vite/React/TypeScript/Leaflet/OSM/Vitest/Git; y exclusiones iniciales de cuentas, backend, publicaciones, reseñas, push, GPS y tráfico. **Antes de entregar, anexar la consigna original exacta** para cerrar la trazabilidad documental.

### Evidencia disponible en el repositorio

- `AGENTS.md`: harness obligatorio de ingeniería y flujo de roles `@auditor`, `@implementador` y `@verificador`.
- `docs/evidence/before/`: copias previas de `server__app.ts`, `server.ts`, `metadata.json`, `src__components__InicioView.tsx`, `server__locations.ts` y `tests__expressSecurity.test.ts`.
- `docs/evidence/cambios.patch`: diff real entre los snapshots `before/` y los archivos vivos actuales.
- `docs/evidence/after/`: extractos actualizados de código y salidas reales de verificación (`metadata-and-differential.txt`, `server-start-proxy-config.txt`, `server-app-reverse-geocode.txt`, `express-security-tests.txt`).
- `docs/evidence/verification-status.txt`: salida y estado verificable de `npx tsc --noEmit` y `npx vitest run`.
- `tests/`: 9 archivos de pruebas automatizadas Vitest (incluyendo `tests/expressSecurity.test.ts` y `tests/civicAgent.test.ts`).
- **Pendiente de producción humana:** capturas de navegador, video de recorrido (`09-video-recorrido.mp4`) o URL pública desplegada.

## 2. Matriz de requisitos del TP original

| Requisito compartido | Evidencia en el código actual | Estado / observación |
|---|---|---|
| Producto centrado inicialmente en Virreyes/San Fernando | `src/data/locationCatalog.ts`, `src/components/LocationSelector.tsx`, `server/locations.ts` | **Ampliado.** Permite selección multi-jurisdicción en Argentina. Ampliación voluntaria que debe defenderse en la entrega. |
| Secciones Inicio, Alertas, Mapa, Comercios y Tu Barrio | `src/App.tsx`, `src/components/` | **Presente y ampliado.** El menú tiene seis secciones (incluye Noticias) y en Inicio convive el aviso de alcance con el Asistente Cívico (`NeighborhoodAssistant.tsx`). |
| Búsquedas y filtros | `src/components/AlertasView.tsx`, `ComerciosView.tsx`, `NoticiasView.tsx`, `LocationSelector.tsx` | **Implementado en código.** Requiere prueba manual visual en navegador. |
| Mapa con marcadores reales | `src/components/MapaView.tsx`, `server/adapters/`, `src/utils/mapClustering.ts` | **Implementado y testeado en lógica de clustering/simbología.** Falta captura real en navegador. |
| Atribución OpenStreetMap | `src/components/MapaView.tsx`, `src/utils/mapBaseLayers.ts` | **Verificado en tests de capas base (`tests/mapBaseLayers.test.ts`).** Confirmar visualmente en la interfaz publicada. |
| Preferencias guardadas en `localStorage` | `src/hooks/useNeighborhoodPrefs.ts` | **Presente en código.** Falta captura de persistencia tras recarga en navegador. |
| Datos demo claramente identificados | `src/dev/demoFixtures.ts` | **Aislado.** No se importa en producción; los datos reales provienen de `/api/feed`. |
| Stack Vite, React, TypeScript, Leaflet, OSM, Vitest y Git | `package.json`, `vite.config.ts`, `src/`, `tests/` | **Presente.** Se debe adjuntar el enlace al repositorio remoto GitHub en la entrega. |
| Sin backend | `server.ts`, `server/app.ts`, `server/sources.ts`, `server/agent/` | **Desviación de alcance justificada.** Express centraliza adaptadores, caché, validaciones de seguridad, proxy de Georef y el Agente Cívico (`POST /api/agent/ask`) con `@google/genai` en servidor sin exponer claves API al navegador. |
| Sin GPS | `src/components/LocationSelector.tsx:333`, `src/components/ComerciosView.tsx:235` | **Desviación de alcance opcional.** La geolocalización del navegador es opcional frente a la selección manual y pasa por validación geográfica en `/api/locations/reverse`. |
| Sin cuentas, publicaciones vecinales ni reseñas | `src/`, `server/` | **Confirmado ausente.** No existen flujos de login, cuentas, reportes ciudadanos ni reseñas. |
| Sin notificaciones push | `src/`, `server/`, `package.json` | **Confirmado ausente.** No se prometen notificaciones push. |
| Sin tráfico en tiempo real | `server/adapters/`, vistas | **Confirmado ausente.** Transporte cubre alertas ferroviarias/Subte y puntos SUBE, no tráfico vehicular. |

## 3. Lista de problemas priorizados y evidencias

Prioridad: **P1 = bloquea o amenaza la aprobación/uso confiable; P2 = impacto importante; P3 = mejora o riesgo menor.**

| ID | Prioridad | Tipo | Problema detectado | Evidencia concreta | Consecuencia | Estado |
|---|---|---|---|---|---|---|
| A-01 | P1 | Técnico / seguridad | Express confiaba en 1 salto de proxy fijo (`app.set('trust proxy', 1)`), sin configuración explícita por entorno. | Antes: `docs/evidence/before/server__app.ts` y `before/server.ts`. Después: `server/app.ts`, `server.ts`, `.env.example`, `tests/expressSecurity.test.ts`. | Interpretación incorrecta de IP cliente y rate-limiting si la topología de despliegue difiere. | **Corregido y verificado en Vitest; falta validar topología en hosting real.** |
| A-02 | P1 | Técnico / validación | `/api/locations/reverse` aceptaba coordenadas numéricas fuera de Argentina sin filtro previo a Georef, y su mensaje mencionaba validación territorial exacta. | Antes: `docs/evidence/before/server__app.ts`. Después: `server/app.ts`, `tests/expressSecurity.test.ts`. | Consultas externas innecesarias y descripción imprecisa de una caja envolvente rectangular. | **Corregido con rango geográfico básico (`400`) y mensaje preciso; verificado en Vitest.** |
| A-03 | P1 | Entrega / demostrabilidad | El paquete no incluye capturas de navegador, video de recorrido ni URL de producción comprobada. | `docs/EVIDENCIA_INDEX.md` y `docs/PRUEBAS_MANUALES.md`. | Sin prueba visual o URL activa no se acredita el funcionamiento de extremo a extremo. | **Pendiente obligatorio del equipo.** |
| A-04 | P1 | Alcance / funcional | La app amplía el alcance original con backend Express, GPS opcional, multi-jurisdicción, Noticias y Asistente Cívico. | `server.ts`, `server/app.ts`, `server/agent/civicAgent.ts`, `src/App.tsx`. | Puede observarse desvío de alcance si no se adjunta la consigna original y su defensa técnica. | **Justificado en informe; falta anexar consigna original.** |
| A-05 | P1 | Calidad / pruebas | No hay pruebas E2E de navegador automatizadas sobre la UI completa. | `tests/*.test.ts` (cubren seguridad Express, agente, adaptadores, clustering, simbología y capas). | Las pruebas unitarias/API pasan, pero la interacción real en navegador requiere recorrido manual. | **Pendiente prueba manual (`docs/PRUEBAS_MANUALES.md`).** |
| A-06 | P1 | IA / proceso | Faltaba trazabilidad formal de agentes y el Agente Cívico (`civicAgent.ts`) solo ejecutaba reglas regex sin conectar el modo `gemini_grounded`. | Antes: `server/agent/civicAgent.ts` (`deterministic_rules` único) y `docs/REGISTRO_IA_Y_AGENTES.md` vacío. Después: `AGENTS.md`, `server/agent/civicAgent.ts`, `tests/civicAgent.test.ts`. | Riesgo de cuestionamiento sobre uso real de IA en proceso y producto. | **Corregido en código, tests y bitácora; faltan capturas de ejecución en UI.** |
| A-07 | P2 | Producto / documentación | `metadata.json` tenía el nombre `"Remix Remix Remix Remix Alerta en tu Barrio"` y descripción limitada a Virreyes/San Fernando. | Antes: `docs/evidence/before/metadata.json`. Después: `metadata.json`, `src/components/InicioView.tsx`. | Incoherencia entre ficha del producto, propuesta multi-jurisdicción y pantalla de Inicio. | **Corregido en código; captura visual pendiente.** |
| A-08 | P2 | Navegación / funcional | La navegación entre secciones usa estado React (`activeSection`) sin rutas URL independientes. | `src/App.tsx` (`activeSection`, `setActiveSection`). | No permite deep-linking por URL ni historial atrás/adelante por sección. | **Pendiente confirmar si la consigna exigía URLs propias.** |
| A-09 | P2 | Seguridad / configuración | La política CSP incluye `unsafe-inline`, `unsafe-eval`, `frameAncestors: ['*']` y desactiva `x-frame-options`. | `server/app.ts`, `tests/expressSecurity.test.ts`. | Menor defensa frente a XSS/framing si se despliega fuera de entornos embebidos. | **Documentado como decisión de compatibilidad; revisar en hosting final.** |
| A-10 | P2 | Privacidad / UX | Se solicita GPS opcional y se persisten preferencias en `localStorage`, sin aviso dedicado de privacidad/retención. | `LocationSelector.tsx`, `ComerciosView.tsx`, `useNeighborhoodPrefs.ts`, pie en `src/App.tsx`. | El pie indica almacenamiento local, pero conviene explicitar qué dato se consulta al usar GPS. | **Pendiente mejora/aclaración en defensa UX.** |
| A-11 | P2 | Operación / confiabilidad | Dependencia de APIs/portales externos (ENRE, SMN, Trenes, EMOVA, Georef, OpenStreetMap). | `server/sources.ts`, `server/adapters/*`, `tests/officialAdaptersResilience.test.ts`. | Posibles respuestas degradadas o no disponibles ante caídas externas. | **Mitigado con caché, timeouts, estados de salud y fallbacks verificados en tests.** |
| A-12 | P3 | Reproducibilidad | Coexisten `package-lock.json` y `bun.lock`, mientras `README.md` instruye usar `npm ci`. | Raíz del proyecto y `README.md`. | Posible duda sobre gestor de paquetes; se estandariza uso de `npm`. | **Aclarado en documentación.** |

## 4. Correcciones implementadas y verificadas

### C-01 — Configuración explícita de proxies confiables (técnico)
- **Qué se corrigió:** `CreateServerAppOptions` acepta `trustProxyHops?: number | false` con valor seguro por defecto `false` en [server/app.ts](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/server/app.ts); [server.ts](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/server.ts) lee `process.env.TRUST_PROXY_HOPS` (`0` por defecto en desarrollo, `1` en producción); [.env.example](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/.env.example) documenta `TRUST_PROXY_HOPS=0`.
- **Verificación:** test `"does not trust forwarded client IP headers unless proxy hops are configured"` en [tests/expressSecurity.test.ts](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/tests/expressSecurity.test.ts) aprobado. Pendiente validar el valor real en producción.

### C-02 — Rango geográfico admitido para geocodificación inversa (técnico)
- **Qué se corrigió:** `/api/locations/reverse` en [server/app.ts](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/server/app.ts) valida valores numéricos finitos y aplica un filtro envolvente (`lat` entre `-56` y `-21`, `lng` entre `-74` y `-53`) antes de consultar Georef, respondiendo HTTP `400` con `"Coordenadas fuera del rango geográfico admitido por la aplicación."`. Además, `SEC-02` garantiza errores `400` controlados y `502` sin filtrar detalles internos.
- **Limitación reconocida:** el filtro es una caja rectangular aproximada, no un polígono oficial del límite argentino.
- **Verificación:** tests en [tests/expressSecurity.test.ts](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/tests/expressSecurity.test.ts) aprobados (`lat=abc` -> 400, `lat=40.7&lng=-74` -> 400, fallo upstream -> 502 sin fugas).

### C-03 — Coherencia de identidad y propuesta de valor visible (producto)
- **Qué se corrigió:** se normalizó [metadata.json](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/metadata.json) (`"Alerta en tu Barrio"`, descripción multi-jurisdicción y `majorCapabilities` reales) y se incorporó en [InicioView.tsx](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/src/components/InicioView.tsx) el bloque `<aside aria-label="Qué ofrece Alerta en tu Barrio">` declarando que la app reúne información oficial con procedencia y fecha de consulta, sin recibir denuncias ni gestionar reclamos, conviviendo con `<NeighborhoodAssistant />`.
- **Verificación:** compilación TypeScript sin errores (`tsc --noEmit`). Captura visual en navegador pendiente.

### C-04 — Capa de IA Agéntica con `@google/genai` y fallback determinista (técnico / IA)
- **Qué se implementó:**
  1. En [server/agent/civicAgent.ts](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/server/agent/civicAgent.ts), el modo `'gemini_grounded'` utiliza `@google/genai` con *function calling* (`FunctionDeclaration[]`) sobre las 4 herramientas de [server/agent/tools.ts](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/server/agent/tools.ts) (`audit_source_coverage`, `query_operational_alerts`, `search_nearby_places`, `query_local_news`) cuando `GEMINI_API_KEY` está configurada, validando las secciones y focos de mapa devueltos contra el feed real.
  2. Se mantiene `executionMode: 'deterministic_rules'` como fallback automático e inmediato si falta la API key, si la clave es el placeholder de `.env.example`, si hay timeout (`8000 ms`) o si falla la red/SDK (Regla 4 de `AGENTS.md`).
  3. En [server/adapters/emova.ts](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/server/adapters/emova.ts), `analyzeBannerWithGemini` utiliza `@google/genai` (`gemini-4-hydrogen` con `responseSchema`) para extraer incidentes desde banners gráficos oficiales del Subte cuando existe `GEMINI_API_KEY`, con fallback al parser HTML.
- **Verificación:** 6/6 tests aprobados en [tests/civicAgent.test.ts](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/tests/civicAgent.test.ts) cubriendo reglas deterministas, flujo `gemini_grounded` con *function calling* simulado y fallback automático ante error/timeout.

## 5. Análisis de mercado y justificación del diferencial

Ver desarrollo completo en [ANALISIS_MERCADO.md](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/docs/ANALISIS_MERCADO.md). Alerta en tu Barrio se diferencia de canales de reclamos (BA Colaborativa, MyCAP), reportes vecinales (Bacheame) y planificadores de viaje (Cómo Llego) mediante:
1. **Agregación local multi-categoría con procedencia y salud operativa de cada fuente.**
2. **Asistente Cívico Agéntico (`NeighborhoodAssistant` + `civicAgent.ts`):** consulta herramientas reales sobre el feed oficial de la jurisdicción, expone trazabilidad (`toolTraces`) y fuentes (`citations`), y enruta directamente a la sección o punto del mapa correspondiente sin inventar datos ni recibir reclamos.
3. **Extracción multimodal resiliente (EMOVA):** interpreta banners gráficos oficiales del Subte con Gemini Vision cuando hay clave configurada, manteniendo fallback HTML.

## 6. Uso de IA, agentes y proceso de trabajo

El desarrollo y auditoría del recuperatorio se rige por [AGENTS.md](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/AGENTS.md) bajo el flujo secuencial `@auditor` -> `@implementador` -> `@verificador`. El registro detallado de cada intervención, archivos inspeccionados, cambios aplicados y resultados reproducibles se documenta en [REGISTRO_IA_Y_AGENTES.md](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/docs/REGISTRO_IA_Y_AGENTES.md).

## 7. Verificación técnica ejecutada y tareas manuales pendientes

- `npx.cmd tsc --noEmit`: ejecutado y **aprobado** (0 errores de tipos).
- `npx.cmd vitest run`: ejecutado y **aprobado** (9 archivos, todos los tests en verde; detalle exacto en [verification-status.txt](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/docs/evidence/verification-status.txt)).
- **Pendiente de ejecución humana:** recorrido manual completo en navegador ([PRUEBAS_MANUALES.md](file:///c:/alertaentubarrioo/alertadescomprimido/alerta-en-tu-barrio-main/docs/PRUEBAS_MANUALES.md)), capturas de escritorio/móvil, grabación de video (`09-video-recorrido.mp4`) o enlace público de producción y anexo de la consigna original.
