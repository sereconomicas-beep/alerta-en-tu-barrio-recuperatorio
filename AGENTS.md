# AGENTS.md — Harness de Desarrollo y Arquitectura (`Alerta en tu Barrio`)

## 1. Propósito del Proyecto
Aplicación web full-stack (React + TypeScript + Vite en frontend; Node/Express en backend) diseñada para agregar alertas de servicios, transporte, geolocalización y noticias barriales, priorizando la resiliencia de datos, la seguridad del servidor y la síntesis accionable para el usuario.

## 2. Estructura Actual del Repositorio
- `server.ts` / `server/app.ts`: Punto de entrada y configuración de Express (proxy, seguridad, middlewares).
- `server/locations.ts` / `server/jurisdictions.ts`: Resolución geográfica y reverse geocoding.
- `server/adapters/`: Conectores a fuentes externas (ENRE, Emova, Trenes, Open Data, noticias, farmacias).
- `src/components/`: Vistas principales (`InicioView.tsx`, `AlertasView.tsx`, `MapaView.tsx`, `ComerciosView.tsx`, `NoticiasView.tsx`).
- `tests/`: Suite de pruebas automatizadas con Vitest (ej. `tests/expressSecurity.test.ts`).
- `docs/`: Documentación del recuperatorio (`INFORME_EVALUACION.md`, `MATRIZ_AUDITORIA.md`, `PLAN_CORRECCIONES.md`, `ANALISIS_MERCADO.md`, `REGISTRO_IA_Y_AGENTES.md`) y carpeta `docs/evidence/` con snapshots `before/` y `after/`.

## 3. Reglas Obligatorias de Ingeniería (Restricciones del Harness)
1. **Tipado estricto:** No introducir `any` ni ignorar errores de TypeScript (`@ts-ignore`). Todo contrato de datos entre backend y frontend debe estar tipado en `src/types.ts`.
2. **Modularidad:** Evitar archivos monolíticos. Si se modifica o crea un adaptador o servicio, mantener responsabilidades separadas y funciones puras fáciles de testear.
3. **Seguridad y Configuración Express:** Toda configuración de proxy (`trust proxy`), CORS, validación de parámetros y rutas de geolocalización inversa debe pasar los tests en `tests/expressSecurity.test.ts`.
4. **Resiliencia y Fallbacks:** Ninguna llamada a APIs externas puede dejar la interfaz colgada o vacía. Todo endpoint debe manejar timeouts, errores HTTP y contar con datos de respaldo (`src/dev/demoFixtures.ts` o caché válido).
5. **Integridad Documental (Cero Alucinaciones):** Queda estrictamente prohibido documentar en `docs/` funcionalidades que no estén implementadas, probadas y respaldadas por evidencia verificable en `docs/evidence/`.

## 4. Roles de Subagentes y Flujo de Trabajo
Todo cambio en el código o en la documentación debe ejecutarse siguiendo esta secuencia de tres roles:

### Rol 1: Agente Auditor (`@auditor`)
- **Objetivo:** Diagnosticar problemas técnicos, de seguridad o de propuesta de valor antes de escribir código.
- **Output esperado:** Hallazgo priorizado con evidencia exacta (archivo, línea, comportamiento observado o fallo de test) y propuesta de solución acotada.

### Rol 2: Agente Implementador (`@implementador`)
- **Objetivo:** Aplicar las correcciones aprobadas respetando las reglas de la Sección 3.
- **Restricciones:** Realizar cambios mínimos y trazables; no modificar archivos fuera del alcance del problema asignado sin justificación.

### Rol 3: Agente Verificador (`@verificador`)
- **Objetivo:** Validar que la corrección funciona y no rompe funcionalidades previas.
- **Checklist obligatorio:**
  - Ejecutar `npx tsc --noEmit` (sin errores de tipos).
  - Ejecutar `npx vitest run` (todos los tests en verde).
  - Guardar logs o capturas de salida en `docs/evidence/after/` cuando corresponda.

## 5. Criterio de Aceptación (Definition of Done)
Una tarea se considera cerrada únicamente cuando:
1. El código compila y pasa los tests automatizados.
2. Existe evidencia verificable del **Antes** y del **Después**.
3. `docs/REGISTRO_IA_Y_AGENTES.md` y `docs/EVIDENCIA_INDEX.md` reflejan con exactitud la intervención realizada.