# Guion de pruebas y demostración

Guardar una captura o grabación de pantalla por cada bloque. No marcar una prueba como aprobada sin observar el resultado en ejecución.

## A. Instalación y chequeos automatizados
1. Ejecutar `npm install` (o `npm ci`) y guardar la salida.
2. Ejecutar `npx tsc --noEmit` (o `npm run lint`); guardar salida.
3. Ejecutar `npx vitest run` (o `npm test`); guardar resumen de pruebas.
4. Ejecutar `npm run build`; guardar salida.

## B. Recorrido de producto
1. Abrir la app en una ventana privada: debe solicitar elegir ubicación si no existe una preferencia guardada.
2. Seleccionar Virreyes / San Fernando y confirmar el tablero.
3. Mostrar Inicio, Alertas, Mapa, Lugares, Noticias y Tu Barrio.
4. Abrir el detalle de fuentes y mostrar organismo, cobertura, método, estado y última consulta.
5. Cambiar temporalmente a otra localidad; comprobar que se actualiza la información y que se puede volver a la ubicación principal.
6. Guardar una segunda zona, activarla y volver a la principal.
7. Desactivar y reactivar una categoría; recargar la página y comprobar persistencia.
8. Probar en móvil y escritorio.

## C. Correcciones y funcionalidades clave para demostrar

### C1. Proxy confiable
- Mostrar el diff de `server/app.ts`, `server.ts` y `.env.example` (`TRUST_PROXY_HOPS`).
- En tests, demostrar el valor por defecto `false` y el valor explícito `1`.
- En despliegue, documentar el valor real de `TRUST_PROXY_HOPS`.

### C2. Geocodificación inversa
- Solicitar `/api/locations/reverse?lat=40.7&lng=-74`: debe devolver HTTP 400 con el mensaje `"Coordenadas fuera del rango geográfico admitido por la aplicación."`.
- Probar una coordenada válida de Argentina desde la función GPS con permiso concedido.
- Probar denegación de permiso GPS y comprobar que la selección manual sigue disponible.

### C3. Diferencial y alcance en Inicio
- Mostrar el `metadata.json` actualizado (`"Alerta en tu Barrio"` y descripción multi-jurisdicción).
- Mostrar en Inicio el bloque `<aside>` *"Información local reunida desde fuentes oficiales"* conviviendo con el Asistente Cívico (`NeighborhoodAssistant`).
- Explicar que la app agrega información oficial por jurisdicción; no recibe reclamos ni reemplaza canales de emergencia.

### C4. Asistente Cívico (`NeighborhoodAssistant`) con y sin `GEMINI_API_KEY`
1. **Sin `GEMINI_API_KEY` (o con `GEMINI_API_KEY="MY_GEMINI_API_KEY"` en `.env`) — Modo `deterministic_rules`:**
   - Levantar el servidor con `npm run dev` y seleccionar una localidad (ej. Virreyes / San Fernando).
   - En **Inicio**, dentro del componente `NeighborhoodAssistant`, probar una consulta rápida operativa (ej. *"¿Hay cortes de luz o alertas climáticas hoy?"*) y una consulta de reclamo/emergencia (ej. *"¿Cómo hago un reclamo por un bache?"*).
   - Verificar en la interfaz que responde en español con datos reales del feed, muestra los pasos ejecutados (`Pasos del agente`), enlaces en `Fuentes verificadas`, nota de límites en reclamos/emergencias (sin inventar trámites) y botones funcionales que navegan a `Alertas`, `Lugares`, `Mapa` o `Tu Barrio`.
   - En DevTools → Network (`POST /api/agent/ask`), confirmar respuesta HTTP `200` con `executionMode: "deterministic_rules"`.
2. **Con `GEMINI_API_KEY` válida en `.env` — Modo `gemini_grounded` y prueba de fallback:**
   - Configurar una `GEMINI_API_KEY` válida en `.env`, reiniciar `npm run dev` y enviar una consulta combinada en `NeighborhoodAssistant` (ej. *"¿Hay cortes de luz y dónde queda una farmacia cerca?"*).
   - En DevTools → Network (`POST /api/agent/ask`), confirmar respuesta HTTP `200` con `executionMode: "gemini_grounded"`, trazas de herramientas invocadas (`toolTraces`), fuentes citadas (`citations`) y botones de navegación válidos.
   - **Prueba de fallback resiliente:** colocar temporalmente una clave inválida (o desconectar el acceso saliente a la API de Gemini) y repetir una consulta; comprobar que el asistente no queda colgado ni muestra pantalla rota y responde automáticamente con `executionMode: "deterministic_rules"`.

## D. Evidencia a guardar
- `01-inicio-escritorio.png`
- `02-inicio-movil.png`
- `03-correccion-proxy-antes-despues.png`
- `04-correccion-georef-antes-despues.png`
- `05-diferencial-inicio.png`
- `06-preferencias-persistencia.png`
- `07-mapa-atribucion-y-marcadores.png`
- `08-asistente-civico-inicio.png`
- `09-video-recorrido.mp4` (o URL pública comprobada)
