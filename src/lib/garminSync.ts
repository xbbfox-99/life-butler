import type { FitnessLog } from '../types/butler';

export interface GarminActivityItem {
  activityId: string;
  activityName: string;
  typeKey: string;
  parentTypeId?: number | null;
  startTimeLocal: string;
  workoutDate: string; // YYYY-MM-DD
  durationSec: number;
  distanceMeters: number;
  calories: number;
  averageHR: number | null;
  maxHR: number | null;
  averageSpeed: number | null;
  elevationGain: number | null;
}

export interface GarminHealthResult {
  ok: boolean;
  configured: boolean;
  pinProtected: boolean;
  pinVerified: boolean;
  message: string;
}

export interface GarminSyncFetchResult {
  logs: FitnessLog[];
  totalFetched: number;
  skippedStrength: number;
  syncedAt: string;
}

const STRENGTH_TYPE_KEYS = new Set([
  'strength_training',
  'weight_training',
  'functional_strength_training',
  'crossfit',
]);

export function normalizeWorkerBaseUrl(raw: string): string {
  let clean = raw.trim();
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) {
    clean = `https://${clean}`;
  }
  clean = clean.replace(/\/+(activities|health)\/?$/i, '');
  clean = clean.replace(/\/+$/, '');
  return clean;
}

export function mapGarminTypeToSport(typeKey: string, activityName: string): string {
  const key = (typeKey || '').toLowerCase();
  const name = (activityName || '').toLowerCase();

  if (key.includes('treadmill') || name.includes('跑步機') || name.includes('treadmill')) {
    return '跑步機／滑步機';
  }
  if (key.includes('running') || key === 'ultra_run' || key.includes('run')) {
    return '跑步';
  }
  if (key.includes('walking') || key === 'walk') {
    return '快走／健走';
  }
  if (key.includes('indoor_cycling') || key.includes('spin') || key.includes('virtual_ride')) {
    return '飛輪';
  }
  if (key.includes('cycling') || key.includes('biking') || key.includes('bike')) {
    return '單車';
  }
  if (key.includes('swimming') || key.includes('swim')) {
    return '游泳';
  }
  if (key.includes('badminton') || name.includes('羽球') || name.includes('羽毛球')) {
    return '羽球';
  }
  if (key.includes('basketball') || name.includes('籃球')) {
    return '籃球';
  }
  if (key.includes('jump_rope') || name.includes('跳繩')) {
    return '跳繩';
  }
  if (key.includes('hiking') || key.includes('mountaineering') || key.includes('trail')) {
    return '登山健行';
  }
  if (
    key.includes('elliptical') ||
    key.includes('stair') ||
    key.includes('floor_climbing') ||
    key.includes('stepper')
  ) {
    return '跑步機／滑步機';
  }
  if (key.includes('rowing') || key.includes('row')) {
    return '划船機';
  }
  if (
    key.includes('hiit') ||
    key.includes('cardio') ||
    key.includes('boxing') ||
    key.includes('martial') ||
    key.includes('aerobics')
  ) {
    return 'HIIT／拳擊有氧';
  }
  if (key.includes('tennis') && !key.includes('table')) return '網球';
  if (key.includes('table_tennis') || name.includes('桌球')) return '桌球';
  if (key.includes('pickleball') || name.includes('匹克球')) return '匹克球';
  if (key.includes('yoga') || key.includes('pilates') || key.includes('breathwork')) {
    return '瑜珈／伸展';
  }

  return '有氧運動';
}

export function isGarminStrengthActivity(typeKey: string): boolean {
  return STRENGTH_TYPE_KEYS.has((typeKey || '').toLowerCase());
}

