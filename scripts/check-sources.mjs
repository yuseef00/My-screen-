import fs from 'node:fs/promises';
import path from 'node:path';
import {
  fetchSourceCatalog,
  getStoredSourceHealthSummary,
  inspectAndRepairIncompleteSeries,
} from '../lib/catalogBackend.ts';
import { SOURCE_IDS } from '../lib/adapters/index.ts';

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
  const skipEpisodeRepair = process.argv.includes('--skip-episodes');

  const catalogBatches = await Promise.all(
    SOURCE_IDS.map((id) => fetchSourceCatalog(id, { forceRefresh: true, allowAutoAdopt: true }))
  );
  const allItems = catalogBatches.flat();

  const incompleteSeries = skipEpisodeRepair
    ? []
    : await inspectAndRepairIncompleteSeries(allItems, 12);

  const summary = getStoredSourceHealthSummary(incompleteSeries);
  await fs.writeFile(outputPath, JSON.stringify(summary, null, 2), 'utf8');

  console.log('=== تقرير فحص مصادر شاشتي ===');
  console.log(`التاريخ: ${new Date(summary.checkedAt).toISOString()}`);
  console.log(
    `سليم: ${summary.healthyCount} | تراجع: ${summary.degradedCount} | تغيّر: ${summary.changedCount} | محظور: ${summary.blockedCount} | غير متصل: ${summary.offlineCount}`
  );

  if (summary.autoAdoptedMirrors && Object.keys(summary.autoAdoptedMirrors).length > 0) {
    console.log('');
    console.log('نطاقات تم اعتمادها تلقائياً:');
    for (const [src, host] of Object.entries(summary.autoAdoptedMirrors)) {
      console.log(`  ✓ ${src} -> ${host}`);
    }
  }

  console.log('');
  for (const r of summary.reports) {
    const label = STATUS_LABELS[r.status] || r.status;
    const posterPct = Math.round(r.posterCoverage * 100);
    const adoptedFlag = r.autoAdopted ? ' [اعتماد تلقائي]' : '';
    console.log(
      `- [${label}] ${r.source} (${r.activeHost})${adoptedFlag}: ${r.itemCount} عمل | أغلفة ${posterPct}% | أقسام ${r.feedsOk}/${r.feedsTotal} | ${r.latencyMs}ms`
    );
    if (r.detectedRedirectHost && r.detectedRedirectHost !== r.activeHost) {
      console.log(`  -> نطاق التحويل المكتشف: ${r.detectedRedirectHost}`);
    }
    for (const msg of r.changes) {
      console.log(`  ! ${msg}`);
    }
  }

  if (incompleteSeries.length > 0) {
    console.log('');
    console.log(`=== فحص المسلسلات قليلة الحلقات (${incompleteSeries.length}) ===`);
    for (const s of incompleteSeries) {
      const statusTag = s.repaired
        ? `تم الإكمال: ${s.loadedEpisodes} -> ${s.repairedEpisodes}`
        : `حلقات متوفرة: ${s.repairedEpisodes ?? s.loadedEpisodes}`;
      const matchedInfo =
        s.matchedSources && s.matchedSources.length > 0
          ? ` | المصادر: ${s.matchedSources.join(', ')}`
          : '';
      console.log(`- [${s.source}] ${s.title}: ${statusTag}${matchedInfo}`);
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
    if (incompleteSeries.length > 0) {
      lines.push(
        '',
        '### فحص المسلسلات قليلة الحلقات',
        '',
        '| المسلسل | المصدر | قبل الفحص | بعد الفحص | الحالة |',
        '| --- | --- | ---: | ---: | --- |',
        ...incompleteSeries.map(
          (s) =>
            `| ${s.title} | \`${s.source}\` | ${s.loadedEpisodes} | ${s.repairedEpisodes ?? s.loadedEpisodes} | ${s.repaired ? 'تم الإكمال' : 'فحص مكتمل'} |`
        )
      );
    }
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
