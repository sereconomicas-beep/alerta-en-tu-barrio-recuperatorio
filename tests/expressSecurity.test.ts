import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../server/app.ts';
import * as locations from '../server/locations.ts';
import * as sources from '../server/sources.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Express API security, validation and error handling', () => {
  it('sets Helmet security headers and responds on /api/health', async () => {
    const app = createServerApp({ enableRateLimit: false });
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe(
      'strict-origin-when-cross-origin'
    );
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['cross-origin-opener-policy']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain('wms.ign.gob.ar');
    expect(res.headers['content-security-policy']).toContain(
      'tile.openstreetmap.org'
    );
    expect(res.headers['content-security-policy']).toContain(
      'servicios.usig.buenosaires.gob.ar'
    );
    expect(res.headers['content-security-policy']).not.toContain(
      'upgrade-insecure-requests'
    );
    expect(res.headers['x-frame-options']).toBeUndefined();
  });

  it('does not trust forwarded client IP headers unless proxy hops are configured', () => {
    expect(
      createServerApp({ enableRateLimit: false }).get('trust proxy')
    ).toBe(false);
    expect(
      createServerApp({
        enableRateLimit: false,
        trustProxyHops: 1,
      }).get('trust proxy')
    ).toBe(1);
  });

  it('validates /api/feed and /api/locations/reverse inputs safely', async () => {
    const app = createServerApp({ enableRateLimit: false });

    const feedRes = await request(app).get('/api/feed');
    expect(feedRes.status).toBe(400);
    expect(feedRes.body.error).toBeTypeOf('string');

    const revRes = await request(app).get('/api/locations/reverse?lat=abc&lng=-58.5');
    expect(revRes.status).toBe(400);
    expect(revRes.body.error).toContain('Coordenadas inválidas');

    const outOfRangeRes = await request(app).get(
      '/api/locations/reverse?lat=40.7&lng=-74'
    );
    expect(outOfRangeRes.status).toBe(400);
    expect(outOfRangeRes.body.error).toContain(
      'fuera del rango geográfico admitido'
    );

    const notFoundRes = await request(app).get('/api/does-not-exist');
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body.error).toBeTypeOf('string');
  });

  it('enforces API rate limit and exposes standard RateLimit headers', async () => {
    const app = createServerApp({
      enableRateLimit: true,
      apiRateLimitMax: 2,
      apiRateLimitWindowMs: 60_000,
    });

    const first = await request(app).get('/api/health');
    expect(first.status).toBe(200);
    expect(first.headers['ratelimit']).toBeDefined();

    const second = await request(app).get('/api/health');
    expect(second.status).toBe(200);

    const third = await request(app).get('/api/health');
    expect(third.status).toBe(429);
    expect(third.body.error).toContain('Demasiadas consultas');
  });

  it('SEC-02: distinguishes user validation errors (400) from upstream failures (502) without leaking internal details', async () => {
    const app = createServerApp({ enableRateLimit: false });

    // 1. User input validation error -> 400 with controlled message
    const invalidPartidoRes = await request(app).get(
      '/api/locations/partidos?provinceId=INVALID_ID'
    );
    expect(invalidPartidoRes.status).toBe(400);
    expect(invalidPartidoRes.body.error).toContain('Código de provincia inválido');

    // 2. Upstream Georef failure -> 502 without leaking internal network error details
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(locations, 'getProvinces').mockRejectedValueOnce(
      new Error('connect ECONNREFUSED 10.24.19.8:443 internal-georef-node')
    );

    const upstreamFailRes = await request(app).get('/api/locations/provinces');
    expect(upstreamFailRes.status).toBe(502);
    expect(upstreamFailRes.body.error).toBe(
      'No se pudieron obtener las provincias en este momento.'
    );
    expect(upstreamFailRes.body.detail).toBeUndefined();
    expect(JSON.stringify(upstreamFailRes.body)).not.toContain('ECONNREFUSED');
    expect(JSON.stringify(upstreamFailRes.body)).not.toContain('10.24.19.8');
    expect(consoleSpy).toHaveBeenCalled();

    // 3. /api/feed internal failure -> 502 without leaking stack or internal detail field
    vi.spyOn(sources, 'getCivicFeed').mockRejectedValueOnce(
      new Error('SQLITE_CANTOPEN: /var/private/cache.db')
    );

    const feedFailRes = await request(app).get(
      '/api/feed?localidadName=Tigre&partidoName=Tigre&provinceId=06&provinceName=Buenos%20Aires&lat=-34.42&lng=-58.57'
    );
    expect(feedFailRes.status).toBe(502);
    expect(feedFailRes.body.detail).toBeUndefined();
    expect(JSON.stringify(feedFailRes.body)).not.toContain('SQLITE_CANTOPEN');
    expect(JSON.stringify(feedFailRes.body)).not.toContain('/var/private');
  });
});