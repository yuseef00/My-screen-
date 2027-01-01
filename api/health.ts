import type { IncomingMessage, ServerResponse } from 'http';
import { applyApiCorsHeaders, sendJson } from '../lib/catalogBackend.js';

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  if (applyApiCorsHeaders(req, res)) return;
  sendJson(res, 200, { ok: true });
}
