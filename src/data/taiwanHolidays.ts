export interface TaiwanHolidayInfo {
  short: string; // Tiny 2-char label shown on calendar cell (e.g. '元旦', '除夕', '行憲')
  name: string;  // Full official name shown in day detail card
  isMakeup?: boolean;
}

/**
 * Official Taiwan National Holidays (行政院人事行政總處 2025-2028)
 * Includes statutory holidays enacted in 2025-2026 (小年夜, 全國勞動節, 教師節, 光復節, 行憲紀念日)
 * and official make-up holiday dates (補假).
 */
const HOLIDAY_MAP: Record<string, TaiwanHolidayInfo> = {
  // 2025
  '2025-01-01': { short: '元旦', name: '開國紀念日（元旦）' },
  '2025-01-28': { short: '除夕', name: '農曆除夕' },
  '2025-01-29': { short: '初一', name: '春節（初一）' },
  '2025-01-30': { short: '初二', name: '春節（初二）' },
  '2025-01-31': { short: '初三', name: '春節（初三）' },
  '2025-02-28': { short: '228', name: '和平紀念日' },
  '2025-04-04': { short: '兒童', name: '兒童節／清明節' },
  '2025-05-01': { short: '勞動', name: '勞動節' },
  '2025-05-31': { short: '端午', name: '端午節' },
  '2025-09-28': { short: '教師', name: '孔子誕辰紀念日（教師節）' },
  '2025-09-29': { short: '補假', name: '教師節補假', isMakeup: true },
  '2025-10-06': { short: '中秋', name: '中秋節' },
  '2025-10-10': { short: '國慶', name: '國慶日' },
  '2025-10-24': { short: '補假', name: '光復節補假', isMakeup: true },
  '2025-10-25': { short: '光復', name: '臺灣光復紀念日' },
  '2025-12-25': { short: '行憲', name: '行憲紀念日' },

  // 2026 (民國 115 年)
  '2026-01-01': { short: '元旦', name: '開國紀念日（元旦）' },
  '2026-02-15': { short: '小年', name: '小年夜' },
  '2026-02-16': { short: '除夕', name: '農曆除夕' },
  '2026-02-17': { short: '初一', name: '春節（初一）' },
  '2026-02-18': { short: '初二', name: '春節（初二）' },
  '2026-02-19': { short: '初三', name: '春節（初三）' },
  '2026-02-20': { short: '補假', name: '小年夜補假', isMakeup: true },
  '2026-02-27': { short: '補假', name: '和平紀念日補假', isMakeup: true },
  '2026-02-28': { short: '228', name: '和平紀念日' },
  '2026-04-03': { short: '補假', name: '兒童節補假', isMakeup: true },
  '2026-04-04': { short: '兒童', name: '兒童節' },
  '2026-04-05': { short: '清明', name: '清明節' },
  '2026-04-06': { short: '補假', name: '清明節補假', isMakeup: true },
  '2026-05-01': { short: '勞動', name: '勞動節' },
  '2026-06-19': { short: '端午', name: '端午節' },
  '2026-09-25': { short: '中秋', name: '中秋節' },
  '2026-09-28': { short: '教師', name: '孔子誕辰紀念日（教師節）' },
  '2026-10-09': { short: '補假', name: '國慶日補假', isMakeup: true },
  '2026-10-10': { short: '國慶', name: '國慶日' },
  '2026-10-25': { short: '光復', name: '臺灣光復紀念日' },
  '2026-10-26': { short: '補假', name: '光復節補假', isMakeup: true },
  '2026-12-25': { short: '行憲', name: '行憲紀念日' },

  // 2027 (民國 116 年)
  '2027-01-01': { short: '元旦', name: '開國紀念日（元旦）' },
  '2027-02-04': { short: '小年', name: '小年夜' },
  '2027-02-05': { short: '除夕', name: '農曆除夕' },
  '2027-02-06': { short: '初一', name: '春節（初一）' },
  '2027-02-07': { short: '初二', name: '春節（初二）' },
  '2027-02-08': { short: '初三', name: '春節（初三）' },
  '2027-02-09': { short: '補假', name: '春節補假', isMakeup: true },
  '2027-02-10': { short: '補假', name: '春節補假', isMakeup: true },
  '2027-02-28': { short: '228', name: '和平紀念日' },
  '2027-03-01': { short: '補假', name: '和平紀念日補假', isMakeup: true },
  '2027-04-04': { short: '兒童', name: '兒童節' },
  '2027-04-05': { short: '清明', name: '清明節' },
  '2027-04-06': { short: '補假', name: '兒童節補假', isMakeup: true },
  '2027-04-30': { short: '補假', name: '勞動節補假', isMakeup: true },
  '2027-05-01': { short: '勞動', name: '勞動節' },
  '2027-06-09': { short: '端午', name: '端午節' },
  '2027-09-15': { short: '中秋', name: '中秋節' },
  '2027-09-28': { short: '教師', name: '孔子誕辰紀念日（教師節）' },
  '2027-10-10': { short: '國慶', name: '國慶日' },
  '2027-10-11': { short: '補假', name: '國慶日補假', isMakeup: true },
  '2027-10-25': { short: '光復', name: '臺灣光復紀念日' },
  '2027-12-24': { short: '補假', name: '行憲紀念日補假', isMakeup: true },
  '2027-12-25': { short: '行憲', name: '行憲紀念日' },
  '2027-12-31': { short: '補假', name: '元旦補假', isMakeup: true },

  // 2028
  '2028-01-01': { short: '元旦', name: '開國紀念日（元旦）' },
};

const FIXED_FALLBACK: Record<string, TaiwanHolidayInfo> = {
  '01-01': { short: '元旦', name: '開國紀念日（元旦）' },
  '02-28': { short: '228', name: '和平紀念日' },
  '04-04': { short: '兒童', name: '兒童節' },
  '05-01': { short: '勞動', name: '勞動節' },
  '09-28': { short: '教師', name: '教師節' },
  '10-10': { short: '國慶', name: '國慶日' },
  '10-25': { short: '光復', name: '臺灣光復紀念日' },
  '12-25': { short: '行憲', name: '行憲紀念日' },
};

export function getTaiwanHoliday(ymd: string): TaiwanHolidayInfo | undefined {
  if (HOLIDAY_MAP[ymd]) return HOLIDAY_MAP[ymd];
  const year = Number(ymd.slice(0, 4));
  if (year < 2025 || year > 2027) {
    return FIXED_FALLBACK[ymd.slice(5)];
  }
  return undefined;
}
