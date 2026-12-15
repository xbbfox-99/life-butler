import type { DailyLog, VehicleType } from '../types/butler';

export interface FuelRecordMeta {
  log: DailyLog;
  vehicle: VehicleType;
  liters: number;
  mileage?: number;
  distanceKm?: number;
  kmPerLiter?: number;
  costPerKm?: number;
  pricePerLiter?: number;
}

export interface VehicleFuelSummary {
  vehicle: VehicleType;
  records: FuelRecordMeta[];
  latestMileage?: number;
  latestKmPerLiter?: number;
  avgKmPerLiter?: number;
  avgCostPerKm?: number;
  totalDistanceKm: number;
  totalLitersForAvg: number;
  totalFuelCost: number;
}

const LITERS_RE = /(\d+(?:\.\d{1,3})?)\s*(?:公升|升|L\b|l\b)/;

/**
 * Extracts fuel liters and vehicle type from a DailyLog, supporting both
 * explicit fields and existing logs like "機車加油 4.538公升".
 */
export function extractFuelFromLog(
  log: DailyLog
): { liters: number; vehicle: VehicleType } | null {
  const combined = `${log.title} ${log.notes || ''} ${log.tags.join(' ')}`;

  let liters = typeof log.fuelLiters === 'number' && log.fuelLiters > 0 ? log.fuelLiters : 0;
  if (liters <= 0) {
    const m = combined.match(LITERS_RE);
    if (m) {
      const parsed = Number(m[1]);
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 150) {
        liters = parsed;
      }
    }
  }

  if (liters <= 0) return null;

  let vehicle: VehicleType | undefined = log.vehicle;
  if (!vehicle) {
    if (/(汽車|開車|房車|休旅車|轎車|貨車|四輪)/.test(combined)) {
      vehicle = '汽車';
    } else if (/(機車|摩托車|重機|速克達|二輪|小綿羊)/.test(combined)) {
      vehicle = '機車';
    } else {
      // Practical Taiwan heuristic: <= 12L is typically motorcycle, > 12L is car
      vehicle = liters > 12 ? '汽車' : '機車';
    }
  }

  return { liters, vehicle };
}

/**
 * Computes per-fill-up km/L, distance, cost/km, and overall averages per vehicle.
 * Logs are paired chronologically (by mileage ascending, then date ascending) per vehicle.
 */
export function computeFuelAnalytics(logs: DailyLog[]): {
  byLogId: Map<string, FuelRecordMeta>;
  byVehicle: Record<VehicleType, VehicleFuelSummary>;
  vehiclesWithData: VehicleType[];
} {
  const grouped: Record<VehicleType, { log: DailyLog; liters: number }[]> = {
    機車: [],
    汽車: [],
  };

  for (const log of logs) {
    const info = extractFuelFromLog(log);
    if (!info) continue;
    grouped[info.vehicle].push({ log, liters: info.liters });
  }

  const byLogId = new Map<string, FuelRecordMeta>();
  const byVehicle = {} as Record<VehicleType, VehicleFuelSummary>;

  for (const vehicle of ['機車', '汽車'] as VehicleType[]) {
    const list = grouped[vehicle].sort((a, b) => {
      if (a.log.logDate !== b.log.logDate) return a.log.logDate.localeCompare(b.log.logDate);
      if (a.log.mileage !== undefined && b.log.mileage !== undefined) {
        return a.log.mileage - b.log.mileage;
      }
      return a.log.createdAt.localeCompare(b.log.createdAt);
    });

    const records: FuelRecordMeta[] = [];
    let prevMileage: number | undefined;
    let totalDistanceKm = 0;
    let totalLitersForAvg = 0;
    let totalCostForAvg = 0;
    let totalDistanceWithCost = 0;
    let totalFuelCost = 0;

    for (const item of list) {
      const { log, liters } = item;
      const mileage = typeof log.mileage === 'number' && log.mileage > 0 ? log.mileage : undefined;
      const cost = typeof log.cost === 'number' && log.cost > 0 ? log.cost : undefined;
      if (cost) totalFuelCost += cost;

      let distanceKm: number | undefined;
      let kmPerLiter: number | undefined;
      let costPerKm: number | undefined;
      const pricePerLiter = cost ? Number((cost / liters).toFixed(1)) : undefined;

      if (mileage !== undefined && prevMileage !== undefined && mileage > prevMileage) {
        distanceKm = Number((mileage - prevMileage).toFixed(1));
        kmPerLiter = Number((distanceKm / liters).toFixed(2));
        totalDistanceKm += distanceKm;
        totalLitersForAvg += liters;
        if (cost) {
          costPerKm = Number((cost / distanceKm).toFixed(2));
          totalCostForAvg += cost;
          totalDistanceWithCost += distanceKm;
        }
      }

      if (mileage !== undefined) {
        prevMileage = mileage;
      }

      const meta: FuelRecordMeta = {
        log,
        vehicle,
        liters,
        mileage,
        distanceKm,
        kmPerLiter,
        costPerKm,
        pricePerLiter,
      };
      records.push(meta);
      byLogId.set(log.id, meta);
    }

    const withCalc = records.filter((r) => typeof r.kmPerLiter === 'number');
    const latestCalc = withCalc[withCalc.length - 1];
    const latestMileage = [...records].reverse().find((r) => r.mileage !== undefined)?.mileage;

    byVehicle[vehicle] = {
      vehicle,
      records,
      latestMileage,
      latestKmPerLiter: latestCalc?.kmPerLiter,
      avgKmPerLiter:
        totalDistanceKm > 0 && totalLitersForAvg > 0
          ? Number((totalDistanceKm / totalLitersForAvg).toFixed(2))
          : undefined,
      avgCostPerKm:
        totalDistanceWithCost > 0 && totalCostForAvg > 0
          ? Number((totalCostForAvg / totalDistanceWithCost).toFixed(2))
          : undefined,
      totalDistanceKm: Math.round(totalDistanceKm),
      totalLitersForAvg: Number(totalLitersForAvg.toFixed(2)),
      totalFuelCost: Math.round(totalFuelCost),
    };
  }

  const vehiclesWithData = (['機車', '汽車'] as VehicleType[]).filter(
    (v) => byVehicle[v].records.length > 0
  );

  return { byLogId, byVehicle, vehiclesWithData };
}
