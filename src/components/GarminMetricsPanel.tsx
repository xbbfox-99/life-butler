import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import type { GarminTrackPoint, GarminWorkoutMetrics } from '../types/butler';
import { GarminRouteMap } from './GarminRouteMap';

interface GarminMetricsPanelProps {
  title: string;
  workoutDate: string;
  durationMin: number;
  metrics: GarminWorkoutMetrics;
  sportName?: string;
  canLoadSeries?: boolean;
  loadingSeries?: boolean;
  seriesError?: string | null;
  onLoadSeries?: () => void;
}

type SeriesMetricKey = 'hr' | 'cad' | 'spd' | 'alt' | 'pwr';

interface SeriesChannel {
  key: SeriesMetricKey;
  label: string;
  unit: string;
  color: string;
  formatValue: (v: number) => string;
  points: { t: number; value: number; raw: GarminTrackPoint }[];
}

const HR_ZONE_META = [
  { label: 'Z1 熱身', color: '#94A3B8' },
  { label: 'Z2 燃脂', color: '#3B82F6' },
  { label: 'Z3 有氧', color: '#22C55E' },
  { label: 'Z4 閾值', color: '#F97316' },
  { label: 'Z5 極限', color: '#EF4444' },
];

function formatDurationShort(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return `${h}h${String(rm).padStart(2, '0')}m`;
  }
  if (m === 0) return `${rem}s`;
  return rem > 0 ? `${m}m${String(rem).padStart(2, '0')}s` : `${m}m`;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function kmhToPaceLabel(kmh: number): string {
  if (!kmh || kmh <= 0.5) return '—';
  const secPerKm = Math.round(3600 / kmh);
  if (secPerKm <= 0 || secPerKm > 3600) return '—';
  const mm = Math.floor(secPerKm / 60);
  const ss = String(secPerKm % 60).padStart(2, '0');
  return `${mm}'${ss}"/km`;
}

