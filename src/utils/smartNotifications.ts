import type { MediaItem } from '../types/media';

export interface SmartNotificationRecord {
  id: string;
  title: string;
  tagline: string;
  itemId: string;
  posterUrl?: string;
  timeLabel: string;
  timestamp: number;
}

export function generateSmartNotification(catalog: MediaItem[]): SmartNotificationRecord | null {
  if (!Array.isArray(catalog) || catalog.length === 0) return null;
  const now = new Date();
  const hour = now.getHours();
  const dayOfWeek = now.getDay(); // 5 = Friday, 6 = Saturday
  const isWeekend = dayOfWeek === 5 || dayOfWeek === 6;

  // Pick an item deterministically based on current hour & day
  const itemIndex = Math.abs(Math.sin((now.getTime() / 3600000) * 17)) * catalog.length;
  const item = catalog[Math.floor(itemIndex) % catalog.length] || catalog[0];

  let tagline = '';
  let timeLabel = '';

  if (hour >= 5 && hour < 12) {
    timeLabel = 'صباحاً';
    tagline = isWeekend
      ? `صباح العطلة المميز! ابدأ نهارك بمشاهدة التحفة الدرامية «${item.title}» مع قهوتك الصباحية.`
      : `صباح النشاط! تابع أحدث حلقات «${item.title}» وتعرف على جديد الأحداث الآن.`;
  } else if (hour >= 12 && hour < 17) {
    timeLabel = 'ظهراً';
    tagline = `استراحة منتصف النهار تحلو مع شاشتي! استمتع بمتابعة «${item.title}» بجودة 4K فائقة.`;
  } else if (hour >= 17 && hour < 22) {
    timeLabel = 'مساءً';
    tagline = isWeekend
      ? `سهرة عطلة نهاية الأسبوع لا تكتمل إلا مع شاشتي! شاهد الحصرية الكبرى في «${item.title}».`
      : `سهرة مسائية ممتعة بانتظارك! لا تفوت أحداث ومفاجآت «${item.title}».`;
  } else {
    timeLabel = 'ليلاً';
    tagline = `عشاق السهر والتشويق! أجواء ليلية غامضة ومحفوفة بالإثارة بانتظارك مع «${item.title}».`;
  }

  return {
    id: `notif-${now.toDateString()}-${hour}`,
    title: `مقترح شاشتي المميز لـ ${item.title}`,
    tagline,
    itemId: item.id,
    posterUrl: item.posterUrl || item.backdropUrl,
    timeLabel,
    timestamp: Date.now(),
  };
}
