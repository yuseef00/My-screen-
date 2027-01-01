import type { IncomingMessage, ServerResponse } from 'http';
import {
  applyApiCorsHeaders,
  getLiveChannelsDataset,
  sendJson,
} from '../../lib/catalogBackend';
import { toArabicDigits } from '../../src/utils/catalogLogic';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;

  try {
    const dataset = await getLiveChannelsDataset();
    sendJson(res, 200, {
      ok: dataset.items.length > 0,
      count: dataset.items.length,
      channels: dataset.items,
      fetchedAt: Date.now(),
      message:
        dataset.items.length > 0
          ? `تم تحميل ${toArabicDigits(dataset.items.length)} قناة مباشرة.`
          : 'القنوات المباشرة غير متاحة مؤقتاً.',
    });
  } catch {
    sendJson(res, 502, {
      ok: false,
      count: 0,
      channels: [],
      message: 'تعذّر تحميل القنوات المباشرة حالياً.',
    });
  }
}
