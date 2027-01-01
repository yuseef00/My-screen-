import type { IncomingMessage, ServerResponse } from 'http';
import {
  ALLOWED_SOURCES,
  applyApiCorsHeaders,
  fetchSourceCatalog,
  isAllowedSourceId,
  readQueryParam,
  sendJson,
} from '../../lib/catalogBackend';
import { toArabicDigits } from '../../src/utils/catalogLogic';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;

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

  const config = ALLOWED_SOURCES[rawSource];
  const items = await fetchSourceCatalog(rawSource);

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
  });
}
