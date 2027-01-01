import type { IncomingMessage, ServerResponse } from 'http';
import {
  applyApiCorsHeaders,
  getPlayerResolvePayload,
  readQueryParam,
  sendJson,
} from '../../lib/catalogBackend.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;

  const rawUrl = readQueryParam(req, 'url');
  const result = await getPlayerResolvePayload(rawUrl);
  sendJson(res, result.status, result.body);
}
