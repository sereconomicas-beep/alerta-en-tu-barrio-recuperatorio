import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createServerApp } from '../server/app.ts';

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

  it('validates /api/feed and /api/locations/reverse inputs safely', async () => {
    const app = createServerApp({ enableRateLimit: false });

    const feedRes = await request(app).get('/api/feed');
    expect(feedRes.status).toBe(400);
    expect(feedRes.body.error).toBeTypeOf('string');

    const revRes = await request(app).get('/api/locations/reverse?lat=abc&lng=-58.5');
    expect(revRes.status).toBe(400);
    expect(revRes.body.error).toContain('Coordenadas inválidas');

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
});
