import type { IncomingMessage, ServerResponse } from 'http';
import { handleImageProxy, readQueryParam } from '../lib/catalogBackend.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const token = readQueryParam(req, 't');
  const rawUrl = readQueryParam(req, 'url');
  await handleImageProxy(req, res, token, rawUrl);
}
