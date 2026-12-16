import { Decoder, Stream } from '@garmin/fitsdk';
import { unzipSync } from 'fflate';
import type { GarminTrackPoint } from '../types/butler';

export interface ParsedFitSeriesResult {
  series: GarminTrackPoint[];
  cadenceUnit: 'spm' | 'rpm';
  rawRecordCount: number;
  hasGpsRoute: boolean;
  sport?: string;
}

interface RawRecordMesg {
  timestamp?: Date | number;
  heartRate?: number;
  cadence?: number;
  fractionalCadence?: number;
  enhancedSpeed?: number;
  speed?: number;
  enhancedAltitude?: number;
  altitude?: number;
  power?: number;
  positionLat?: number;
  positionLong?: number;
}

interface RawSessionMesg {
  sport?: string;
  subSport?: string;
}

const SEMICIRCLES_TO_DEG = 180 / 2147483648; // 180 / 2^31

function extractFitBytes(input: Uint8Array): Uint8Array {
  // ZIP files start with PK\x03\x04 or PK\x05\x06
  if (input.length >= 4 && input[0] === 0x50 && input[1] === 0x4b) {
    const entries = unzipSync(input);
    const names = Object.keys(entries);
    const fitName =
      names.find((n) => n.toLowerCase().endsWith('.fit')) ||
      names.sort((a, b) => entries[b].length - entries[a].length)[0];
    if (!fitName || !entries[fitName]) {
      throw new Error('壓縮檔內找不到 .FIT 運動檔');
    }
    return entries[fitName];
  }
  return input;
}

function isFootSport(sport?: string, typeKey?: string): boolean {
  const s = `${sport || ''} ${typeKey || ''}`.toLowerCase();
  if (/(cycling|biking|bike|spin|rowing|swimming|swim)/.test(s)) {
    return false;
  }
  if (
    /(running|run|walking|walk|hiking|trail|treadmill|elliptical|stair|step|badminton|basketball|tennis)/.test(
      s
    )
  ) {
    return true;
  }
  return true;
}

function toTimestampMs(ts?: Date | number): number | null {
  if (ts instanceof Date) {
    const ms = ts.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return ts > 1e11 ? ts : ts * 1000;
  }
  return null;
}

function parseCoordinateDeg(raw?: number, maxAbs = 90): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  // FIT invalid sint32 sentinel is 0x7fffffff (2147483647)
  if (raw === 2147483647 || raw === -2147483648 || raw === 0) return undefined;
  const deg = Math.abs(raw) > 180 ? raw * SEMICIRCLES_TO_DEG : raw;
  if (!Number.isFinite(deg) || Math.abs(deg) > maxAbs || Math.abs(deg) < 0.0001) {
    return undefined;
  }
  return Number(deg.toFixed(5));
}

