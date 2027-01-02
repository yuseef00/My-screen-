import type { IncomingMessage, ServerResponse } from 'http';
import {
  applyApiCorsHeaders,
  checkApiRateLimit,
  getStoredSourceHealthSummary,
  readQueryParam,
  runSourcesHealthCheck,
  sendJson,
} from '../../lib/catalogBackend.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;
  if (!checkApiRateLimit(req, 'sources-health', 20)) {
    sendJson(res, 429, {
      ok: false,
      message: 'يرجى الانتظار قليلاً قبل إعادة الفحص.',
    });
    return;
  }

  const probeRaw = readQueryParam(req, 'probe');
  const probe = probeRaw === '1' || probeRaw === 'true';

  try {
    const summary = probe
      ? await runSourcesHealthCheck(undefined, true)
      : getStoredSourceHealthSummary();
    sendJson(res, 200, {
      ok: true,
      ...summary,
    });
  } catch {
    sendJson(res, 502, {
      ok: false,
      message: 'تعذّر فحص حالة المصادر حالياً.',
    });
  }
}
