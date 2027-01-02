import fs from 'node:fs/promises';
import path from 'node:path';
import { runSourcesHealthCheck } from '../lib/catalogBackend.ts';

const STATUS_LABELS = {
  healthy: 'سليم',
  degraded: 'تراجع',
  changed: 'تغيّر بالبنية',
  blocked: 'محظور مؤقتاً',
  offline: 'غير متصل',
};

async function main() {
  const outArg = process.argv.find((a) => a.startsWith('--out='));
  const outputPath = path.resolve(
    process.cwd(),
    outArg ? outArg.slice('--out='.length) : 'sources-health.json'
  );
  const strictExit = process.argv.includes('--strict');

  const summary = await runSourcesHealthCheck(undefined, true);
  await fs.writeFile(outputPath, JSON.stringify(summary, null, 2), 'utf8');

  console.log('=== تقرير فحص مصادر شاشتي ===');
  console.log(`التاريخ: ${new Date(summary.checkedAt).toISOString()}`);
  console.log(
    `سليم: ${summary.healthyCount} | تراجع: ${summary.degradedCount} | تغيّر: ${summary.changedCount} | محظور: ${summary.blockedCount} | غير متصل: ${summary.offlineCount}`
  );
  console.log('');

  for (const r of summary.reports) {
    const label = STATUS_LABELS[r.status] || r.status;
    const posterPct = Math.round(r.posterCoverage * 100);
    console.log(
      `- [${label}] ${r.source} (${r.activeHost}): ${r.itemCount} عمل | أغلفة ${posterPct}% | أقسام ${r.feedsOk}/${r.feedsTotal} | ${r.latencyMs}ms`
    );
    if (r.detectedRedirectHost) {
      console.log(`  -> نطاق التحويل المكتشف: ${r.detectedRedirectHost}`);
    }
    for (const msg of r.changes) {
      console.log(`  ! ${msg}`);
    }
  }

  console.log('');
  console.log(`تم حفظ التقرير في: ${outputPath}`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      '## تقرير مراقبة مصادر شاشتي',
      '',
      '| المصدر | النطاق الفعّال | الحالة | الأعمال | الأغلفة | ملاحظات |',
      '| --- | --- | --- | ---: | ---: | --- |',
      ...summary.reports.map((r) => {
        const notes = r.changes.length > 0 ? r.changes.join(' — ') : 'يعمل بشكل طبيعي';
        return `| \`${r.source}\` | \`${r.activeHost}\` | ${STATUS_LABELS[r.status] || r.status} | ${r.itemCount} | ${Math.round(r.posterCoverage * 100)}% | ${notes} |`;
      }),
    ];
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`, 'utf8');
  }

  if (strictExit && summary.hasAnyDrift) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('فشل تشغيل فحص المصادر:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
