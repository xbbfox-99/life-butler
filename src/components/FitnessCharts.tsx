import { useMemo, useState } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { fromKg, getDisplayWeight, getExerciseTopSet } from '../data/exerciseCatalog';
import type { FitnessLog, WeightUnit } from '../types/butler';

interface FitnessChartsProps {
  logs: FitnessLog[];
}

interface ChartPoint {
  date: string;
  value: number;
  label: string;
  detail: string;
}

function LineChartSvg({
  points,
  unit,
  strokeColor,
  selectedIndex,
  onSelectIndex,
}: {
  points: ChartPoint[];
  unit: string;
  strokeColor: string;
  selectedIndex: number;
  onSelectIndex: (idx: number) => void;
}) {
  if (points.length === 0) {
    return (
      <div className="empty-state" style={{ padding: '20px 12px' }}>
        目前紀錄不足，新增 1 筆以上資料即可繪製折線圖
      </div>
    );
  }

  const width = 460;
  const height = 190;
  const padLeft = 44;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const values = points.map((p) => p.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const spread = rawMax - rawMin;
  const padding = spread === 0 ? Math.max(1, rawMax * 0.05) : spread * 0.2;
  const minY = Math.max(0, rawMin - padding);
  const maxY = rawMax + padding;
  const rangeY = maxY - minY || 1;

  const coords = points.map((pt, i) => {
    const x =
      points.length === 1
        ? padLeft + plotW / 2
        : padLeft + (i / (points.length - 1)) * plotW;
    const y = padTop + plotH - ((pt.value - minY) / rangeY) * plotH;
    return { ...pt, x, y };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const yTicks = [0, 0.5, 1].map((t) => {
    const val = minY + rangeY * t;
    const y = padTop + plotH - t * plotH;
    return { val: Number(val.toFixed(1)), y };
  });

  const activeIdx = Math.min(Math.max(selectedIndex, 0), coords.length - 1);
  const active = coords[activeIdx];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          background: 'var(--surface-subtle)',
          borderRadius: 10,
          padding: '8px 12px',
          fontSize: 13,
        }}
      >
        <span style={{ color: 'var(--ink-muted)', flexShrink: 0 }}>{active.date}</span>
        <span style={{ fontWeight: 700, color: strokeColor, flexShrink: 0 }}>
          {active.value} {unit}
        </span>
        <span
          style={{
            color: 'var(--ink-muted)',
            fontSize: 12,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {active.detail}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
        role="img"
        aria-label="數據變化折線圖"
      >
        <defs>
          <linearGradient id={`grad-${unit}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {yTicks.map((tick, idx) => (
          <g key={idx}>
            <line
              x1={padLeft}
              y1={tick.y}
              x2={width - padRight}
              y2={tick.y}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
            <text
              x={padLeft - 6}
              y={tick.y + 4}
              textAnchor="end"
              fill="var(--ink-muted)"
              fontSize="12"
            >
              {tick.val}
            </text>
          </g>
        ))}

        {areaPath && <path d={areaPath} fill={`url(#grad-${unit})`} />}

        {coords.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {coords.map((c, idx) => {
          const isSelected = idx === activeIdx;
          const showLabel =
            coords.length <= 6 ||
            idx === 0 ||
            idx === coords.length - 1 ||
            idx === activeIdx;
          return (
            <g
              key={`${c.date}-${idx}`}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelectIndex(idx)}
            >
              <circle cx={c.x} cy={c.y} r="14" fill="transparent" />
              <circle
                cx={c.x}
                cy={c.y}
                r={isSelected ? 6 : 4.2}
                fill={isSelected ? strokeColor : 'var(--surface)'}
                stroke={strokeColor}
                strokeWidth="2.4"
              />
              {showLabel && (
                <text
                  x={c.x}
                  y={height - 8}
                  textAnchor="middle"
                  fill={isSelected ? 'var(--ink)' : 'var(--ink-muted)'}
                  fontWeight={isSelected ? '700' : '400'}
                  fontSize="12"
                >
                  {c.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function FitnessCharts({ logs }: FitnessChartsProps) {
  const [chartTab, setChartTab] = useState<'weight' | 'strength'>('weight');
  const [displayUnit, setDisplayUnit] = useState<WeightUnit>('kg');
  const [selectedExercise, setSelectedExercise] = useState<string>('');
  const [selectedIdx, setSelectedIdx] = useState<number>(999);

  const chronoLogs = useMemo(
    () => [...logs].sort((a, b) => a.workoutDate.localeCompare(b.workoutDate)),
    [logs]
  );

  const weightPoints = useMemo<ChartPoint[]>(() => {
    return chronoLogs
      .filter((l) => typeof l.bodyWeightKg === 'number')
      .map((l) => ({
        date: l.workoutDate,
        value: l.bodyWeightKg!,
        label: l.workoutDate.slice(5),
        detail: l.title,
      }));
  }, [chronoLogs]);

  const trackedExercises = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of chronoLogs) {
      if (l.focusArea === '有氧') continue;
      for (const ex of l.exercises) {
        if (getDisplayWeight(ex).kg > 0) {
          counts.set(ex.name, (counts.get(ex.name) || 0) + 1);
        }
      }
    }
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const recurring = sorted.filter(([, count]) => count >= 2);
    const list = recurring.length > 0 ? recurring : sorted.slice(0, 6);
    return list.map(([name, count]) => ({ name, count }));
  }, [chronoLogs]);

  const activeExercise =
    selectedExercise && trackedExercises.some((e) => e.name === selectedExercise)
      ? selectedExercise
      : trackedExercises[0]?.name || '';

  const strengthPoints = useMemo<ChartPoint[]>(() => {
    if (!activeExercise) return [];
    const pts: ChartPoint[] = [];
    for (const l of chronoLogs) {
      const matching = l.exercises.filter(
        (e) => e.name === activeExercise && getDisplayWeight(e).kg > 0
      );
      if (matching.length === 0) continue;
      const top = matching.reduce((best, cur) =>
        getDisplayWeight(cur).kg > getDisplayWeight(best).kg ? cur : best
      );
      const topInfo = getExerciseTopSet(top);
      const plotted = fromKg(topInfo.kg, displayUnit);
      const est1Rm = Math.round(plotted * (1 + topInfo.reps / 30));
      pts.push({
        date: l.workoutDate,
        value: plotted,
        label: l.workoutDate.slice(5),
        detail: `最重 ${topInfo.reps}下（共${topInfo.totalSets}組）· 估1RM ${est1Rm}${displayUnit}`,
      });
    }
    return pts;
  }, [chronoLogs, activeExercise, displayUnit]);

  const activeUnit = chartTab === 'weight' ? 'kg' : displayUnit;
  const activePoints = chartTab === 'weight' ? weightPoints : strengthPoints;
  const delta =
    activePoints.length >= 2
      ? Number((activePoints[activePoints.length - 1].value - activePoints[0].value).toFixed(1))
      : null;

  return (
    <section className="card" aria-label="體重與重訓趨勢折線圖">
      <div className="section-header" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`chip ${chartTab === 'weight' ? 'active' : ''}`}
            onClick={() => {
              setChartTab('weight');
              setSelectedIdx(999);
            }}
          >
            體重折線圖
          </button>
          <button
            type="button"
            className={`chip ${chartTab === 'strength' ? 'active' : ''}`}
            onClick={() => {
              setChartTab('strength');
              setSelectedIdx(999);
            }}
          >
            重訓進步圖
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {delta !== null && (
            <span
              className="badge badge-fit"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              {delta >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
              {delta > 0 ? `+${delta}` : delta} {activeUnit}
            </span>
          )}
        </div>
      </div>

      {chartTab === 'strength' && trackedExercises.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <select
            className="select"
            aria-label="選擇追蹤動作"
            style={{ flex: 1, padding: '7px 11px', fontSize: 13, fontWeight: 600 }}
            value={activeExercise}
            onChange={(e) => {
              setSelectedExercise(e.target.value);
              setSelectedIdx(999);
            }}
          >
            {trackedExercises.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name}（{item.count} 次紀錄）
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ minHeight: 34, padding: '0 10px', flexShrink: 0 }}
            onClick={() => setDisplayUnit((u) => (u === 'kg' ? 'lb' : 'kg'))}
            title="切換折線圖重量顯示單位"
          >
            {displayUnit.toUpperCase()}
          </button>
        </div>
      )}

      <LineChartSvg
        points={activePoints}
        unit={activeUnit}
        strokeColor={chartTab === 'weight' ? 'var(--brand)' : 'var(--fit-accent)'}
        selectedIndex={selectedIdx}
        onSelectIndex={setSelectedIdx}
      />
    </section>
  );
}
