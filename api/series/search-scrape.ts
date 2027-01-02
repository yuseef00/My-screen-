import type { IncomingMessage, ServerResponse } from 'http';
import {
  applyApiCorsHeaders,
  checkApiRateLimit,
  readQueryParam,
  searchAndScrapeFullSeries,
  sendJson,
} from '../../lib/catalogBackend.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;
  if (!checkApiRateLimit(req, 'series-search-scrape', 16)) {
    sendJson(res, 429, {
      ok: false,
      query: '',
      results: [],
      searchedSources: [],
      message: 'يرجى الانتظار قليلاً قبل البحث مجدداً.',
    });
    return;
  }

  const rawQuery = readQueryParam(req, 'q').trim();
  if (rawQuery.length < 2 || rawQuery.length > 80) {
    sendJson(res, 400, {
      ok: false,
      query: rawQuery,
      results: [],
      searchedSources: [],
      message: 'يرجى كتابة اسم مسلسل من حرفين إلى ٨٠ حرفاً.',
    });
    return;
  }

  const extParam = readQueryParam(req, 'external').trim();
  const forceExternalWeb = extParam === '1' || extParam === 'true';

  try {
    const result = await searchAndScrapeFullSeries(rawQuery, { forceExternalWeb });
    sendJson(res, 200, result);
  } catch {
    sendJson(res, 502, {
      ok: false,
      query: rawQuery,
      results: [],
      searchedSources: [],
      message: 'تعذّر البحث في المصادر حالياً.',
    });
  }
}
