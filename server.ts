import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServerApp } from './server/app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export { createServerApp };

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';
  const configuredProxyHops = Number(
    process.env.TRUST_PROXY_HOPS ?? (isProd ? 1 : 0)
  );
  const trustProxyHops =
    Number.isInteger(configuredProxyHops) && configuredProxyHops > 0
      ? configuredProxyHops
      : false;
  const app = createServerApp({ trustProxyHops });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build no encontrado');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Alerta en tu Barrio server running on http://0.0.0.0:${port}`);
  });
}

const isMainEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainEntry) {
  startServer();
}