export function convertGarminActivityToFitnessLog(act: GarminActivityItem): FitnessLog {
  const sportName = mapGarminTypeToSport(act.typeKey, act.activityName);
  const durationMin = Math.max(1, Math.round((act.durationSec || 0) / 60));
  const distanceKm =
    act.distanceMeters && act.distanceMeters > 0
      ? Number((act.distanceMeters / 1000).toFixed(2))
      : 0;
  const calories = act.calories && act.calories > 0 ? Math.round(act.calories) : 0;

  const cleanOrigName = (act.activityName || '').trim();
  const title =
    cleanOrigName && cleanOrigName.toLowerCase() !== 'untitled'
      ? cleanOrigName
      : distanceKm > 0
        ? `${sportName} ${distanceKm} km`
        : sportName;

  const noteParts: string[] = ['⌚ Garmin 同步'];
  if (act.averageHR) {
    noteParts.push(
      act.maxHR
        ? `平均心率 ${Math.round(act.averageHR)} bpm（最高 ${Math.round(act.maxHR)}）`
        : `平均心率 ${Math.round(act.averageHR)} bpm`
    );
  }
  if (act.elevationGain && act.elevationGain >= 5) {
    noteParts.push(`爬升 ${Math.round(act.elevationGain)} m`);
  }
  if (act.startTimeLocal) {
    const timeMatch = act.startTimeLocal.match(/\b(\d{2}:\d{2})/);
    if (timeMatch) {
      noteParts.push(`開始 ${timeMatch[1]}`);
    }
  }

  const nowIso = new Date().toISOString();
  return {
    id: `garmin-${act.activityId}`,
    workoutDate: act.workoutDate,
    title,
    focusArea: '有氧',
    subFocus: sportName,
    durationMin,
    exercises: [
      {
        name: sportName,
        weightKg: 0,
        inputWeight: distanceKm,
        unit: 'kg',
        targetMuscle:
          [distanceKm > 0 ? `${distanceKm} km` : '', calories > 0 ? `${calories} kcal` : '']
            .filter(Boolean)
            .join(' · ') || undefined,
        reps: calories,
        sets: 1,
      },
    ],
    notes: noteParts.join(' · '),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function testGarminWorkerConnection(
  workerUrl: string,
  syncPin: string
): Promise<GarminHealthResult> {
  const baseUrl = normalizeWorkerBaseUrl(workerUrl);
  if (!baseUrl) {
    return {
      ok: false,
      configured: false,
      pinProtected: false,
      pinVerified: false,
      message: '請先填入 Cloudflare Worker 網址',
    };
  }

  try {
    const res = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      headers: syncPin.trim() ? { 'X-Sync-Pin': syncPin.trim() } : {},
    });
    if (!res.ok) {
      return {
        ok: false,
        configured: false,
        pinProtected: false,
        pinVerified: false,
        message: `Worker 回應異常（HTTP ${res.status}），請確認網址是否正確`,
      };
    }
    const json = (await res.json()) as {
      ok?: boolean;
      configured?: boolean;
      pinProtected?: boolean;
      pinVerified?: boolean;
    };
    if (!json.ok) {
      return {
        ok: false,
        configured: false,
        pinProtected: false,
        pinVerified: false,
        message: '此網址不是生活管家的 Garmin 中繼 Worker',
      };
    }
    if (!json.configured) {
      return {
        ok: false,
        configured: false,
        pinProtected: Boolean(json.pinProtected),
        pinVerified: Boolean(json.pinVerified),
        message: '已連上 Worker，但尚未在 Cloudflare 設定 GARMIN_API_KEY 密鑰',
      };
    }
    if (json.pinProtected && !json.pinVerified) {
      return {
        ok: false,
        configured: true,
        pinProtected: true,
        pinVerified: false,
        message: '已連上 Worker，但同步密碼 (SYNC_PIN) 不正確',
      };
    }
    return {
      ok: true,
      configured: true,
      pinProtected: Boolean(json.pinProtected),
      pinVerified: true,
      message: '連線成功！Garmin 金鑰與密碼驗證通過，可隨時一鍵同步。',
    };
  } catch (err) {
    return {
      ok: false,
      configured: false,
      pinProtected: false,
      pinVerified: false,
      message:
        err instanceof Error
          ? `無法連上 Worker（請確認網址與 CORS 設定）：${err.message}`
          : '無法連上 Worker，請檢查網址與網路連線',
    };
  }
}

export async function fetchGarminCardioLogs(
  workerUrl: string,
  syncPin: string,
  options?: { limit?: number; includeStrength?: boolean }
): Promise<GarminSyncFetchResult> {
  const baseUrl = normalizeWorkerBaseUrl(workerUrl);
  if (!baseUrl) {
    throw new Error('尚未設定 Garmin Worker 網址，請先到設定頁完成連線設定。');
  }

  const limit = Math.max(1, Math.min(100, options?.limit ?? 30));
  const includeStrength = Boolean(options?.includeStrength);

  const res = await fetch(`${baseUrl}/activities?start=0&limit=${limit}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...(syncPin.trim() ? { 'X-Sync-Pin': syncPin.trim() } : {}),
    },
  });

  let payload: {
    ok?: boolean;
    error?: string;
    syncedAt?: string;
    activities?: GarminActivityItem[];
  };
  try {
    payload = await res.json();
  } catch {
    throw new Error(`Worker 回傳格式錯誤（HTTP ${res.status}）`);
  }

  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || `Garmin 同步失敗（HTTP ${res.status}）`);
  }

  const rawActivities = Array.isArray(payload.activities) ? payload.activities : [];
  let skippedStrength = 0;
  const cardioLogs: FitnessLog[] = [];

  for (const act of rawActivities) {
    if (!includeStrength && isGarminStrengthActivity(act.typeKey)) {
      skippedStrength += 1;
      continue;
    }
    cardioLogs.push(convertGarminActivityToFitnessLog(act));
  }

  return {
    logs: cardioLogs,
    totalFetched: rawActivities.length,
    skippedStrength,
    syncedAt: payload.syncedAt || new Date().toISOString(),
  };
}

export function mergeGarminCardioLogs(
  existingLogs: FitnessLog[],
  incomingLogs: FitnessLog[]
): { mergedLogs: FitnessLog[]; addedCount: number; skippedCount: number } {
  const existingIds = new Set(existingLogs.map((l) => l.id));
  const toAdd: FitnessLog[] = [];
  let skippedCount = 0;

  for (const log of incomingLogs) {
    if (existingIds.has(log.id)) {
      skippedCount += 1;
    } else {
      existingIds.add(log.id);
      toAdd.push(log);
    }
  }

  const mergedLogs = [...toAdd, ...existingLogs].sort((a, b) =>
    b.workoutDate.localeCompare(a.workoutDate)
  );

  return {
    mergedLogs,
    addedCount: toAdd.length,
    skippedCount,
  };
}
