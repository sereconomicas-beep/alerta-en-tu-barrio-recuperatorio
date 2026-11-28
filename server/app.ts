import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { runCivicAgent } from './agent/civicAgent.ts';
import {
  LocationValidationError,
  getPartidosByProvince,
  getProvinces,
  reverseGeocodeLocation,
  searchCalles,
  searchLocalidades,
} from './locations.ts';
import { getCivicFeed } from './sources.ts';
import type { ResolvedLocation } from '../src/types.ts';

export function cleanQueryString(val: unknown, fallback = '', maxLen = 80): string {
  if (typeof val !== 'string') return fallback;
  return (
    val
      .replace(/[^\p{L}\p{N}\s.,-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen) || fallback
  );
}

export function parseLocationFromQuery(
  query: Record<string, unknown>
): ResolvedLocation | null {
  const localidadName = cleanQueryString(query.localidadName);
  const partidoName = cleanQueryString(query.partidoName);
  const provinceId = cleanQueryString(query.provinceId, '', 10);
  const provinceName = cleanQueryString(query.provinceName);

  if (!localidadName || !partidoName || !provinceName) {
    return null;
  }

  const lat = Number(query.lat);
  const lng = Number(query.lng);
  const validCoords =
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -56 &&
    lat <= -21 &&
    lng >= -74 &&
    lng <= -53;

  if (!validCoords) {
    return null;
  }

  const barrioLabel = cleanQueryString(query.barrioLabel, '', 60) || undefined;
  const sourceRaw = cleanQueryString(query.source, 'manual', 12);
  const source: ResolvedLocation['source'] =
    sourceRaw === 'gps' || sourceRaw === 'pilot' ? sourceRaw : 'manual';

  return {
    id: cleanQueryString(
      query.id,
      `${provinceId}-${partidoName}-${localidadName}`,
      40
    ),
    provinceId: /^\d{2}$/.test(provinceId) ? provinceId : '06',
    provinceName,
    partidoId: cleanQueryString(query.partidoId, '', 16) || undefined,
    partidoName,
    municipioId: cleanQueryString(query.municipioId, '', 16) || undefined,
    municipioName: cleanQueryString(query.municipioName, '', 80) || undefined,
    localidadCensalId:
      cleanQueryString(query.localidadCensalId, '', 16) || undefined,
    localidadName,
    barrioLabel,
    coordinates: { lat, lng },
    source,
  };
}

export interface CreateServerAppOptions {
  apiRateLimitMax?: number;
  apiRateLimitWindowMs?: number;
  enableRateLimit?: boolean;
  /** Number of trusted reverse-proxy hops. Disabled by default for local/direct access. */
  trustProxyHops?: number | false;
}

export function createServerApp(options: CreateServerAppOptions = {}) {
  const app = express();

  app.set('trust proxy', options.trustProxyHops ?? false);
  app.disable('x-powered-by');

  app.use(
    helmet({
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
          styleSrc: [
            "'self'",
            "'unsafe-inline'",
            'https://fonts.googleapis.com',
          ],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://wms.ign.gob.ar',
            'https://geoserver.ideba.gba.gob.ar',
            'https://geo.arba.gov.ar',
            'https://servicios.usig.buenosaires.gob.ar',
            'https://tile.openstreetmap.org',
            'https://*.tile.openstreetmap.org',
            'https:',
          ],
          connectSrc: [
            "'self'",
            'ws:',
            'wss:',
            'https://apis.datos.gob.ar',
            'https://wms.ign.gob.ar',
            'https://geoserver.ideba.gba.gob.ar',
            'https://geo.arba.gov.ar',
            'https://servicios.usig.buenosaires.gob.ar',
            'https://tile.openstreetmap.org',
            'https://*.tile.openstreetmap.org',
          ],
          frameAncestors: ['*'],
          upgradeInsecureRequests: null,
        },
      },
    })
  );

  app.use(express.json({ limit: '100kb' }));

  const enableRateLimit = options.enableRateLimit !== false;
  if (enableRateLimit) {
    const apiLimiter = rateLimit({
      windowMs: options.apiRateLimitWindowMs ?? 5 * 60 * 1000,
      max: options.apiRateLimitMax ?? 120,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: {
        error:
          'Demasiadas consultas en poco tiempo. Esperá unos instantes antes de volver a consultar las fuentes.',
      },
    });
    app.use('/api', apiLimiter);
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/api/locations/provinces', async (_req, res) => {
    try {
      const provinces = await getProvinces();
      res.json({ provinces });
    } catch (err) {
      console.error('[api/locations/provinces] Error interno:', err);
      res.status(502).json({
        error: 'No se pudieron obtener las provincias en este momento.',
      });
    }
  });

  app.get('/api/locations/partidos', async (req, res) => {
    try {
      const provinceId = cleanQueryString(req.query.provinceId, '06', 10);
      const partidos = await getPartidosByProvince(provinceId);
      res.json({ partidos });
    } catch (err) {
      if (err instanceof LocationValidationError) {
        res.status(400).json({ error: err.message });
        return;
      }
      console.error('[api/locations/partidos] Error interno:', err);
      res.status(502).json({
        error: 'No se pudieron obtener los partidos o departamentos en este momento.',
      });
    }
  });

  app.get('/api/locations/search', async (req, res) => {
    try {
      const q = cleanQueryString(req.query.q, '', 60);
      const provinceId = cleanQueryString(req.query.provinceId, '', 10);
      const partidoId = cleanQueryString(req.query.partidoId, '', 12);
      const locations = await searchLocalidades({
        query: q,
        provinceId: provinceId || undefined,
        partidoId: partidoId || undefined,
      });
      res.json({ locations });
    } catch (err) {
      if (err instanceof LocationValidationError) {
        res.status(400).json({ error: err.message });
        return;
      }
      console.error('[api/locations/search] Error interno:', err);
      res.status(502).json({
        error: 'No se pudo completar la búsqueda de localidades en este momento.',
      });
    }
  });

  app.get('/api/locations/calles', async (req, res) => {
    try {
      const q = cleanQueryString(req.query.q, '', 60);
      const provinceId = cleanQueryString(req.query.provinceId, '', 10);
      const partidoId = cleanQueryString(req.query.partidoId, '', 12);
      const localidadCensalId = cleanQueryString(
        req.query.localidadCensalId,
        '',
        16
      );
      const calles = await searchCalles({
        query: q,
        provinceId: provinceId || undefined,
        partidoId: partidoId || undefined,
        localidadCensalId: localidadCensalId || undefined,
      });
      res.json({ calles });
    } catch (err) {
      if (err instanceof LocationValidationError) {
        res.status(400).json({ error: err.message });
        return;
      }
      console.error('[api/locations/calles] Error interno:', err);
      res.status(502).json({
        error: 'No se pudo completar la búsqueda de calles en este momento.',
      });
    }
  });

  app.get('/api/locations/reverse', async (req, res) => {
    try {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        res.status(400).json({
          error: 'Coordenadas inválidas. Indicá latitud y longitud numéricas.',
        });
        return;
      }
      if (lat < -56 || lat > -21 || lng < -74 || lng > -53) {
        res.status(400).json({
          error: 'Coordenadas fuera del rango geográfico admitido por la aplicación.',
        });
        return;
      }
      const location = await reverseGeocodeLocation(lat, lng);
      res.json({ location });
    } catch (err) {
      if (err instanceof LocationValidationError) {
        res.status(400).json({ error: err.message });
        return;
      }
      console.error('[api/locations/reverse] Error interno:', err);
      res.status(502).json({
        error: 'No se pudo resolver la ubicación geográfica en este momento.',
      });
    }
  });

  app.get('/api/feed', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === '1';
      const location = parseLocationFromQuery(req.query);
      if (!location) {
        res.status(400).json({
          error:
            'Seleccioná una provincia, municipio y localidad válida para consultar fuentes.',
        });
        return;
      }
      const feed = await getCivicFeed(location, forceRefresh);
      res.setHeader('Cache-Control', 'no-store');
      res.json(feed);
    } catch (err) {
      console.error('[api/feed] Error interno al consultar fuentes:', err);
      res.status(502).json({
        error: 'No se pudo consultar el servicio de fuentes oficiales en este momento.',
      });
    }
  });

  app.post('/api/agent/ask', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const question = cleanQueryString(body.question, '', 240);
      if (question.length < 3) {
        res.status(400).json({
          error: 'Escribí una consulta de al menos 3 caracteres para el asistente.',
        });
        return;
      }

      const rawLoc =
        body.location && typeof body.location === 'object'
          ? (body.location as Record<string, unknown>)
          : {};
      const coords =
        rawLoc.coordinates && typeof rawLoc.coordinates === 'object'
          ? (rawLoc.coordinates as Record<string, unknown>)
          : {};
      const location = parseLocationFromQuery({
        ...rawLoc,
        lat: rawLoc.lat ?? coords.lat,
        lng: rawLoc.lng ?? coords.lng,
      });
      if (!location) {
        res.status(400).json({
          error: 'Ubicación inválida. Seleccioná una localidad válida antes de consultar.',
        });
        return;
      }

      const feed = await getCivicFeed(location, false);
      const agentResponse = await runCivicAgent(question, feed);
      res.setHeader('Cache-Control', 'no-store');
      res.json(agentResponse);
    } catch (err) {
      console.error('[api/agent/ask] Error interno del agente cívico:', err);
      res.status(502).json({
        error: 'No se pudo procesar la consulta en el asistente cívico en este momento.',
      });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint de API no encontrado.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server] Error no controlado:', err);
    if (res.headersSent) return;
    res.status(500).json({
      error: 'Error interno al procesar la solicitud.',
    });
  });

  return app;
}