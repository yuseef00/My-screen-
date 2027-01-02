import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  ALLOWED_SOURCES,
  applyApiCorsHeaders,
  checkApiRateLimit,
  fetchCustomSourceCatalog,
  fetchSourceCatalog,
  getLiveChannelsDataset,
  getLiveResolvePayload,
  getPlayerResolvePayload,
  getSeriesEpisodesPayload,
  getSourceHealthReport,
  getStoredSourceHealthSummary,
  handleHlsProxy,
  handleImageProxy,
  isAllowedSourceId,
  isValidCustomSourceTemplate,
  runSourcesHealthCheck,
  searchAndScrapeFullSeries,
  validateMirrorHostname,
} from './lib/catalogBackend';
import { toArabicDigits } from './src/utils/catalogLogic';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '256kb' }));

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    next();
  });

  app.use('/api', (req, res, next) => {
    if (applyApiCorsHeaders(req, res)) return;
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/image-proxy', async (req, res) => {
    if (!checkApiRateLimit(req, 'img', 180)) {
      res.status(429).end();
      return;
    }
    const token = typeof req.query.t === 'string' ? req.query.t : '';
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    await handleImageProxy(req, res, token, rawUrl);
  });

  app.get('/api/hls-proxy', async (req, res) => {
    if (!checkApiRateLimit(req, 'hls', 360)) {
      res.status(429).end();
      return;
    }
    const token = typeof req.query.t === 'string' ? req.query.t : '';
    await handleHlsProxy(req, res, token);
  });

  app.get('/api/sources/fetch', async (req, res) => {
    if (!checkApiRateLimit(req, 'sources', 45)) {
      res.status(429).json({
        ok: false,
        usedFallback: true,
        message: 'يرجى الانتظار قليلاً قبل إعادة التحديث.',
        items: [],
      });
      return;
    }
    const rawSource = req.query.source;
    if (!isAllowedSourceId(rawSource)) {
      res.status(400).json({
        ok: false,
        usedFallback: true,
        message: 'تعذّر تحديث المكتبة.',
        items: [],
      });
      return;
    }

    const rawMirror = typeof req.query.mirror === 'string' ? req.query.mirror.trim() : '';
    let mirrorHost: string | null = null;
    if (rawMirror) {
      mirrorHost = validateMirrorHostname(rawMirror);
      if (!mirrorHost) {
        res.status(400).json({
          ok: false,
          usedFallback: true,
          message: 'نطاق المصدر البديل غير صالح.',
          items: [],
        });
        return;
      }
    }

    const config = ALLOWED_SOURCES[rawSource];
    const items = await fetchSourceCatalog(rawSource, { mirrorHost });
    const report = getSourceHealthReport(rawSource);

    if (items.length === 0) {
      res.json({
        source: rawSource,
        sourceLabel: config.label,
        endpointUrl: '',
        ok: false,
        usedFallback: true,
        itemCount: 0,
        message: 'تعذّر التحديث حالياً.',
        fetchedAt: Date.now(),
        items: [],
        ...(report ? { healthStatus: report.status, activeHost: report.activeHost } : {}),
      });
      return;
    }

    res.json({
      source: rawSource,
      sourceLabel: config.label,
      endpointUrl: '',
      ok: true,
      usedFallback: false,
      itemCount: items.length,
      message: `تم التحديث بنجاح (${toArabicDigits(items.length)} عمل).`,
      fetchedAt: Date.now(),
      items,
      ...(report
        ? {
            healthStatus: report.status,
            activeHost: report.activeHost,
            autoAdopted: Boolean(report.autoAdopted),
          }
        : {}),
    });
  });

  app.get('/api/sources/health', async (req, res) => {
    if (!checkApiRateLimit(req, 'sources-health', 20)) {
      res.status(429).json({
        ok: false,
        message: 'يرجى الانتظار قليلاً قبل إعادة الفحص.',
      });
      return;
    }
    const probe = req.query.probe === '1' || req.query.probe === 'true';
    try {
      const summary = probe
        ? await runSourcesHealthCheck(undefined, true)
        : getStoredSourceHealthSummary();
      res.json({
        ok: true,
        ...summary,
      });
    } catch {
      res.status(502).json({
        ok: false,
        message: 'تعذّر فحص حالة المصادر حالياً.',
      });
    }
  });

  app.get('/api/sources/custom-fetch', async (req, res) => {
    if (!checkApiRateLimit(req, 'custom-sources', 25)) {
      res.status(429).json({
        ok: false,
        itemCount: 0,
        items: [],
        message: 'يرجى الانتظار قليلاً قبل إعادة الفحص.',
      });
      return;
    }
    const rawHost = typeof req.query.host === 'string' ? req.query.host : '';
    const validHost = validateMirrorHostname(rawHost);
    if (!validHost) {
      res.status(400).json({
        ok: false,
        itemCount: 0,
        items: [],
        message: 'صيغة النطاق غير صالحة. أدخل نطاقاً فقط مثل example.com.',
      });
      return;
    }
    const rawTpl = typeof req.query.template === 'string' ? req.query.template : 'auto';
    const template = isValidCustomSourceTemplate(rawTpl) ? rawTpl : 'auto';
    const persist = req.query.persist === '1' || req.query.persist === 'true';

    try {
      const result = await fetchCustomSourceCatalog(validHost, template, persist);
      res.json(result);
    } catch {
      res.status(502).json({
        ok: false,
        host: validHost,
        template,
        detectedTemplate: template,
        itemCount: 0,
        items: [],
        message: 'تعذّر الاتصال بهذا النطاق حالياً.',
      });
    }
  });

  app.get('/api/series/episodes', async (req, res) => {
    if (!checkApiRateLimit(req, 'episodes', 60)) {
      res.status(429).json({ ok: false, episodes: [], message: 'يرجى الانتظار قليلاً.' });
      return;
    }
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const rawTitle = typeof req.query.title === 'string' ? req.query.title : '';
    const rawAlts = Array.isArray(req.query.alt)
      ? req.query.alt.filter((v): v is string => typeof v === 'string')
      : typeof req.query.alt === 'string'
        ? [req.query.alt]
        : [];
    const result = await getSeriesEpisodesPayload(rawUrl, rawAlts, rawTitle);
    res.status(result.status).json(result.body);
  });

  app.get('/api/series/search-scrape', async (req, res) => {
    if (!checkApiRateLimit(req, 'series-search-scrape', 16)) {
      res.status(429).json({
        ok: false,
        query: '',
        results: [],
        searchedSources: [],
        message: 'يرجى الانتظار قليلاً قبل البحث مجدداً.',
      });
      return;
    }
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (rawQuery.length < 2 || rawQuery.length > 80) {
      res.status(400).json({
        ok: false,
        query: rawQuery,
        results: [],
        searchedSources: [],
        message: 'يرجى كتابة اسم مسلسل من حرفين إلى ٨٠ حرفاً.',
      });
      return;
    }
    const forceExternalWeb = req.query.external === '1' || req.query.external === 'true';
    try {
      const result = await searchAndScrapeFullSeries(rawQuery, { forceExternalWeb });
      res.json(result);
    } catch {
      res.status(502).json({
        ok: false,
        query: rawQuery,
        results: [],
        searchedSources: [],
        message: 'تعذّر البحث في المصادر حالياً.',
      });
    }
  });

  app.get('/api/player/resolve', async (req, res) => {
    if (!checkApiRateLimit(req, 'player', 60)) {
      res.status(429).json({ ok: false, servers: [], message: 'يرجى الانتظار قليلاً.' });
      return;
    }
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const result = await getPlayerResolvePayload(rawUrl);
    res.status(result.status).json(result.body);
  });

  app.get('/api/live/channels', async (_req, res) => {
    try {
      const dataset = await getLiveChannelsDataset();
      res.json({
        ok: dataset.items.length > 0,
        count: dataset.items.length,
        channels: dataset.items,
        fetchedAt: Date.now(),
        message:
          dataset.items.length > 0
            ? `تم تحميل ${toArabicDigits(dataset.items.length)} قناة مباشرة.`
            : 'القنوات المباشرة غير متاحة مؤقتاً.',
      });
    } catch {
      res.status(502).json({
        ok: false,
        count: 0,
        channels: [],
        message: 'تعذّر تحميل القنوات المباشرة حالياً.',
      });
    }
  });

  app.get('/api/live/resolve', async (req, res) => {
    if (!checkApiRateLimit(req, 'live-resolve', 60)) {
      res.status(429).json({ ok: false, servers: [], message: 'يرجى الانتظار قليلاً.' });
      return;
    }
    const channelId = typeof req.query.id === 'string' ? req.query.id : '';
    const result = await getLiveResolvePayload(channelId);
    res.status(result.status).json(result.body);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Vite 8 injects an active WebSocket connection into /@vite/client even with hmr: false / ws: false,
    // which fails on wss://<host>:24678 behind preview proxies. Replace wsTransport with a connected
    // no-op transport so neither WebSocket errors nor SendBeforeConnectError (from vite-plugin-pwa) occur.
    app.get('/@vite/client', async (req, res, next) => {
      try {
        const result = await vite.transformRequest(req.originalUrl);
        if (!result) return next();
        const target =
          'let wsTransport = createWebSocketModuleRunnerTransport({\n\t\tcreateConnection: () => new WebSocket(`${socketProtocol}://${socketHost}?token=${wsToken}`, "vite-hmr"),\n\t\tpingInterval: hmrTimeout\n\t});';
        const noopTransport =
          'const wsTransport = { async connect() {}, async disconnect() {}, send() {} };';
        const code = result.code.replace(target, noopTransport);
        res.status(200).type('application/javascript').set('Cache-Control', 'no-cache').send(code);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Shashty server listening on http://localhost:${port}`);
    setTimeout(() => {
      void getLiveChannelsDataset().catch(() => {});
    }, 800);
  });
}

startServer();
