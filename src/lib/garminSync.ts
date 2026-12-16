import type { FitnessLog, GarminWorkoutMetrics } from '../types/butler';
import { parseGarminFitSeries, type ParsedFitSeriesResult } from './garminFitParser';

export interface GarminActivityItem {
  activityId: string;
  activityName: string;
  typeKey: string;
  parentTypeId?: number | null;
  startTimeLocal: string;
  workoutDate: string; // YYYY-MM-DD
  durationSec: number;
  movingDurationSec?: number | null;
  distanceMeters: number;
  calories: number;
  averageHR: number | null;
  maxHR: number | null;
  averageSpeed: number | null;
  maxSpeed?: number | null;
  elevationGain: number | null;
  elevationLoss?: number | null;
  aerobicTrainingEffect?: number | null;
  anaerobicTrainingEffect?: number | null;
  activityTrainingLoad?: number | null;
  trainingEffectLabel?: string | null;
  vo2Max?: number | null;
  avgRunningCadence?: number | null;
  maxRunningCadence?: number | null;
  avgBikingCadence?: number | null;
  avgStrideLengthCm?: number | null;
  avgPowerW?: number | null;
  maxPowerW?: number | null;
  avgGroundContactTimeMs?: number | null;
  avgVerticalOscillationCm?: number | null;
  steps?: number | null;
  waterEstimatedMl?: number | null;
  hrZonesSec?: number[] | null;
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

const TRAINING_EFFECT_LABELS: Record<string, string> = {
  RECOVERY: '恢復訓練',
  AEROBIC_BASE: '基礎有氧',
  TEMPO: '節奏耐力',
  LACTATE_THRESHOLD: '乳酸閾值',
  VO2MAX: '最大攝氧量',
  ANAEROBIC_CAPACITY: '無氧能力',
  SPEED: '速度訓練',
  SPRINT: '無氧衝刺',
  UNKNOWN: '',
};

export function formatTrainingEffectLabel(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const key = raw.trim().toUpperCase();
  if (key in TRAINING_EFFECT_LABELS) {
    return TRAINING_EFFECT_LABELS[key] || undefined;
  }
  return raw.replace(/_/g, ' ');
}

export function speedMsToPaceLabel(speedMs?: number | null): string | undefined {
  if (!speedMs || speedMs <= 0.2) return undefined;
  const secPerKm = Math.round(1000 / speedMs);
  if (secPerKm <= 0 || secPerKm > 3600) return undefined;
  const mm = Math.floor(secPerKm / 60);
  const ss = String(secPerKm % 60).padStart(2, '0');
  return `${mm}'${ss}"/km`;
}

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

function round1(v?: number | null): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Number(v.toFixed(1)) : undefined;
}

