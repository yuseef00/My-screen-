import type { IncomingMessage, ServerResponse } from 'http';
import {
  applyApiCorsHeaders,
  getLiveResolvePayload,
  readQueryParam,
  sendJson,
} from '../../lib/catalogBackend.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;

  const channelId = readQueryParam(req, 'id');
  const result = await getLiveResolvePayload(channelId);
  sendJson(res, result.status, result.body);
}
