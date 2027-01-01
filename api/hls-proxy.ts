import type { IncomingMessage, ServerResponse } from 'http';
import { handleHlsProxy, readQueryParam } from '../lib/catalogBackend.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const token = readQueryParam(req, 't');
  await handleHlsProxy(req, res, token);
}
