# Análisis de mercado — Alerta en tu Barrio

**Fecha de consulta:** 26/11/2026 (actualizado con evidencia de producto el 27/11/2026)  
**Método:** revisión de descripciones y páginas públicas de cada producto. No se realizaron pruebas internas ni se verificaron métricas promocionales.

## Comparación

| Producto | Modelo de servicio | Funciones declaradas públicamente | Competencia directa |
|---|---|---|---|
| BA Colaborativa | Canal institucional de solicitudes y reclamos | Solicitudes, reportes, quejas, denuncias, mapa, refuerzo de pedidos y seguimiento | Alta en incidencias urbanas; no en agregación neutral de información multi-fuente |
| Cómo Llego | Herramienta de movilidad | Recorridos, transporte público, tiempos/arribos para servicios cubiertos y alternativas | Parcial: transporte es una categoría de Alerta en tu Barrio |
| MyCAP | Participación y gestión de solicitudes con WhatsApp/IA | Carga guiada, mapa, apoyos y seguimiento de reclamos | Alta en participación/reclamos; baja en agregación transparente de avisos oficiales |
| Bacheame (BAsura) | Reportes colaborativos de vecinos | Reportes geolocalizados de baches, veredas, rampas bloqueadas, autos abandonados | Parcial: comparte contexto barrial/mapa, pero el origen de datos es comunitario |

## Fuentes consultadas

1. BA Colaborativa, sitio oficial GCBA: https://buenosaires.gob.ar/gcaba_historico/innovacionytransformaciondigital/ba-colaborativa
2. Cómo Llego, sitio oficial GCBA: https://buenosaires.gob.ar/gcaba_historico/innovacion/ciudadinteligente/como-llego
3. MyCAP, sitio oficial del producto: https://www.mycap.com.ar/
4. Bacheame (BAsura), ficha pública Google Play: https://play.google.com/store/apps/details?hl=es&id=com.bacheame

## Justificación del diferencial

La decisión más defendible no es agregar un formulario de reclamos o intentar competir con un planificador de viajes. Es concentrarse en la **consulta local unificada de información oficial** con transparencia de procedencia e **inteligencia contextual acotada a datos reales del feed**.

La diferenciación verificable en el código se sostiene en seis pilares:
1. **Agregación multi-categoría:** reúne clima (SMN), electricidad (ENRE), transporte (Trenes/EMOVA/SUBE), obras, noticias y lugares cercanos en una interfaz unificada.
2. **Contexto geográfico:** adapta fuentes, distribuidora eléctrica, ramales y lugares a la localidad elegida en Argentina.
3. **Procedencia y transparencia operativa:** identifica organismo, cobertura, método (`live_api`, `live_scrape`, `official_reference`), estado de salud (`ok`, `degraded`, `unavailable`) y última consulta.
4. **Asistente Cívico Agéntico (`NeighborhoodAssistant` + `server/agent/civicAgent.ts`):** a diferencia de asistentes genéricos o orientados a reclamos, consulta herramientas específicas sobre el feed oficial de la jurisdicción (`audit_source_coverage`, `query_operational_alerts`, `search_nearby_places`, `query_local_news`) mediante `@google/genai` con *function calling* (`gemini_grounded`) y fallback determinista seguro (`deterministic_rules`), exponiendo los pasos ejecutados (`toolTraces`), fuentes citadas (`citations`) y botones de navegación directa a la vista o marcador del mapa.
5. **Lectura multimodal resiliente en EMOVA (`server/adapters/emova.ts`):** utiliza `@google/genai` (`gemini-4-hydrogen` con esquema estructurado) para interpretar avisos publicados únicamente como banners de imagen en Subte cuando `GEMINI_API_KEY` está configurada, manteniendo fallback al parser HTML.
6. **Límites explícitos:** declara en `InicioView.tsx` y en las respuestas del agente que no recibe reclamos ni sustituye los canales de emergencia (`911` / `107`).

## Riesgos y límites

- Sin `GEMINI_API_KEY` configurada en el entorno de ejecución, el Asistente Cívico opera en modo `deterministic_rules` y el adaptador EMOVA usa solo el parser HTML (ambos probados en Vitest).
- La cobertura real no es homogénea en todo el país; depende de cada organismo, API y jurisdicción.
- Una fuente externa puede estar caída, parcial o desactualizada; por eso se muestra su estado explícito.
- El diferencial debe demostrarse con una sesión real en navegador y capturas/video de recorrido.
