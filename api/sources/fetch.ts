import type { IncomingMessage, ServerResponse } from 'http';
import {
  ALLOWED_SOURCES,
  applyApiCorsHeaders,
  checkApiRateLimit,
  fetchSourceCatalog,
  getSourceHealthReport,
  isAllowedSourceId,
  readQueryParam,
  sendJson,
  toArabicDigits,
  validateMirrorHostname,
} from '../../lib/catalogBackend.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;
  if (!checkApiRateLimit(req, 'sources', 45)) {
    sendJson(res, 429, {
      ok: false,
      usedFallback: true,
      message: 'يرجى الانتظار قليلاً قبل إعادة التحديث.',
      items: [],
    });
    return;
  }

  const rawSource = readQueryParam(req, 'source');
  if (!isAllowedSourceId(rawSource)) {
    sendJson(res, 400, {
      ok: false,
      usedFallback: true,
      message: 'تعذّر تحديث المكتبة.',
      items: [],
    });
    return;
  }

  const rawMirror = readQueryParam(req, 'mirror').trim();
  let mirrorHost: string | null = null;
  if (rawMirror) {
    mirrorHost = validateMirrorHostname(rawMirror);
    if (!mirrorHost) {
      sendJson(res, 400, {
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
    sendJson(res, 200, {
      source: rawSource,
      sourceLabel: config.label,
      endpointUrl: '',
      ok: false,
      usedFallback: true,
      itemCount: 0,
      message: 'تعذّر التحديث حالياً.',
      fetchedAt: Date.now(),
      items: [],
      ...(report ? { healthStatus: report.status } : {}),
    });
    return;
  }

  sendJson(res, 200, {
    source: rawSource,
    sourceLabel: config.label,
    endpointUrl: '',
    ok: true,
    usedFallback: false,
    itemCount: items.length,
    message: `تم التحديث بنجاح (${toArabicDigits(items.length)} عمل).`,
    fetchedAt: Date.now(),
    items,
    ...(report ? { healthStatus: report.status } : {}),
  });
}