function InteractiveSeriesChart({
  channels,
  isPaceSport,
  onScrubTimeChange,
}: {
  channels: SeriesChannel[];
  isPaceSport: boolean;
  onScrubTimeChange?: (t: number | null) => void;
}) {
  const [activeKey, setActiveKey] = useState<SeriesMetricKey>(channels[0]?.key || 'hr');
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const channel = useMemo(
    () => channels.find((c) => c.key === activeKey) || channels[0],
    [channels, activeKey]
  );

  useEffect(() => {
    setScrubIdx(null);
    onScrubTimeChange?.(null);
  }, [channel?.key, onScrubTimeChange]);

  if (!channel || channel.points.length < 2) return null;

  const width = 440;
  const height = 164;
  const padLeft = 40;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const pts = channel.points;
  const vals = pts.map((p) => p.value);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const avgVal = vals.reduce((a, b) => a + b, 0) / vals.length;

  const spread = maxVal - minVal;
  const padVal = spread === 0 ? Math.max(1, maxVal * 0.08) : spread * 0.14;
  const minY = channel.key === 'alt' ? minVal - padVal : Math.max(0, minVal - padVal);
  const maxY = maxVal + padVal;
  const rangeY = maxY - minY || 1;

  const minT = pts[0].t;
  const maxT = pts[pts.length - 1].t;
  const rangeT = maxT - minT || 1;

  const coords = pts.map((p, idx) => {
    const x =
      rangeT > 0
        ? padLeft + ((p.t - minT) / rangeT) * plotW
        : padLeft + (idx / Math.max(1, pts.length - 1)) * plotW;
    const y = padTop + plotH - ((p.value - minY) / rangeY) * plotH;
    return { ...p, x, y };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const yTicks = [0, 0.5, 1].map((ratio) => {
    const v = minY + rangeY * ratio;
    return {
      y: padTop + plotH - ratio * plotH,
      label:
        channel.key === 'spd' && isPaceSport
          ? kmhToPaceLabel(v).replace('/km', '')
          : channel.key === 'alt' || channel.key === 'spd'
            ? v.toFixed(0)
            : String(Math.round(v)),
    };
  });

  const xTicks = [
    { x: padLeft, label: formatClock(minT) },
    { x: padLeft + plotW / 2, label: formatClock(minT + rangeT / 2) },
    { x: padLeft + plotW, label: formatClock(maxT) },
  ];

  const activePoint =
    scrubIdx !== null && coords[scrubIdx] ? coords[scrubIdx] : null;
  const gradId = `garmin-grad-${channel.key}-${Math.round(maxT)}`;

  function updateScrubFromClientX(clientX: number) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * width;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < coords.length; i += 1) {
      const d = Math.abs(coords[i].x - svgX);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    setScrubIdx(bestIdx);
    onScrubTimeChange?.(coords[bestIdx]?.t ?? null);
  }

  return (
    <div
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 12,
        padding: '10px 10px 8px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      {/* Metric switcher pills */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {channels.map((c) => {
          const active = c.key === channel.key;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => setActiveKey(c.key)}
              style={{
                border: active ? `1.5px solid ${c.color}` : '1px solid var(--border-strong)',
                background: active ? `${c.color}18` : 'var(--surface-subtle)',
                color: active ? c.color : 'var(--ink-muted)',
                fontWeight: active ? 700 : 600,
                fontSize: 12,
                padding: '4px 10px',
                borderRadius: 999,
                cursor: 'pointer',
              }}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      {/* Live readout bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          background: 'var(--surface-subtle)',
          borderRadius: 9,
          padding: '6px 10px',
          fontSize: 12,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {activePoint ? (
          <>
            <span style={{ color: 'var(--ink-muted)', fontWeight: 600 }}>
              ⏱ {formatClock(activePoint.t)}
            </span>
            <span style={{ color: channel.color, fontWeight: 800, fontSize: 13.5 }}>
              {channel.formatValue(activePoint.value)}
            </span>
            <span
              style={{
                color: 'var(--ink-muted)',
                fontSize: 11.5,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {[
                channel.key !== 'hr' && activePoint.raw.hr ? `心率 ${activePoint.raw.hr}` : '',
                channel.key !== 'cad' && activePoint.raw.cad ? `步頻 ${activePoint.raw.cad}` : '',
                channel.key !== 'spd' && activePoint.raw.spd
                  ? isPaceSport
                    ? kmhToPaceLabel(activePoint.raw.spd)
                    : `${activePoint.raw.spd} km/h`
                  : '',
              ]
                .filter(Boolean)
                .slice(0, 2)
                .join(' · ') || '左右滑動查看變化'}
            </span>
          </>
        ) : (
          <>
            <span style={{ color: 'var(--ink-muted)' }}>
              平均 <strong style={{ color: channel.color }}>{channel.formatValue(avgVal)}</strong>
            </span>
            <span style={{ color: 'var(--ink-muted)' }}>
              最高 <strong style={{ color: 'var(--ink)' }}>{channel.formatValue(maxVal)}</strong>
            </span>
            <span style={{ color: 'var(--ink-faint)', fontSize: 11 }}>
              在圖上滑動看各時間點
            </span>
          </>
        )}
      </div>

      {/* Interactive SVG Area/Line Chart */}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        style={{
          width: '100%',
          height: 'auto',
          display: 'block',
          touchAction: 'pan-y',
          userSelect: 'none',
          cursor: 'crosshair',
        }}
        role="img"
        aria-label={`${channel.label}變化圖`}
        onPointerDown={(e) => {
          updateScrubFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === 'touch') {
            updateScrubFromClientX(e.clientX);
          }
        }}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={channel.color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={channel.color} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines + Y labels */}
        {yTicks.map((tick, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={tick.y}
              y2={tick.y}
              stroke="var(--border)"
              strokeDasharray={i === 0 ? undefined : '3 3'}
            />
            <text
              x={padLeft - 6}
              y={tick.y + 3.5}
              textAnchor="end"
              fontSize="10"
              fill="var(--ink-faint)"
            >
              {tick.label}
            </text>
          </g>
        ))}

        {/* Area & Line */}
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={channel.color}
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* X axis time labels */}
        {xTicks.map((xt, i) => (
          <text
            key={i}
            x={xt.x}
            y={height - 6}
            textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}
            fontSize="10"
            fill="var(--ink-faint)"
          >
            {xt.label}
          </text>
        ))}

        {/* Scrub vertical guide & active dot */}
        {activePoint && (
          <g>
            <line
              x1={activePoint.x}
              x2={activePoint.x}
              y1={padTop}
              y2={padTop + plotH}
              stroke={channel.color}
              strokeWidth="1.2"
              strokeDasharray="3 2"
            />
            <circle
              cx={activePoint.x}
              cy={activePoint.y}
              r="5"
              fill={channel.color}
              stroke="var(--surface)"
              strokeWidth="2"
            />
          </g>
        )}
      </svg>
    </div>
  );
}

