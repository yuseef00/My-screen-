import type { IncomingMessage, ServerResponse } from 'http';
import {
  applyApiCorsHeaders,
  getSeriesEpisodesPayload,
  readQueryParam,
  readQueryParams,
  sendJson,
} from '../../lib/catalogBackend.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;

  const rawUrl = readQueryParam(req, 'url');
  const rawTitle = readQueryParam(req, 'title');
  const altUrls = readQueryParams(req, 'alt');
  const result = await getSeriesEpisodesPayload(rawUrl, altUrls, rawTitle);
  sendJson(res, result.status, result.body);
}
