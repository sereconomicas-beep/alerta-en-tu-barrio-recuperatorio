# Índice de evidencias

## Gobernanza y proceso de desarrollo
- `../AGENTS.md` — Harness obligatorio de ingeniería y roles (`@auditor`, `@implementador`, `@verificador`).
- `REGISTRO_IA_Y_AGENTES.md` — Bitácora verificable de ejecución de roles e inventario real de IA en la app.

## Evidencia de antes (`docs/evidence/before/`)
- `before/server__app.ts`
- `before/server.ts`
- `before/server__locations.ts`
- `before/metadata.json`
- `before/src__components__InicioView.tsx`
- `before/tests__expressSecurity.test.ts`

## Evidencia de cambios
- `cambios.patch` — Diff regenerado entre `before/` y los archivos vivos actuales.

## Evidencia posterior y verificación (`docs/evidence/after/` y raíz de `evidence/`)
- Código vivo sincronizado: `server/app.ts`, `server.ts`, `.env.example`, `metadata.json`, `src/components/InicioView.tsx`, `tests/expressSecurity.test.ts`.
- Arquitectura IA agéntica y multimodal: `server/agent/civicAgent.ts`, `server/agent/tools.ts`, `server/adapters/emova.ts`, `src/components/NeighborhoodAssistant.tsx`, `tests/civicAgent.test.ts`.
- Extractos actualizados:
  - `after/metadata-and-differential.txt`
  - `after/server-start-proxy-config.txt`
  - `after/server-app-reverse-geocode.txt`
  - `after/express-security-tests.txt`
- Salidas reales de verificación automatizada:
  - `verification-status.txt` — Resultado real de `npx.cmd tsc --noEmit` y `npx.cmd vitest run`.

## Evidencia manual todavía pendiente (requiere navegador / despliegue)
No se incluyen capturas de navegador ni video porque este entorno no ejecutó una sesión interactiva de navegador ni despliegue en hosting público. Archivos que debe adjuntar el equipo tras ejecutar `docs/PRUEBAS_MANUALES.md`:
- `01-inicio-escritorio.png`
- `02-inicio-movil.png`
- `03-correccion-proxy-antes-despues.png`
- `04-correccion-georef-antes-despues.png`
- `05-diferencial-inicio.png`
- `06-preferencias-persistencia.png`
- `07-mapa-atribucion-y-marcadores.png`
- `08-asistente-civico-inicio.png`
- `09-video-recorrido.mp4` o URL pública activa y probada.
