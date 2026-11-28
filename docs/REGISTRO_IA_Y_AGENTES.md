# Registro de IA, Agentes y Harness de Desarrollo

## 1. Gobernanza mediante Harness (`AGENTS.md`)

A partir del 27/11/2026 se incorporó [AGENTS.md](../AGENTS.md) en la raíz del repositorio como harness obligatorio de ingeniería y control documental:

- **Reglas de ingeniería obligatorias:** tipado estricto sin `any` ni `@ts-ignore`, modularidad con funciones puras testables, cumplimiento de seguridad Express (`tests/expressSecurity.test.ts`), resiliencia con timeouts y fallbacks en toda llamada externa, y política estricta de **Cero Alucinaciones Documentales** (prohibido documentar funciones o rutas no verificadas en código).
- **Flujo secuencial de tres roles:**
  1. **`@auditor`:** diagnostica problemas técnicos, de seguridad, de coherencia documental o de propuesta de valor con evidencia exacta antes de editar.
  2. **`@implementador`:** aplica cambios mínimos y trazables respetando el alcance asignado.
  3. **`@verificador`:** valida compilación (`npx tsc --noEmit`), pruebas (`npx vitest run`) y regenera evidencia verificable en `docs/evidence/`.

> **Nota de auditoría documental:** Versiones previas de esta bitácora mencionaban planes en `.aistudio/artifacts/brain/`. Durante la auditoría del 27/11/2026 se verificó que dicha carpeta no existe dentro de este directorio de trabajo, por lo que se retiró esa referencia para cumplir la regla de Cero Humo.

## 2. Capacidades de IA integradas dentro de la aplicación

1. **Agente Cívico Guía y Auditor (`server/agent/civicAgent.ts` + `server/agent/tools.ts` + `src/components/NeighborhoodAssistant.tsx`):**
   - Expuesto vía `POST /api/agent/ask` ([server/app.ts](../server/app.ts)).
   - **Modo `'gemini_grounded'`:** cuando `GEMINI_API_KEY` está configurada, utiliza `@google/genai` con *function calling* (`FunctionDeclaration[]`) sobre 4 herramientas reales del feed oficial (`audit_source_coverage`, `query_operational_alerts`, `search_nearby_places`, `query_local_news`), valida secciones/focos contra el feed y devuelve trazas (`toolTraces`), citas verificadas (`citations`) y navegación accionable.
   - **Modo `'deterministic_rules'` (fallback seguro):** si no hay API key, si la clave es el placeholder de ejemplo, si vence el timeout (`8000 ms`) o si falla el SDK/red, cae automáticamente al motor determinista por reglas y herramientas sobre el feed.
2. **Visión Multimodal en adaptador EMOVA (`server/adapters/emova.ts`):**
   - `analyzeBannerWithGemini` utiliza `@google/genai` (`gemini-4-hydrogen` con `responseSchema`) para extraer líneas afectadas, estaciones cerradas y motivo desde banners gráficos oficiales del Subte cuando existe `GEMINI_API_KEY`, manteniendo fallback al parser HTML.

## 3. Bitácora verificable de ejecución de agentes

| Fecha | Rol / Agente | Tarea asignada | Archivos examinados / modificados | Resultado y evidencia verificable | Revisión humana |
|---|---|---|---|---|---|
| 27/11/2026 | `@auditor` + `@verificador` (Antigravity bajo `AGENTS.md`) | Auditoría de coherencia documental vs. código, evaluación de capa IA/diferencial y verificación técnica inicial sin ediciones. | `docs/*.md`, `docs/evidence/*`, `server.ts`, `server/app.ts`, `server/agent/*`, `server/adapters/emova.ts`, `src/components/InicioView.tsx`, `src/components/NeighborhoodAssistant.tsx`, `metadata.json`, `.env.example`, `tests/*`. | Detectó desfasajes entre `cambios.patch`/informes y archivos vivos (`metadata.json`, `server.ts`, `.env.example`, `InicioView.tsx`, mensaje de `/api/locations/reverse`), ausencia de `.aistudio/artifacts/brain/`, y que `civicAgent.ts` solo ejecutaba `deterministic_rules`. `npx.cmd tsc --noEmit` pasó (0 errores) y `npx.cmd vitest run` pasó 9/9 archivos (35/35 tests) fuera del sandbox. | Revisado por usuario (solicitó ejecución de `@implementador`). |
| 27/11/2026 | `@implementador` (Antigravity bajo `AGENTS.md`) | Sincronizar C-01/C-02/C-03, implementar `gemini_grounded` con *function calling* y fallback en `civicAgent.ts`, agregar tests y alinear `docs/`. | Modificados: `metadata.json`, `server.ts`, `.env.example`, `server/app.ts`, `tests/expressSecurity.test.ts`, `src/components/InicioView.tsx`, `server/agent/civicAgent.ts`, `tests/civicAgent.test.ts`, `docs/*.md`. | Se aplicaron las correcciones C-01..C-04 manteniendo `<NeighborhoodAssistant />` junto al `<aside>` en Inicio y garantizando fallback resiliente en `civicAgent.ts`. Se eliminó toda referencia a rutas inexistentes en `docs/`. | Pendiente revisión final de diff y pruebas manuales en navegador por Integrante 1/2. |
| 27/11/2026 | `@verificador` (Antigravity bajo `AGENTS.md`) | Validar tipos, suite Vitest completa y regenerar evidencia en `docs/evidence/`. | `docs/evidence/after/*`, `docs/evidence/verification-status.txt`, `docs/evidence/cambios.patch`. | Salida real verificada en terminal y persistida en `docs/evidence/verification-status.txt` y extractos `after/`. | Pendiente capturas/video en navegador por Integrante 1/2. |
| 27/11/2026 | `@implementador` + `@verificador` (Antigravity bajo `AGENTS.md`) | Actualizar `README.md` (estructura actual, `.env.example`, comandos reales) y agregar caso manual de `NeighborhoodAssistant` con/sin API key en `docs/PRUEBAS_MANUALES.md`. | `README.md`, `docs/PRUEBAS_MANUALES.md`, `docs/REGISTRO_IA_Y_AGENTES.md`. | Documentación alineada al código vivo y verificación posterior ejecutada en terminal. | Pendiente revisión humana y ejecución de pruebas manuales en navegador. |
