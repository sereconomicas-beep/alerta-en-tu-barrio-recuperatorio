# Registro priorizado de hallazgos

La explicación completa, contexto, consecuencias y soluciones se encuentra en `INFORME_EVALUACION.md`, apartados 2 a 4.

| ID | Prioridad | Hallazgo | Evidencia | Estado |
|---|---|---|---|---|
| A-01 | P1 | Proxy confiable fijo (`trust proxy = 1`) | `evidence/before/server__app.ts`; `evidence/before/server.ts`; `evidence/cambios.patch`; `server/app.ts`; `server.ts`; `.env.example`; `tests/expressSecurity.test.ts` | Corregido en código y verificado en Vitest; validar topología en hosting real |
| A-02 | P1 | Geocodificación inversa sin rango y mensaje impreciso | `evidence/before/server__app.ts`; `evidence/cambios.patch`; `server/app.ts`; `tests/expressSecurity.test.ts` | Rango básico (`400`) y mensaje preciso aplicados; verificado en Vitest |
| A-03 | P1 | Sin capturas, video ni URL comprobada | `docs/EVIDENCIA_INDEX.md`; `docs/PRUEBAS_MANUALES.md` | Pendiente obligatorio del equipo |
| A-04 | P1 | Backend/GPS/multi-jurisdicción/Agente Cívico amplían el alcance original | `server.ts`; `server/app.ts`; `server/agent/civicAgent.ts`; `LocationSelector.tsx`; `App.tsx` | Justificado en informe; anexar consigna original |
| A-05 | P1 | Sin pruebas E2E automatizadas de UI en navegador | `tests/*.test.ts` (cubren seguridad, agente, adaptadores y mapa) | Pendiente recorrido manual en navegador (`PRUEBAS_MANUALES.md`) |
| A-06 | P1 | Trazabilidad de agentes y modo LLM del Agente Cívico pendientes | `AGENTS.md`; `server/agent/civicAgent.ts`; `tests/civicAgent.test.ts`; `docs/REGISTRO_IA_Y_AGENTES.md` | Corregido: harness `AGENTS.md` activo, modo `gemini_grounded` con fallback y bitácora actualizada; faltan capturas UI |
| A-07 | P2 | Metadatos originales incorrectos y aviso de alcance faltante en Inicio | `evidence/before/metadata.json`; `metadata.json`; `src/components/InicioView.tsx` | Corregido en código; captura visual pendiente |
| A-08 | P2 | Secciones sin URL propia | `src/App.tsx` (`activeSection`, render condicional) | Confirmar significado de “rutas” en la consigna |
| A-09 | P2 | CSP permisiva (`unsafe-inline`, `unsafe-eval`, `frameAncestors: ['*']`) | `server/app.ts`; `tests/expressSecurity.test.ts` | Pendiente revisión según hosting definitivo |
| A-10 | P2 | GPS/localStorage sin detalle extendido de privacidad | `LocationSelector.tsx`; `ComerciosView.tsx`; `useNeighborhoodPrefs.ts`; `App.tsx` | Pendiente mejora/aclaración UX |
| A-11 | P2 | Dependencia de servicios externos oficiales y OpenStreetMap | `server/adapters/*`; `SourceHealthNotice.tsx`; `tests/officialAdaptersResilience.test.ts` | Mitigado con caché, timeouts y fallbacks verificados en tests |
| A-12 | P3 | Dos lockfiles (`package-lock.json` y `bun.lock`), README usa npm | `package-lock.json`; `bun.lock`; `README.md` | Aclarado: estandarizar con `npm ci` |

No marcar como “resuelto” un hallazgo pendiente de evidencia manual en navegador o despliegue. La prioridad indica el riesgo para la entrega.
