/**
 * LifeButler — Garmin Connect Personal API Proxy (Cloudflare Worker)
 *
 * Zero-dependency single-file Worker. Paste directly into Cloudflare Workers Editor.
 *
 * Required Worker Secrets (Settings -> Variables and Secrets -> Add -> Secret):
 *   1. GARMIN_API_KEY   Your Garmin Connect Personal API Key
 *                       (https://connect.garmin.com/app/settings/personalApiToken)
 *   2. SYNC_PIN         Your personal PIN/password to protect this endpoint
 *
 * Optional Environment Variable:
 *   - ALLOWED_ORIGIN    Comma-separated allowed origins
 *                       (default: "https://xbbfox-99.github.io,http://localhost:5173")
 */

const GARMIN_BASE_URL = 'https://personal.connectapi.garmin.com';
const TOKEN_ENDPOINT =
  `${GARMIN_BASE_URL}/personalapitoken-service/personal-api/personal-api-key/token`;
const ACTIVITIES_ENDPOINT =
  `${GARMIN_BASE_URL}/activitylist-service/activities/search/activities`;
const DOWNLOAD_FIT_ENDPOINT =
  `${GARMIN_BASE_URL}/download-service/files/activity`;

const DEFAULT_ALLOWED_ORIGINS = [
  'https://xbbfox-99.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

// In-memory JWT cache per Worker isolate (Garmin JWTs last up to 24h)
let cachedJwt = null;
let cachedJwtExpiresAt = 0;

function getAllowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  const configured = (env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowList = configured.length > 0 ? configured : DEFAULT_ALLOWED_ORIGINS;

  if (allowList.includes('*')) return '*';
  if (origin && allowList.includes(origin)) return origin;
  return allowList[0];
}

function buildCorsHeaders(request, env) {
  return {
    'Access-Control-Allow-Origin': getAllowedOrigin(request, env),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Pin, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(payload, status, request, env) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...buildCorsHeaders(request, env),
    },
  });
}

function constantTimeEqual(a, b) {
  const strA = String(a || '');
  const strB = String(b || '');
  if (strA.length !== strB.length) return false;
  let diff = 0;
  for (let i = 0; i < strA.length; i += 1) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

function verifyPin(request, env) {
  const expected = (env.SYNC_PIN || '').trim();
  if (!expected) return true;
  const headerPin = (request.headers.get('X-Sync-Pin') || '').trim();
  return headerPin.length > 0 && constantTimeEqual(headerPin, expected);
}

function parseJwtExpMs(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return 0;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded));
    if (typeof payload.exp === 'number') {
      return payload.exp * 1000;
    }
  } catch {
    // Ignore parse error and fall back to default TTL
  }
  return 0;
}

async function getGarminBearerToken(env, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedJwt && cachedJwtExpiresAt > now + 60_000) {
    return cachedJwt;
  }

  const apiKey = (env.GARMIN_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('Worker 尚未設定 GARMIN_API_KEY 密鑰');
  }

  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `ApiKey ${apiKey}`,
      Accept: '*/*',
    },
  });

  if (!res.ok) {
    const errText = (await res.text().catch(() => '')).slice(0, 200);
    throw new Error(
      `Garmin 金鑰驗證失敗 (HTTP ${res.status})${errText ? `：${errText}` : ''}`
    );
  }

  const rawText = (await res.text()).trim();
  let token = rawText;

  // Garmin Personal API normally returns a bare JWT string,
  // but handle quoted strings or JSON objects defensively.
  if (rawText.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawText);
      token = parsed.access_token || parsed.token || parsed.jwt || '';
    } catch {
      token = rawText;
    }
  } else if (rawText.startsWith('"') && rawText.endsWith('"')) {
    token = rawText.slice(1, -1);
  }

  token = String(token || '').trim();
  if (!token) {
    throw new Error('Garmin 回傳了空的授權 Token');
  }

  const jwtExpMs = parseJwtExpMs(token);
  cachedJwt = token;
  cachedJwtExpiresAt = jwtExpMs > now ? jwtExpMs - 5 * 60_000 : now + 12 * 3600_000;
  return token;
}