function average(nums: number[]): number | undefined {
  if (nums.length === 0) return undefined;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/**
 * Parses a Garmin .FIT file (or ZIP archive containing a .FIT file) and
 * extracts downsampled heart rate, cadence, speed, elevation, power, and GPS route.
 */
export function parseGarminFitSeries(
  rawData: ArrayBuffer | Uint8Array,
  options?: { typeKey?: string; targetPoints?: number }
): ParsedFitSeriesResult {
  const rawBytes = rawData instanceof Uint8Array ? rawData : new Uint8Array(rawData);
  const fitBytes = extractFitBytes(rawBytes);

  const stream = Stream.fromByteArray(fitBytes);
  const decoder = new Decoder(stream);
  if (!decoder.isFIT()) {
    throw new Error('下載的檔案不是有效的 Garmin .FIT 格式');
  }

  const { messages, errors } = decoder.read({
    applyScaleAndOffset: true,
    convertTypesToStrings: true,
    convertDateTimesToDates: true,
    expandSubFields: true,
    expandComponents: true,
    mergeHeartRates: true,
  });

  const records = (messages.recordMesgs || []) as RawRecordMesg[];
  const sessions = (messages.sessionMesgs || []) as RawSessionMesg[];
  const sport = sessions[0]?.sport ? String(sessions[0].sport) : undefined;

  if (records.length === 0) {
    if (errors && errors.length > 0) {
      throw new Error(`FIT 解析失敗：${String(errors[0])}`);
    }
    throw new Error('這筆活動的 FIT 檔沒有包含每秒感測器軌跡');
  }

  const footSport = isFootSport(sport, options?.typeKey);
  const cadenceUnit: 'spm' | 'rpm' = footSport ? 'spm' : 'rpm';

  const firstTs = records.map((r) => toTimestampMs(r.timestamp)).find((v) => v !== null) ?? null;

  const samples: GarminTrackPoint[] = [];
  for (let i = 0; i < records.length; i += 1) {
    const r = records[i];
    const tsMs = toTimestampMs(r.timestamp);
    const t =
      firstTs !== null && tsMs !== null ? Math.max(0, Math.round((tsMs - firstTs) / 1000)) : i;

    const hr =
      typeof r.heartRate === 'number' && r.heartRate >= 35 && r.heartRate <= 235
        ? Math.round(r.heartRate)
        : undefined;

    let cad: number | undefined;
    if (typeof r.cadence === 'number' && Number.isFinite(r.cadence) && r.cadence > 0) {
      const frac =
        typeof r.fractionalCadence === 'number' && Number.isFinite(r.fractionalCadence)
          ? r.fractionalCadence
          : 0;
      const rawCad = r.cadence + frac;
      // Garmin FIT stores running/walking cadence as single-foot cycles/min; multiply by 2 for spm
      cad = Math.round(footSport && rawCad <= 130 ? rawCad * 2 : rawCad);
    }

    const rawSpeedMs =
      typeof r.enhancedSpeed === 'number' && Number.isFinite(r.enhancedSpeed)
        ? r.enhancedSpeed
        : typeof r.speed === 'number' && Number.isFinite(r.speed)
          ? r.speed
          : undefined;
    const spd =
      rawSpeedMs !== undefined && rawSpeedMs >= 0 && rawSpeedMs < 40
        ? Number((rawSpeedMs * 3.6).toFixed(1))
        : undefined;

    const rawAlt =
      typeof r.enhancedAltitude === 'number' && Number.isFinite(r.enhancedAltitude)
        ? r.enhancedAltitude
        : typeof r.altitude === 'number' && Number.isFinite(r.altitude)
          ? r.altitude
          : undefined;
    const alt =
      rawAlt !== undefined && rawAlt > -500 && rawAlt < 9000
        ? Number(rawAlt.toFixed(1))
        : undefined;

    const pwr =
      typeof r.power === 'number' && Number.isFinite(r.power) && r.power > 0 && r.power < 2500
        ? Math.round(r.power)
        : undefined;

    const lat = parseCoordinateDeg(r.positionLat, 90);
    const lng = parseCoordinateDeg(r.positionLong, 180);
    const hasCoord = lat !== undefined && lng !== undefined;

    if (
      hr !== undefined ||
      cad !== undefined ||
      spd !== undefined ||
      alt !== undefined ||
      pwr !== undefined ||
      hasCoord
    ) {
      samples.push({
        t,
        hr,
        cad,
        spd,
        alt,
        pwr,
        lat: hasCoord ? lat : undefined,
        lng: hasCoord ? lng : undefined,
      });
    }
  }

  if (samples.length === 0) {
    throw new Error('這筆活動沒有可用的心率、步頻或 GPS 路線數據');
  }

  const targetPoints = Math.max(20, Math.min(160, options?.targetPoints ?? 100));
  let finalSeries: GarminTrackPoint[];

  if (samples.length <= targetPoints) {
    finalSeries = samples;
  } else {
    // Bucket-average sensor values, pick exact midpoint GPS coordinate so route stays sharp on turns
    const bucketSize = samples.length / targetPoints;
    finalSeries = [];

    for (let b = 0; b < targetPoints; b += 1) {
      const startIdx = Math.floor(b * bucketSize);
      const endIdx = Math.min(samples.length, Math.floor((b + 1) * bucketSize));
      if (startIdx >= endIdx) continue;

      const slice = samples.slice(startIdx, endIdx);
      const mid = slice[Math.floor(slice.length / 2)];
      const gpsSample =
        mid.lat !== undefined && mid.lng !== undefined
          ? mid
          : slice.find((s) => s.lat !== undefined && s.lng !== undefined);

      const avgHr = average(slice.map((s) => s.hr).filter((v): v is number => v !== undefined));
      const avgCad = average(slice.map((s) => s.cad).filter((v): v is number => v !== undefined));
      const avgSpd = average(slice.map((s) => s.spd).filter((v): v is number => v !== undefined));
      const avgAlt = average(slice.map((s) => s.alt).filter((v): v is number => v !== undefined));
      const avgPwr = average(slice.map((s) => s.pwr).filter((v): v is number => v !== undefined));

      finalSeries.push({
        t: mid.t,
        hr: avgHr !== undefined ? Math.round(avgHr) : undefined,
        cad: avgCad !== undefined ? Math.round(avgCad) : undefined,
        spd: avgSpd !== undefined ? Number(avgSpd.toFixed(1)) : undefined,
        alt: avgAlt !== undefined ? Number(avgAlt.toFixed(1)) : undefined,
        pwr: avgPwr !== undefined ? Math.round(avgPwr) : undefined,
        lat: gpsSample?.lat,
        lng: gpsSample?.lng,
      });
    }
  }

  const gpsCount = finalSeries.filter((p) => p.lat !== undefined && p.lng !== undefined).length;

  return {
    series: finalSeries,
    cadenceUnit,
    rawRecordCount: records.length,
    hasGpsRoute: gpsCount >= 2,
    sport,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Exports GPS track points as a standard GPX 1.1 file with elevation, heart rate & cadence extensions.
 */
export function buildGpxXml(
  title: string,
  workoutDate: string,
  series: GarminTrackPoint[],
  startTime?: string
): string {
  const gpsPoints = series.filter(
    (p): p is GarminTrackPoint & { lat: number; lng: number } =>
      typeof p.lat === 'number' && typeof p.lng === 'number'
  );

  const baseDate = new Date(`${workoutDate}T${startTime || '08:00'}:00`);
  const baseMs = Number.isFinite(baseDate.getTime()) ? baseDate.getTime() : Date.now();

  const trkpts = gpsPoints
    .map((p) => {
      const iso = new Date(baseMs + p.t * 1000).toISOString();
      const eleTag = typeof p.alt === 'number' ? `<ele>${p.alt}</ele>` : '';
      const extParts = [
        typeof p.hr === 'number' ? `<gpxtpx:hr>${p.hr}</gpxtpx:hr>` : '',
        typeof p.cad === 'number' ? `<gpxtpx:cad>${p.cad}</gpxtpx:cad>` : '',
      ].filter(Boolean);
      const extTag =
        extParts.length > 0
          ? `<extensions><gpxtpx:TrackPointExtension>${extParts.join('')}</gpxtpx:TrackPointExtension></extensions>`
          : '';
      return `      <trkpt lat="${p.lat}" lon="${p.lng}">${eleTag}<time>${iso}</time>${extTag}</trkpt>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="LifeButler Garmin Sync"
  xmlns="http://www.topografix.com/GPX/1/1"
  xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <metadata>
    <name>${escapeXml(title)}</name>
    <time>${new Date(baseMs).toISOString()}</time>
  </metadata>
  <trk>
    <name>${escapeXml(title)}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}

export function downloadGpxFile(
  title: string,
  workoutDate: string,
  series: GarminTrackPoint[],
  startTime?: string
): void {
  const xml = buildGpxXml(title, workoutDate, series, startTime);
  const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeName = `${workoutDate}-${title}`.replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.gpx`;
  a.click();
  URL.revokeObjectURL(url);
}
