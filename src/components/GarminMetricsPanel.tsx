import type { GarminWorkoutMetrics } from '../types/butler';

interface GarminMetricsPanelProps {
  metrics: GarminWorkoutMetrics;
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

export function GarminMetricsPanel({ metrics }: GarminMetricsPanelProps) {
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

  if (metrics.movingDurationSec && metrics.durationSec && Math.abs(metrics.durationSec - metrics.movingDurationSec) >= 30) {
    tiles.push({
      label: '移動時間',
      value: formatDurationShort(metrics.movingDurationSec),
      sub: `總計 ${formatDurationShort(metrics.durationSec)}`,
    });
  }

  const zones = metrics.hrZonesSec;
  const totalZoneSec = zones ? zones.reduce((sum, s) => sum + s, 0) : 0;

  if (tiles.length === 0 && totalZoneSec === 0) {
    return null;
  }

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
        <span>⌚ Garmin 單次運動表現</span>
        {metrics.startTime && (
          <span style={{ fontWeight: 500 }}>開始時間 {metrics.startTime}</span>
        )}
      </div>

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