async function fetchGarminActivities(env, start, limit) {
  const url = `${ACTIVITIES_ENDPOINT}?start=${start}&limit=${limit}`;

  const doFetch = async (jwt) =>
    fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: 'application/json',
      },
    });

  let jwt = await getGarminBearerToken(env, false);
  let res = await doFetch(jwt);

  if (res.status === 401) {
    jwt = await getGarminBearerToken(env, true);
    res = await doFetch(jwt);
  }

  if (!res.ok) {
    const errText = (await res.text().catch(() => '')).slice(0, 200);
    throw new Error(
      `讀取 Garmin 活動清單失敗 (HTTP ${res.status})${errText ? `：${errText}` : ''}`
    );
  }

  const data = await res.json();
  if (!Array.isArray(data)) {
    return [];
  }
  return data;
}

function posNum(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

function nonNegNum(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

function pickNum(raw, summary, keys, allowZero = false) {
  const fn = allowZero ? nonNegNum : posNum;
  for (const k of keys) {
    const v1 = fn(raw[k]);
    if (v1 !== null) return v1;
    const v2 = fn(summary[k]);
    if (v2 !== null) return v2;
  }
  return null;
}

function normalizeActivity(raw) {
  const summary = raw.summaryDTO || {};
  const typeObj = raw.activityType || raw.activityTypeDTO || {};

  const activityId = String(raw.activityId ?? raw.id ?? '');
  const startTimeLocal = String(
    raw.startTimeLocal || summary.startTimeLocal || raw.startTimeGMT || summary.startTimeGMT || ''
  );
  const dateMatch = startTimeLocal.match(/^(\d{4}-\d{2}-\d{2})/);
  const workoutDate = dateMatch ? dateMatch[1] : new Date().toISOString().slice(0, 10);

  const durationSec =
    pickNum(raw, summary, ['duration', 'movingDuration', 'elapsedDuration']) ?? 0;
  const movingDurationSec = pickNum(raw, summary, ['movingDuration']);
  const distanceMeters = pickNum(raw, summary, ['distance']) ?? 0;
  const calories = pickNum(raw, summary, ['calories']) ?? 0;

  const averageHR = pickNum(raw, summary, ['averageHR']);
  const maxHR = pickNum(raw, summary, ['maxHR']);
  const averageSpeed = pickNum(raw, summary, ['averageSpeed']);
  const maxSpeed = pickNum(raw, summary, ['maxSpeed']);
  const elevationGain = pickNum(raw, summary, ['elevationGain']);
  const elevationLoss = pickNum(raw, summary, ['elevationLoss']);

  // Training effect & load
  const aerobicTrainingEffect = pickNum(raw, summary, ['aerobicTrainingEffect']);
  const anaerobicTrainingEffect = pickNum(raw, summary, ['anaerobicTrainingEffect']);
  const activityTrainingLoad = pickNum(raw, summary, ['activityTrainingLoad']);
  const trainingEffectLabel = String(
    raw.trainingEffectLabel || summary.trainingEffectLabel || ''
  ).trim() || null;
  const vo2Max = pickNum(raw, summary, ['vO2MaxValue', 'vo2MaxValue']);

  // Cadence / stride / power / running dynamics / hydration / steps
  const avgRunningCadence = pickNum(raw, summary, [
    'averageRunningCadenceInStepsPerMinute',
    'averageRunCadence',
  ]);
  const maxRunningCadence = pickNum(raw, summary, [
    'maxRunningCadenceInStepsPerMinute',
    'maxRunCadence',
  ]);
  const avgBikingCadence = pickNum(raw, summary, [
    'averageBikingCadenceInRevPerMinute',
    'averageBikeCadence',
  ]);
  const avgStrideLengthCm = pickNum(raw, summary, ['avgStrideLength', 'strideLength']);
  const avgPowerW = pickNum(raw, summary, ['avgPower', 'averagePower']);
  const maxPowerW = pickNum(raw, summary, ['maxPower']);
  const avgGroundContactTimeMs = pickNum(raw, summary, ['avgGroundContactTime', 'groundContactTime']);
  const avgVerticalOscillationCm = pickNum(raw, summary, ['avgVerticalOscillation', 'verticalOscillation']);
  const steps = pickNum(raw, summary, ['steps']);
  const waterEstimatedMl = pickNum(raw, summary, ['waterEstimated']);

  // HR Time in Zones 1..5 (seconds)
  const hrZonesSec = [1, 2, 3, 4, 5].map((z) =>
    pickNum(raw, summary, [`hrTimeInZone_${z}`], true) ?? 0
  );
  const hasHrZones = hrZonesSec.some((s) => s > 0);

  return {
    activityId,
    activityName: String(raw.activityName || '').trim(),
    typeKey: String(typeObj.typeKey || '').trim().toLowerCase(),
    parentTypeId: typeObj.parentTypeId ?? null,
    startTimeLocal,
    workoutDate,
    durationSec,
    movingDurationSec,
    distanceMeters,
    calories,
    averageHR,
    maxHR,
    averageSpeed,
    maxSpeed,
    elevationGain,
    elevationLoss,
    aerobicTrainingEffect,
    anaerobicTrainingEffect,
    activityTrainingLoad,
    trainingEffectLabel,
    vo2Max,
    avgRunningCadence,
    maxRunningCadence,
    avgBikingCadence,
    avgStrideLengthCm,
    avgPowerW,
    maxPowerW,
    avgGroundContactTimeMs,
    avgVerticalOscillationCm,
    steps,
    waterEstimatedMl,
    hrZonesSec: hasHrZones ? hrZonesSec : null,
  };
}

async function fetchGarminActivityFit(env, activityId) {
  const url = `${DOWNLOAD_FIT_ENDPOINT}/${encodeURIComponent(activityId)}`;

  const doFetch = async (jwt) =>
    fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: '*/*',
      },
    });

  let jwt = await getGarminBearerToken(env, false);
  let res = await doFetch(jwt);

  if (res.status === 401) {
    jwt = await getGarminBearerToken(env, true);
    res = await doFetch(jwt);
  }

  if (!res.ok) {
    const errText = (await res.text().catch(() => '')).slice(0, 200);
    throw new Error(
      `下載 Garmin FIT 檔失敗 (HTTP ${res.status})${errText ? `：${errText}` : ''}`
    );
  }

  return res.arrayBuffer();
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: buildCorsHeaders(request, env),
      });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/' || path === '/health') {
      const configured = Boolean((env.GARMIN_API_KEY || '').trim());
      const pinProtected = Boolean((env.SYNC_PIN || '').trim());
      const pinOk = verifyPin(request, env);
      return jsonResponse(
        {
          ok: true,
          service: 'lifebutler-garmin-proxy',
          version: 3,
          configured,
          pinProtected,
          pinVerified: pinOk,
        },
        200,
        request,
        env
      );
    }

    if (path === '/activities') {
      if (!verifyPin(request, env)) {
        return jsonResponse(
          { ok: false, error: '同步密碼 (SYNC_PIN) 不正確，請檢查設定。' },
          401,
          request,
          env
        );
      }

      const startRaw = Number(url.searchParams.get('start') || '0');
      const limitRaw = Number(url.searchParams.get('limit') || '30');
      const start = Number.isFinite(startRaw) && startRaw >= 0 ? Math.floor(startRaw) : 0;
      const limit =
        Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(100, Math.floor(limitRaw)) : 30;

      try {
        const rawList = await fetchGarminActivities(env, start, limit);
        const activities = rawList
          .map(normalizeActivity)
          .filter((a) => a.activityId.length > 0);

        return jsonResponse(
          {
            ok: true,
            syncedAt: new Date().toISOString(),
            count: activities.length,
            activities,
          },
          200,
          request,
          env
        );
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            error: err instanceof Error ? err.message : 'Garmin 同步發生未知錯誤',
          },
          502,
          request,
          env
        );
      }
    }

    if (path === '/activity-fit') {
      if (!verifyPin(request, env)) {
        return jsonResponse(
          { ok: false, error: '同步密碼 (SYNC_PIN) 不正確，請檢查設定。' },
          401,
          request,
          env
        );
      }

      const activityId = (url.searchParams.get('id') || '').trim();
      if (!/^\d{4,20}$/.test(activityId)) {
        return jsonResponse(
          { ok: false, error: '活動編號格式不正確' },
          400,
          request,
          env
        );
      }

      try {
        const buf = await fetchGarminActivityFit(env, activityId);
        return new Response(buf, {
          status: 200,
          headers: {
            'Content-Type': 'application/octet-stream',
            'Cache-Control': 'private, max-age=3600',
            ...buildCorsHeaders(request, env),
          },
        });
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            error: err instanceof Error ? err.message : '下載 Garmin 運動軌跡失敗',
          },
          502,
          request,
          env
        );
      }
    }

    return jsonResponse({ ok: false, error: 'Not Found' }, 404, request, env);
  },
};
