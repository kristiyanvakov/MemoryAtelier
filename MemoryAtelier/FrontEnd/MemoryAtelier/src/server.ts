import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import compression from 'compression';
import express from 'express';
import { join } from 'node:path';
import { environment } from './environments/environment';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const angularApp = new AngularNodeAppEngine();

// Gzip/Brotli компресия на SSR HTML-а (може да е 1MB+ при много продукти) и на статичните файлове.
app.use(compression());

// Backend-ът сервира /sitemap.xml на своя корен (виж SitemapController).
// Reverse proxy-то пред memoryatelier.bg рутира всичко към този Angular SSR
// сървър, така че проксираме заявката към backend-а тук вместо да разчитаме
// на инфра-ниво рутиране на /sitemap.xml.
const backendOrigin = environment.apiUrl.replace(/\/api\/?$/, '');

app.get('/sitemap.xml', async (req, res) => {
  try {
    const upstream = await fetch(`${backendOrigin}/sitemap.xml`);
    if (!upstream.ok) {
      res.status(upstream.status).end();
      return;
    }
    const xml = await upstream.text();
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400');
    res.type('application/xml').send(xml);
  } catch (err) {
    console.error('Failed to fetch /sitemap.xml from backend', err);
    res.status(502).end();
  }
});

/**
 * Serve static files from /browser
 */
// Файловете с хеш в името (main-ABC12345.js, chunk-*.js, styles-*.css) и шрифтовете в /fonts
// никога не се променят под същото име — кешират се за година. Всичко останало (robots.txt, llms.txt,
// favicon, лого) има непроменливо име, затова се ревалидира на час, иначе промените няма да стигат до хората.
const FINGERPRINTED = /-[A-Z0-9]{8}\.(js|css|woff2?|png|jpe?g|webp|svg)$/;

app.use(
  express.static(browserDistFolder, {
    index: false,
    redirect: false,
    etag: true,
    setHeaders(res, filePath) {
      const normalized = filePath.replace(/\\/g, '/');
      if (FINGERPRINTED.test(normalized) || normalized.includes('/fonts/') || normalized.includes('/media/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
      }
    },
  }),
);

// Страници, които зависят от потребителя или са само клиентски — не се кешират от браузъра/CDN.
const PRIVATE_PREFIXES = [
  '/admin', '/cart', '/checkout', '/profile', '/favourites',
  '/sign-in', '/signup', '/forgot-password', '/reset-password',
];

function cacheControlForPage(rawPath: string): string {
  const path = rawPath.replace(/^\/en(?=\/|$)/, '') || '/';
  if (PRIVATE_PREFIXES.some((p) => path === p || path.startsWith(p + '/'))) {
    return 'private, no-store';
  }
  // Продуктовите страници се рендират на всяка заявка (цена/наличност) — кратък CDN кеш.
  if (path.startsWith('/product/')) {
    return 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
  }
  return 'public, max-age=0, s-maxage=300, stale-while-revalidate=600';
}

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  res.setHeader('Cache-Control', cacheControlForPage(req.path));
  res.vary('Accept-Encoding');
  angularApp
    .handle(req)
    .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
    .catch(next);
});

/**
 * Непозната страница: няма prerender-нат HTML за нея, затова вместо Express "Cannot GET"
 * връщаме клиентската обвивка със статус 404 — Angular router-ът я хваща с NotFound компонента.
 */
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
  res.status(404).sendFile(join(browserDistFolder, 'index.csr.html'), (err) => {
    if (err) {
      next(err);
    }
  });
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
