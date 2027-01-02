import type { IncomingMessage, ServerResponse } from 'http';
import {
  applyApiCorsHeaders,
  fetchCustomSourceCatalog,
  isValidCustomSourceTemplate,
  readQueryParam,
  sendJson,
  validateMirrorHostname,
} from '../../lib/catalogBackend.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;

  const rawHost = readQueryParam(req, 'host');
  const validHost = validateMirrorHostname(rawHost);
  if (!validHost) {
    sendJson(res, 400, {
      ok: false,
      itemCount: 0,
      items: [],
      message: 'صيغة النطاق غير صالحة. أدخل نطاقاً فقط مثل example.com.',
    });
    return;
  }

  const rawTemplate = readQueryParam(req, 'template');
  const template = isValidCustomSourceTemplate(rawTemplate) ? rawTemplate : 'auto';
  const persist = readQueryParam(req, 'persist') === '1';

  const result = await fetchCustomSourceCatalog(validHost, template, persist);
  sendJson(res, result.ok ? 200 : 200, result);
}
