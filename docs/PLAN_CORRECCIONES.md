# Fichas de corrección: antes, después y verificación

## C-01 — Configuración de proxy confiable (técnico)

- **Antes:** `app.set('trust proxy', 1)` fijo en `server/app.ts` y `createServerApp()` sin opciones en `server.ts`.
- **Después:** opción `trustProxyHops` en `CreateServerAppOptions` con default seguro `false`; `server.ts` lee `TRUST_PROXY_HOPS` (`0` en desarrollo, `1` en producción); `.env.example` documenta `TRUST_PROXY_HOPS=0`.
- **Archivos:** `server/app.ts`, `server.ts`, `.env.example`, `tests/expressSecurity.test.ts`.
- **Verificación automatizada:** test `"does not trust forwarded client IP headers unless proxy hops are configured"` ejecutado y aprobado en `tests/expressSecurity.test.ts`.
- **Pendiente de despliegue:** verificar la cantidad real de proxies inversos en el entorno de producción.

## C-02 — Rango geográfico básico para reverse geocoding (técnico)

- **Antes:** `/api/locations/reverse` solo validaba números finitos y devolvía un mensaje impreciso sobre "territorio argentino admitido".
- **Después:** rechaza coordenadas fuera del rango envolvente (`lat` `-56..-21`, `lng` `-74..-53`) antes de llamar a Georef con HTTP `400` y mensaje `"Coordenadas fuera del rango geográfico admitido por la aplicación."`, además de separación `400`/`502` sin fuga de detalles internos (`SEC-02`).
- **Archivos:** `server/app.ts`, `tests/expressSecurity.test.ts`.
- **Limitación:** una caja rectangular no equivale a un polígono oficial de Argentina.
- **Verificación automatizada:** tests ejecutados y aprobados en `tests/expressSecurity.test.ts`. Pendiente prueba manual GPS en navegador.

## C-03 — Metadatos, diferencial visible y convivencia en Inicio (producto)

- **Antes:** `metadata.json` con nombre `"Remix Remix Remix Remix Alerta en tu Barrio"`, descripción limitada a Virreyes/San Fernando y sin aviso explícito de alcance en `InicioView.tsx`.
- **Después:** `metadata.json` normalizado con nombre `"Alerta en tu Barrio"`, descripción multi-jurisdicción y `majorCapabilities` reales; `InicioView.tsx` incluye `<aside aria-label="Qué ofrece Alerta en tu Barrio">` declarando origen oficial y límites (no recibe denuncias/reclamos ni gestiona emergencias), conviviendo con `<NeighborhoodAssistant />`.
- **Archivos:** `metadata.json`, `src/components/InicioView.tsx`.
- **Verificación:** compilación `tsc --noEmit` sin errores. Captura visual en escritorio y móvil pendiente.

## C-04 — Agente Cívico con `@google/genai` (`gemini_grounded`) y fallback determinista (técnico / IA)

- **Antes:** `server/agent/civicAgent.ts` solo ejecutaba clasificación por expresiones regulares (`deterministic_rules`), aunque `src/types.ts` declaraba `gemini_grounded`.
- **Después:** `runCivicAgent` ejecuta el modo `'gemini_grounded'` mediante `@google/genai` con *function calling* sobre las herramientas de `server/agent/tools.ts` (`audit_source_coverage`, `query_operational_alerts`, `search_nearby_places`, `query_local_news`) cuando existe `GEMINI_API_KEY` válida, validando secciones y focos contra el feed real. Ante falta de clave, error de red o timeout (`8000 ms`), realiza fallback automático a `deterministic_rules`.
- **Archivos:** `server/agent/civicAgent.ts`, `server/agent/tools.ts`, `tests/civicAgent.test.ts`.
- **Verificación automatizada:** 6/6 tests aprobados en `tests/civicAgent.test.ts` (reglas deterministas, `gemini_grounded` con SDK simulado y fallback automático ante fallo/timeout).

## Herramientas y gobernanza de IA

Todo el ciclo de auditoría, implementación y verificación se ejecutó siguiendo el harness [AGENTS.md](../AGENTS.md) (`@auditor`, `@implementador`, `@verificador`) y quedó documentado en [REGISTRO_IA_Y_AGENTES.md](./REGISTRO_IA_Y_AGENTES.md) con evidencia en [evidence/verification-status.txt](./evidence/verification-status.txt).
