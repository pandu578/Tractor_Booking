import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { connectDatabase, disconnectDatabase } from './server/db.ts';
import { getStorageMode } from './server/localStore.ts';
import { seedFromEnvironment } from './server/seed.ts';
import { authRouter } from './server/routes/auth.ts';
import { publicRouter } from './server/routes/public.ts';
import { driverRouter } from './server/routes/driver.ts';
import { ownerRouter } from './server/routes/owner.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  let dbReadyError: Error | null = null;
  const dbReadyPromise = connectDatabase()
    .then(() => seedFromEnvironment())
    .catch((err) => {
      dbReadyError = err instanceof Error ? err : new Error(String(err));
      console.error('Database initialization error:', dbReadyError);
    });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'Vijay Tractor Service',
      storage: getStorageMode(),
    });
  });

  const ensureReady: express.RequestHandler = async (_req, res, next) => {
    await dbReadyPromise;
    if (dbReadyError) {
      res.status(503).json({ error: 'Service database is initializing. Please retry shortly.' });
      return;
    }
    next();
  };

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.use('/api/auth', ensureReady, authRouter);
  app.use('/api/public', ensureReady, publicRouter);
  app.use('/api/driver', ensureReady, driverRouter);
  app.use('/api/owner', ensureReady, ownerRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.get('/sitemap.xml', (req, res) => {
    const rawBase =
      process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
    const baseUrl = rawBase.replace(/\/+$/, '');
    const today = new Date().toISOString().slice(0, 10);
    const urls = [
      { path: '/', priority: '1.0', changefreq: 'weekly' },
      { path: '/status', priority: '0.8', changefreq: 'daily' },
      { path: '/customer-care', priority: '0.8', changefreq: 'monthly' },
    ];
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls.map(
        (u) =>
          `  <url><loc>${baseUrl}${u.path}</loc><lastmod>${today}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`
      ),
      '</urlset>',
    ].join('\n');
    res.type('application/xml').send(xml);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vijay Tractor Service server listening on http://localhost:${PORT}`);
  });

  await dbReadyPromise;

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down Vijay Tractor Service cleanly...`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(async () => {
      await disconnectDatabase();
      process.exit(0);
    }, 3000).unref();
  };

  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start Vijay Tractor Service server:', err);
  process.exit(1);
});
