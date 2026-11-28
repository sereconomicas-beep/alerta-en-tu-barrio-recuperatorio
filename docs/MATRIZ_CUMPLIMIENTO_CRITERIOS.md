# Matriz de cumplimiento de Criterios-aprobacion.txt

| Texto/expectativa de la fuente | Dónde se cumple en la entrega | Evidencia/estado |
|---|---|---|
| Diagnóstico propio de la entrega | `INFORME_EVALUACION.md`, secciones 1–3 | Auditoría estática, coherencia documental y matriz priorizada |
| Identificar puntos débiles frente a consigna TP | `INFORME_EVALUACION.md`, sección 2 | Parcial: desviaciones documentadas; falta anexar consigna original exacta |
| Método de auditoría explicado | `INFORME_EVALUACION.md`, sección 1 | Flujo `@auditor`, `@implementador`, `@verificador` bajo `AGENTS.md` |
| Lista priorizada con evidencia por problema | `MATRIZ_AUDITORIA.md` e informe sección 3 | Actualizada contra código vivo; pruebas manuales de UI pendientes |
| Elegir 3+ problemas, al menos 1 técnico | `PLAN_CORRECCIONES.md` | C-01 (proxy), C-02 (georef), C-03 (producto/Inicio) y C-04 (Agente Cívico IA) |
| Resolver los problemas seleccionados | `server.ts`, `server/app.ts`, `.env.example`, `metadata.json`, `InicioView.tsx`, `civicAgent.ts` | Implementado y verificado con `tsc --noEmit` y `vitest run` |
| Detallar herramientas utilizadas | `INFORME_EVALUACION.md`, sección 4 y `PLAN_CORRECCIONES.md` | Node, TypeScript, Express, Helmet, Vitest, Supertest, `@google/genai` |
| Detallar organización del trabajo | `INFORME_EVALUACION.md` y `AGENTS.md` | Reparto para dos integrantes y roles de subagentes |
| Explicar intervención de IA | `REGISTRO_IA_Y_AGENTES.md` e informe sección 6 | Bitácora real de `@auditor`, `@implementador` y `@verificador` + arquitectura IA en producto |
| Explicar cómo se comprobó | `evidence/verification-status.txt` y `PRUEBAS_MANUALES.md` | Cheques automatizados aprobados; recorrido manual en navegador pendiente |
| Investigar qué existe en el mercado | `ANALISIS_MERCADO.md` | Comparación con BA Colaborativa, Cómo Llego, MyCAP y Bacheame |
| Reforzar/crear diferencial en la app | `metadata.json`, `InicioView.tsx`, `NeighborhoodAssistant.tsx`, `civicAgent.ts`, `emova.ts` | Aviso de alcance + Asistente Cívico Agéntico + multimodalidad EMOVA |
| Justificar decisión de diferencial | `ANALISIS_MERCADO.md` | Justificación basada en transparencia oficial y herramientas agénticas acotadas |
| Repositorio del proyecto | `README.md` y código fuente | Adjuntar URL del repositorio remoto actualizado con estos cambios |
| Carpeta con demostrables | `docs/evidence/` | Código antes/después, patch y logs `tsc`/`vitest` incluidos; faltan capturas y video |
| Informe con referencias a evidencia | `INFORME_EVALUACION.md` y `EVIDENCIA_INDEX.md` | Alineado al código vivo (Cero Humo) |
| Afirmaciones respaldadas por evidencia | `INFORME_EVALUACION.md` + `evidence/` | Cumplido en lo técnico/código; falta evidencia visual de UI |
| No describir funciones inexistentes | Todos los archivos en `docs/` | Auditado y depurado (`Cero Humo`) |
| Link activo o video si no está publicada | No incluido | **Pendiente obligatorio del equipo** |
| Antes/después y verificación por problema | `PLAN_CORRECCIONES.md`, `docs/evidence/before/`, `after/`, `cambios.patch` | Regenerado y verificado |
| Agentes como parte del desarrollo | `AGENTS.md`, `REGISTRO_IA_Y_AGENTES.md`, `civicAgent.ts`, `tools.ts` | Documentado en proceso (harness) y en producto (Agente Cívico) |
| Profundidad y honestidad sobre límites | `INFORME_EVALUACION.md` y `ANALISIS_MERCADO.md` | Límites de cobertura, fallback determinista y pendientes manuales declarados |