export function GarminMetricsPanel({
  title,
  workoutDate,
  durationMin,
  metrics,
  sportName = '',
  canLoadSeries = false,
  loadingSeries = false,
  seriesError = null,
  onLoadSeries,
}: GarminMetricsPanelProps) {
  const autoRequestedRef = useRef(false);
  const [scrubTimeSec, setScrubTimeSec] = useState<number | null>(null);

  // Automatically fetch FIT curve once when user expands a Garmin workout card
  useEffect(() => {
    if (
      !metrics.series &&
      canLoadSeries &&
      onLoadSeries &&
      !loadingSeries &&
      !seriesError &&
      !autoRequestedRef.current
    ) {
      autoRequestedRef.current = true;
      onLoadSeries();
    }
  }, [metrics.series, canLoadSeries, onLoadSeries, loadingSeries, seriesError]);

  const isPaceSport = /(跑|快走|健行)/.test(sportName) || /(run|walk|hik)/.test(metrics.typeKey || '');
  const cadUnit = metrics.seriesCadenceUnit || metrics.cadenceUnit || 'spm';

  const channels = useMemo<SeriesChannel[]>(() => {
    const pts = metrics.series || [];
    if (pts.length < 2) return [];

    const list: SeriesChannel[] = [];

    const hrPts = pts
      .filter((p): p is GarminTrackPoint & { hr: number } => typeof p.hr === 'number' && p.hr > 0)
      .map((p) => ({ t: p.t, value: p.hr, raw: p }));
    if (hrPts.length >= 2) {
      list.push({
        key: 'hr',
        label: '心率',
        unit: 'bpm',
        color: '#EF4444',
        formatValue: (v) => `${Math.round(v)} bpm`,
        points: hrPts,
      });
    }

    const cadPts = pts
      .filter((p): p is GarminTrackPoint & { cad: number } => typeof p.cad === 'number' && p.cad > 0)
      .map((p) => ({ t: p.t, value: p.cad, raw: p }));
    if (cadPts.length >= 2) {
      list.push({
        key: 'cad',
        label: cadUnit === 'rpm' ? '踏頻' : '步頻',
        unit: cadUnit,
        color: '#8B5CF6',
        formatValue: (v) => `${Math.round(v)} ${cadUnit}`,
        points: cadPts,
      });
    }

    const spdPts = pts
      .filter((p): p is GarminTrackPoint & { spd: number } => typeof p.spd === 'number' && p.spd > 0.5)
      .map((p) => ({ t: p.t, value: p.spd, raw: p }));
    if (spdPts.length >= 2) {
      list.push({
        key: 'spd',
        label: isPaceSport ? '配速' : '速度',
        unit: isPaceSport ? '/km' : 'km/h',
        color: '#3B82F6',
        formatValue: (v) => (isPaceSport ? kmhToPaceLabel(v) : `${v.toFixed(1)} km/h`),
        points: spdPts,
      });
    }

    const altPts = pts
      .filter((p): p is GarminTrackPoint & { alt: number } => typeof p.alt === 'number')
      .map((p) => ({ t: p.t, value: p.alt, raw: p }));
    if (altPts.length >= 2) {
      list.push({
        key: 'alt',
        label: '海拔',
        unit: 'm',
        color: '#10B981',
        formatValue: (v) => `${Math.round(v)} m`,
        points: altPts,
      });
    }

    const pwrPts = pts
      .filter((p): p is GarminTrackPoint & { pwr: number } => typeof p.pwr === 'number' && p.pwr > 0)
      .map((p) => ({ t: p.t, value: p.pwr, raw: p }));
    if (pwrPts.length >= 2) {
      list.push({
        key: 'pwr',
        label: '功率',
        unit: 'W',
        color: '#F59E0B',
        formatValue: (v) => `${Math.round(v)} W`,
        points: pwrPts,
      });
    }

    return list;
  }, [metrics.series, cadUnit, isPaceSport]);

  const tiles: { label: string; value: string; sub?: string }[] = [];

  if (metrics.averageHR) {
    tiles.push({
      label: '平均心率',
      value: `${metrics.averageHR} bpm`,
      sub: metrics.maxHR ? `最高 ${metrics.maxHR} bpm` : undefined,
    });
  } else if (metrics.maxHR) {
    tiles.push({
      label: '最高心率',
      value: `${metrics.maxHR} bpm`,
    });
  }

  if (metrics.avgPaceLabel) {
    tiles.push({
      label: '平均配速',
      value: metrics.avgPaceLabel,
      sub: metrics.bestPaceLabel ? `最快 ${metrics.bestPaceLabel}` : undefined,
    });
  } else if (metrics.avgSpeedKmh) {
    tiles.push({
      label: '平均速度',
      value: `${metrics.avgSpeedKmh} km/h`,
      sub: metrics.maxSpeedKmh ? `極速 ${metrics.maxSpeedKmh} km/h` : undefined,
    });
  }

  if (metrics.aerobicTE || metrics.anaerobicTE) {
    const teMain = [
      metrics.aerobicTE ? `有氧 ${metrics.aerobicTE}` : '',
      metrics.anaerobicTE ? `無氧 ${metrics.anaerobicTE}` : '',
    ]
      .filter(Boolean)
      .join(' / ');
    tiles.push({
      label: '訓練效果',
      value: teMain,
      sub: metrics.trainingEffectLabel || undefined,
    });
  }

  if (metrics.trainingLoad) {
    tiles.push({
      label: '訓練負荷',
      value: `${metrics.trainingLoad}`,
      sub: metrics.vo2Max ? `VO2 Max ${metrics.vo2Max}` : undefined,
    });
  } else if (metrics.vo2Max) {
    tiles.push({
      label: 'VO2 Max',
      value: `${metrics.vo2Max}`,
    });
  }

  if (metrics.avgCadence) {
    tiles.push({
      label: metrics.cadenceUnit === 'rpm' ? '平均踏頻' : '平均步頻',
      value: `${metrics.avgCadence} ${metrics.cadenceUnit || 'spm'}`,
      sub: metrics.maxCadence ? `最高 ${metrics.maxCadence}` : undefined,
    });
  }

  if (metrics.avgPowerW) {
    tiles.push({
      label: '平均功率',
      value: `${metrics.avgPowerW} W`,
      sub: metrics.maxPowerW ? `最大 ${metrics.maxPowerW} W` : undefined,
    });
  }

  if (metrics.elevationGainM || metrics.elevationLossM) {
    tiles.push({
      label: '海拔變化',
      value: metrics.elevationGainM ? `+${metrics.elevationGainM} m` : '0 m',
      sub: metrics.elevationLossM ? `下降 ${metrics.elevationLossM} m` : undefined,
    });
  }

  if (metrics.avgStrideLengthCm) {
    tiles.push({
      label: '平均步幅',
      value: `${metrics.avgStrideLengthCm} cm`,
      sub: metrics.avgGroundContactTimeMs ? `觸地 ${metrics.avgGroundContactTimeMs} ms` : undefined,
    });
  } else if (metrics.avgGroundContactTimeMs) {
    tiles.push({
      label: '觸地時間',
      value: `${metrics.avgGroundContactTimeMs} ms`,
      sub: metrics.avgVerticalOscillationCm
        ? `振幅 ${metrics.avgVerticalOscillationCm} cm`
        : undefined,
    });
  }

  if (metrics.steps) {
    tiles.push({
      label: '本次步數',
      value: `${metrics.steps.toLocaleString()} 步`,
    });
  }

  if (metrics.waterEstimatedMl) {
    tiles.push({
      label: '預估流汗',
      value: `${metrics.waterEstimatedMl} ml`,
    });
  }

  if (
    metrics.movingDurationSec &&
    metrics.durationSec &&
    Math.abs(metrics.durationSec - metrics.movingDurationSec) >= 30
  ) {
    tiles.push({
      label: '移動時間',
      value: formatDurationShort(metrics.movingDurationSec),
      sub: `總計 ${formatDurationShort(metrics.durationSec)}`,
    });
  }

  const zones = metrics.hrZonesSec;
  const totalZoneSec = zones ? zones.reduce((sum, s) => sum + s, 0) : 0;

  return (
    <div
      style={{
        marginTop: 8,
        padding: 12,
        borderRadius: 14,
        background: 'var(--surface-subtle)',
        border: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          fontSize: 12,
          fontWeight: 700,
          color: 'var(--ink-muted)',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Activity size={14} style={{ color: 'var(--brand)' }} />
          Garmin 單次運動表現
        </span>
        {metrics.startTime && (
          <span style={{ fontWeight: 500 }}>開始 {metrics.startTime}</span>
        )}
      </div>

      {/* GPS Route Map (outdoor GPS workouts) */}
      {metrics.series && metrics.series.length >= 2 && (
        metrics.series.some((p) => typeof p.lat === 'number' && typeof p.lng === 'number') ? (
          <GarminRouteMap
            title={title}
            workoutDate={workoutDate}
            sportName={sportName || '有氧運動'}
            durationMin={durationMin}
            metrics={metrics}
            startTime={metrics.startTime}
            series={metrics.series}
            activeTimeSec={scrubTimeSec}
          />
        ) : (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '8px 10px',
              borderRadius: 11,
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              fontSize: 11.5,
              color: 'var(--ink-muted)',
            }}
          >
            <span>📍 此筆紀錄無 GPS 路線（室內運動或尚未抓到定位）</span>
            {canLoadSeries && onLoadSeries && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '3px 8px', fontSize: 11, minHeight: 24, flexShrink: 0 }}
                disabled={loadingSeries}
                onClick={onLoadSeries}
              >
                <RefreshCw size={11} /> 重抓軌跡
              </button>
            )}
          </div>
        )
      )}

      {/* Interactive HR / Cadence / Pace / Elevation Charts */}
      {channels.length > 0 ? (
        <InteractiveSeriesChart
          channels={channels}
          isPaceSport={isPaceSport}
          onScrubTimeChange={setScrubTimeSec}
        />
      ) : loadingSeries ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            padding: '14px 12px',
            borderRadius: 12,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            fontSize: 12.5,
            color: 'var(--ink-muted)',
          }}
        >
          <RefreshCw size={14} style={{ animation: 'spin 0.9s linear infinite', color: 'var(--brand)' }} />
          <span>正在從 Garmin 下載路線與心率／步頻曲線…</span>
        </div>
      ) : seriesError ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: '10px 12px',
            borderRadius: 12,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            fontSize: 12,
            color: 'var(--danger)',
          }}
        >
          <span>{seriesError}</span>
          {canLoadSeries && onLoadSeries && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={onLoadSeries}
            >
              <RefreshCw size={12} /> 重新載入變化圖
            </button>
          )}
        </div>
      ) : canLoadSeries && onLoadSeries ? (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onLoadSeries}
          style={{ alignSelf: 'flex-start' }}
        >
          <Activity size={13} /> 載入心率／步頻變化圖
        </button>
      ) : null}

      {/* Summary metric tiles */}
      {tiles.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 8,
          }}
        >
          {tiles.map((t) => (
            <div
              key={t.label}
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 11,
                padding: '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
              }}
            >
              <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{t.label}</span>
              <span
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: 'var(--ink)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {t.value}
              </span>
              {t.sub && (
                <span style={{ fontSize: 11, color: 'var(--ink-faint)' }}>{t.sub}</span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Z1-Z5 HR Zones */}
      {zones && totalZoneSec > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-muted)' }}>
            心率區間分佈（Z1～Z5）
          </div>
          <div
            style={{
              display: 'flex',
              height: 10,
              borderRadius: 999,
              overflow: 'hidden',
              background: 'var(--border)',
              gap: 1.5,
            }}
          >
            {zones.map((sec, idx) => {
              const pct = (sec / totalZoneSec) * 100;
              if (pct < 0.5) return null;
              return (
                <div
                  key={HR_ZONE_META[idx].label}
                  style={{
                    width: `${pct}%`,
                    background: HR_ZONE_META[idx].color,
                  }}
                  title={`${HR_ZONE_META[idx].label}: ${formatDurationShort(sec)} (${Math.round(pct)}%)`}
                />
              );
            })}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {zones.map((sec, idx) => {
              if (sec <= 0) return null;
              const pct = Math.round((sec / totalZoneSec) * 100);
              return (
                <span
                  key={HR_ZONE_META[idx].label}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    padding: '2px 7px',
                    borderRadius: 8,
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    color: 'var(--ink-muted)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      background: HR_ZONE_META[idx].color,
                      flexShrink: 0,
                    }}
                  />
                  <span>{HR_ZONE_META[idx].label}</span>
                  <strong style={{ color: 'var(--ink)' }}>{formatDurationShort(sec)}</strong>
                  <span>({pct}%)</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