function round0(v?: number | null): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined;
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

  const startTimeMatch = (act.startTimeLocal || '').match(/\b(\d{2}:\d{2})/);
  const startTime = startTimeMatch ? startTimeMatch[1] : undefined;

  const isPaceSport = /(跑|快走|健行)/.test(sportName);
  const avgSpeedKmh = act.averageSpeed ? Number((act.averageSpeed * 3.6).toFixed(1)) : undefined;
  const maxSpeedKmh = act.maxSpeed ? Number((act.maxSpeed * 3.6).toFixed(1)) : undefined;
  const avgPaceLabel = isPaceSport ? speedMsToPaceLabel(act.averageSpeed) : undefined;
  const bestPaceLabel = isPaceSport ? speedMsToPaceLabel(act.maxSpeed) : undefined;

  // Garmin sometimes reports avgStrideLength in cm (>20) or meters (<5)
  const rawStride = act.avgStrideLengthCm;
  const avgStrideLengthCm =
    typeof rawStride === 'number' && rawStride > 0
      ? Math.round(rawStride < 5 ? rawStride * 100 : rawStride)
      : undefined;

  const isBike = Boolean(act.avgBikingCadence && !act.avgRunningCadence);
  const avgCadence = isBike ? round0(act.avgBikingCadence) : round0(act.avgRunningCadence);
  const maxCadence = isBike ? undefined : round0(act.maxRunningCadence);
  const cadenceUnit: 'spm' | 'rpm' | undefined = avgCadence
    ? isBike
      ? 'rpm'
      : 'spm'
    : undefined;

  const teLabel = formatTrainingEffectLabel(act.trainingEffectLabel);

  const garminMetrics: GarminWorkoutMetrics = {
    activityId: act.activityId,
    typeKey: act.typeKey || undefined,
    startTime,
    durationSec: round0(act.durationSec),
    movingDurationSec: round0(act.movingDurationSec),
    distanceKm: distanceKm > 0 ? distanceKm : undefined,
    calories: calories > 0 ? calories : undefined,
    averageHR: round0(act.averageHR),
    maxHR: round0(act.maxHR),
    avgSpeedKmh,
    maxSpeedKmh,
    avgPaceLabel,
    bestPaceLabel,
    elevationGainM: round0(act.elevationGain),
    elevationLossM: round0(act.elevationLoss),
    aerobicTE: round1(act.aerobicTrainingEffect),
    anaerobicTE: round1(act.anaerobicTrainingEffect),
    trainingLoad: round0(act.activityTrainingLoad),
    trainingEffectLabel: teLabel,
    vo2Max: round0(act.vo2Max),
    avgCadence,
    maxCadence,
    cadenceUnit,
    avgStrideLengthCm,
    avgPowerW: round0(act.avgPowerW),
    maxPowerW: round0(act.maxPowerW),
    avgGroundContactTimeMs: round0(act.avgGroundContactTimeMs),
    avgVerticalOscillationCm: round1(act.avgVerticalOscillationCm),
    steps: round0(act.steps),
    waterEstimatedMl: round0(act.waterEstimatedMl),
    hrZonesSec:
      Array.isArray(act.hrZonesSec) &&
      act.hrZonesSec.length === 5 &&
      act.hrZonesSec.some((s) => s > 0)
        ? act.hrZonesSec.map((s) => Math.round(s))
        : undefined,
  };

  const noteParts: string[] = ['⌚ Garmin 同步'];
  if (garminMetrics.averageHR) {
    noteParts.push(
      garminMetrics.maxHR
        ? `均心率 ${garminMetrics.averageHR} / 最高 ${garminMetrics.maxHR} bpm`
        : `均心率 ${garminMetrics.averageHR} bpm`
    );
  }
  if (garminMetrics.trainingEffectLabel || garminMetrics.aerobicTE) {
    const teStr = [
      garminMetrics.trainingEffectLabel,
      garminMetrics.aerobicTE ? `有氧 ${garminMetrics.aerobicTE}` : '',
      garminMetrics.anaerobicTE ? `無氧 ${garminMetrics.anaerobicTE}` : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (teStr) noteParts.push(teStr);
  }
  if (garminMetrics.trainingLoad) {
    noteParts.push(`負荷 ${garminMetrics.trainingLoad}`);
  }
  if (garminMetrics.elevationGainM && garminMetrics.elevationGainM >= 5) {
    noteParts.push(`爬升 ${garminMetrics.elevationGainM}m`);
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
    garminMetrics,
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

export async function fetchGarminActivitySeries(
  workerUrl: string,
  syncPin: string,
  activityId: string,
  typeKey?: string
): Promise<ParsedFitSeriesResult> {
  const baseUrl = normalizeWorkerBaseUrl(workerUrl);
  if (!baseUrl) {
    throw new Error('尚未設定 Garmin Worker 網址');
  }

  const res = await fetch(
    `${baseUrl}/activity-fit?id=${encodeURIComponent(activityId)}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/octet-stream',
        ...(syncPin.trim() ? { 'X-Sync-Pin': syncPin.trim() } : {}),
      },
    }
  );

  if (!res.ok) {
    let errMsg = `無法下載運動軌跡（HTTP ${res.status}）`;
    if (res.status === 404) {
      errMsg = '你的 Cloudflare Worker 尚未更新到 v3（請重新貼上新版 garmin-sync-worker.js 後 Deploy）';
    } else {
      try {
        const j = (await res.json()) as { error?: string };
        if (j?.error) errMsg = j.error;
      } catch {
        // ignore non-json error body
      }
    }
    throw new Error(errMsg);
  }

  const buf = await res.arrayBuffer();
  return parseGarminFitSeries(buf, { typeKey, targetPoints: 80 });
}

function countMetricsKeys(m?: GarminWorkoutMetrics): number {
  if (!m) return 0;
  return Object.entries(m).filter(
    ([k, v]) => k !== 'series' && k !== 'seriesCadenceUnit' && v !== undefined && v !== null
  ).length;
}

export function mergeGarminCardioLogs(
  existingLogs: FitnessLog[],
  incomingLogs: FitnessLog[]
): {
  mergedLogs: FitnessLog[];
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
} {
  const incomingById = new Map<string, FitnessLog>();
  for (const inc of incomingLogs) {
    incomingById.set(inc.id, inc);
  }

  let updatedCount = 0;
  let skippedCount = 0;
  const seenIds = new Set<string>();

  const nextExisting = existingLogs.map((existing) => {
    seenIds.add(existing.id);
    const inc = incomingById.get(existing.id);
    if (!inc) return existing;

    // If existing Garmin record lacks rich metrics (or incoming has richer metrics), backfill while preserving cached FIT series
    if (
      inc.garminMetrics &&
      countMetricsKeys(inc.garminMetrics) > countMetricsKeys(existing.garminMetrics)
    ) {
      updatedCount += 1;
      return {
        ...existing,
        garminMetrics: {
          ...inc.garminMetrics,
          series: existing.garminMetrics?.series || inc.garminMetrics.series,
          seriesCadenceUnit:
            existing.garminMetrics?.seriesCadenceUnit || inc.garminMetrics.seriesCadenceUnit,
        },
        notes: existing.notes?.startsWith('⌚ Garmin 同步') ? inc.notes : existing.notes,
        updatedAt: new Date().toISOString(),
      };
    }

    skippedCount += 1;
    return existing;
  });

  const toAdd: FitnessLog[] = [];
  for (const inc of incomingLogs) {
    if (!seenIds.has(inc.id)) {
      seenIds.add(inc.id);
      toAdd.push(inc);
    }
  }

  const mergedLogs = [...toAdd, ...nextExisting].sort((a, b) =>
    b.workoutDate.localeCompare(a.workoutDate)
  );

  return {
    mergedLogs,
    addedCount: toAdd.length,
    updatedCount,
    skippedCount,
  };
}
