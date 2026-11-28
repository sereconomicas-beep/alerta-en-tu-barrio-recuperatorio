# ALERTA – Alerta en tu Barrio

## Descripción

**Alerta en tu Barrio** es una aplicación web full-stack que reúne información pública de interés local para localidades de Argentina: alertas eléctricas y meteorológicas, novedades de transporte, cortes/obras, lugares públicos cercanos y noticias locales.

Además de organizar los datos por jurisdicción y mostrar explícitamente la procedencia, cobertura y estado de salud de cada fuente, incorpora un **Asistente Cívico (`NeighborhoodAssistant`)** respaldado por herramientas sobre el feed oficial (`server/agent/civicAgent.ts`) con síntesis opcional mediante `@google/genai` y fallback determinista automático.

## Funcionalidades y arquitectura

### Secciones de la interfaz (`src/components/`)

- **Inicio (`InicioView.tsx`):** aviso de alcance oficial, resumen por severidad, **Asistente Cívico (`NeighborhoodAssistant.tsx`)** con trazabilidad de pasos y fuentes, alertas SMN/operativas, noticias y lugares cercanos.
- **Alertas (`AlertasView.tsx`):** listado filtrable por severidad, categoría y búsqueda textual, con estado de salud de las fuentes.
- **Mapa (`MapaView.tsx`):** mapa interactivo con Leaflet, capas oficiales WMS (IDEBA, GeoARBA, IGN), atribución OpenStreetMap, marcadores y clustering.
- **Lugares (`ComerciosView.tsx`):** directorio de farmacias, hospitales, centros de salud, educación, seguridad y transporte cercano.
- **Noticias (`NoticiasView.tsx`):** comunicados municipales y medios locales aplicables a la ubicación elegida.
- **Tu Barrio (`TuBarrioView.tsx`):** perfil institucional, zonas guardadas, preferencias persistidas en `localStorage` y auditoría detallada de fuentes.

### Estructura del proyecto

```text
.
├── AGENTS.md                 # Harness de desarrollo y roles (@auditor, @implementador, @verificador)
├── server.ts                 # Arranque HTTP (Express + Vite en dev / estáticos en prod) y TRUST_PROXY_HOPS
├── server/
│   ├── app.ts                # Configuración Express, Helmet/CSP, rate limit y rutas /api/*
│   ├── locations.ts          # Resolución geográfica e integración con Georef
│   ├── jurisdictions.ts      # Contexto jurisdiccional (AMBA, PBA, CABA, distribuidoras y ramales)
│   ├── sources.ts            # Orquestación del feed unificado (/api/feed) y caché/resiliencia
│   ├── adapters/             # Conectores (ENRE, SMN, EMOVA con Gemini Vision opcional, Trenes, OSM, etc.)
│   └── agent/                # Agente Cívico (civicAgent.ts + tools.ts) para POST /api/agent/ask
├── src/                      # Frontend React 19 + TypeScript + Vite + Tailwind + Leaflet
├── tests/                    # Suite automatizada Vitest (seguridad Express, agente, adaptadores, mapa)
└── docs/                     # Auditoría, matriz de hallazgos, análisis de mercado, pruebas manuales y evidencias
```

## Variables de entorno (`.env.example`)

Copiar `.env.example` a `.env` antes de ejecutar el servidor. Todas las claves externas son opcionales para desarrollo local (la app cuenta con fallbacks seguros):

| Variable | Propósito | Comportamiento por defecto / fallback |
|---|---|---|
| `GEMINI_API_KEY` | Habilita el modo `gemini_grounded` con *function calling* en `server/agent/civicAgent.ts` y la lectura multimodal de banners en `server/adapters/emova.ts`. | Sin clave (o ante timeout/error), el Agente Cívico usa `deterministic_rules` y EMOVA usa el parser HTML. |
| `TRUST_PROXY_HOPS` | Cantidad de saltos de proxy inverso confiables para `app.set('trust proxy', ...)` en Express. | `0` en desarrollo (`false` en `createServerApp`), `1` por defecto en producción. |
| `APP_URL` | URL pública donde se aloja la aplicación. | Opcional. |
| `GCBA_TRANSPORTE_CLIENT_ID` / `GCBA_TRANSPORTE_CLIENT_SECRET` | Credenciales gratuitas de la API de Transporte del GCBA para alertas de Subte en tiempo real (`/subtes/serviceAlerts`). | Opcionales; sin credenciales se mantienen los demás conectores de transporte. |

## Instalación y ejecución

### Requisitos

- Node.js y npm instalados.
- Archivo `.env` configurado tomando como referencia `.env.example`.

### Pasos

1. Clonar el repositorio y entrar en la carpeta del proyecto:

   ```bash
   git clone https://github.com/gpt332752-tech/alerta-en-tu-barrio.git
   cd alerta-en-tu-barrio
   ```

2. Instalar las dependencias:

   ```bash
   npm install
   ```

   *(Para una instalación exacta a partir de `package-lock.json`, también podés usar `npm ci`.)*

3. Configurar `.env` a partir de `.env.example` (opcionalmente agregando `GEMINI_API_KEY` y ajustando `TRUST_PROXY_HOPS`).

4. Iniciar el entorno de desarrollo (Express + middleware de Vite):

   ```bash
   npm run dev
   ```

## Comandos disponibles

| Comando | Función |
|---|---|
| `npm run dev` | Inicia el servidor de desarrollo (`tsx server.ts`) |
| `npm run build` | Genera la compilación de producción (`vite build`) |
| `npm run preview` | Previsualiza la compilación de producción (`vite preview`) |
| `npm start` | Ejecuta el servidor en Node (`node server.ts`) |
| `npm run lint` / `npx tsc --noEmit` | Comprueba los tipos de TypeScript |
| `npx vitest run` / `npm test` | Ejecuta la suite completa de pruebas automatizadas |
| `npm run test:watch` | Ejecuta Vitest en modo observación |

## Pruebas y documentación

- **Pruebas automatizadas:** ejecutar `npx vitest run` (o `npm test`) y `npx tsc --noEmit`.
- **Pruebas manuales:** seguir el guion paso a paso en [docs/PRUEBAS_MANUALES.md](docs/PRUEBAS_MANUALES.md), incluyendo los escenarios del Asistente Cívico con y sin `GEMINI_API_KEY`.
- **Gobernanza y evidencias:** consultar [AGENTS.md](AGENTS.md), [docs/INFORME_EVALUACION.md](docs/INFORME_EVALUACION.md), [docs/REGISTRO_IA_Y_AGENTES.md](docs/REGISTRO_IA_Y_AGENTES.md) y [docs/EVIDENCIA_INDEX.md](docs/EVIDENCIA_INDEX.md).

## Alcance y limitaciones

ALERTA funciona como una herramienta de consulta y visualización de información pública local. No recibe denuncias ni reclamos vecinales, no gestiona expedientes y no reemplaza los canales oficiales de emergencia (`911` / `107`). La cobertura geográfica y actualización de datos dependen de cada fuente externa integrada.

## Proyecto académico

Desarrollado como proyecto académico por un equipo de dos integrantes.

Repositorio: https://github.com/gpt332752-tech/alerta-en-tu-barrio
