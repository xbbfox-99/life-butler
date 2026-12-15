import { useState } from 'react';
import { Calculator, RotateCcw } from 'lucide-react';
import { fromKg, toKg } from '../data/exerciseCatalog';
import type { WeightUnit } from '../types/butler';

interface BarbellMixCalculatorProps {
  setCount: number;
  onApply: (targetSetIdx: number | 'all', weight: number, unit: WeightUnit) => void;
}

const BAR_PRESETS: { label: string; value: number; unit: WeightUnit }[] = [
  { label: '20kg 奧槓', value: 20, unit: 'kg' },
  { label: '15kg 槓', value: 15, unit: 'kg' },
  { label: '45lb 槓', value: 45, unit: 'lb' },
  { label: '無槓 0', value: 0, unit: 'kg' },
];

export function BarbellMixCalculator({ setCount, onApply }: BarbellMixCalculatorProps) {
  const [barWeight, setBarWeight] = useState('20');
  const [barUnit, setBarUnit] = useState<WeightUnit>('kg');
  const [plateWeight, setPlateWeight] = useState('');
  const [plateUnit, setPlateUnit] = useState<WeightUnit>('lb');
  const [plateMode, setPlateMode] = useState<'perSide' | 'total'>('perSide');
  const [targetIdx, setTargetIdx] = useState<number | 'all'>(0);

  const safeTarget: number | 'all' =
    targetIdx === 'all' ? 'all' : Math.min(targetIdx, Math.max(0, setCount - 1));

  const barNum = Number(barWeight) || 0;
  const plateNum = Number(plateWeight) || 0;
  const barKg = toKg(barNum, barUnit);
  const plateTotalRaw = plateMode === 'perSide' ? plateNum * 2 : plateNum;
  const plateKg = toKg(plateTotalRaw, plateUnit);
  const totalKg = Number((barKg + plateKg).toFixed(1));
  const totalLb = fromKg(totalKg, 'lb');

  const quickPlates = plateUnit === 'lb' ? [2.5, 5, 10, 25, 45] : [1.25, 2.5, 5, 10, 20];

  function addPlate(delta: number) {
    const next = Number(((Number(plateWeight) || 0) + delta).toFixed(2));
    setPlateWeight(String(next));
  }

  return (
    <div
      style={{
        background: 'var(--brand-soft)',
        border: '1px solid color-mix(in srgb, var(--brand) 25%, transparent)',
        borderRadius: 12,
        padding: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 9,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 12,
          fontWeight: 700,
          color: 'var(--brand)',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Calculator size={13} /> 槓鈴＋槓片混合換算（KG／LB 混搭）
        </span>
      </div>

      {/* Bar weight row */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink)' }}>1. 槓身重量</span>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {BAR_PRESETS.map((bp) => {
              const active = barNum === bp.value && barUnit === bp.unit;
              return (
                <button
                  key={bp.label}
                  type="button"
                  onClick={() => {
                    setBarWeight(String(bp.value));
                    setBarUnit(bp.unit);
                  }}
                  style={{
                    fontSize: 11,
                    padding: '2px 7px',
                    borderRadius: 999,
                    border: active ? '1.5px solid var(--brand)' : '1px solid var(--border-strong)',
                    background: active ? 'var(--brand)' : 'var(--surface)',
                    color: active ? '#fff' : 'var(--ink-muted)',
                    fontWeight: 600,
                  }}
                >
                  {bp.label}
                </button>
              );
            })}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input
            type="number"
            inputMode="decimal"
            step="0.5"
            className="input"
            style={{ flex: 1, padding: '6px 10px', background: 'var(--surface)' }}
            value={barWeight}
            onChange={(e) => setBarWeight(e.target.value)}
            placeholder="20"
            aria-label="槓身重量"
          />
          <div className="unit-toggle" role="group" aria-label="槓身單位">
            <button
              type="button"
              className={`unit-opt ${barUnit === 'kg' ? 'active' : ''}`}
              onClick={() => setBarUnit('kg')}
            >
              KG
            </button>
            <button
              type="button"
              className={`unit-opt ${barUnit === 'lb' ? 'active' : ''}`}
              onClick={() => setBarUnit('lb')}
            >
              LB
            </button>
          </div>
        </div>
      </div>

      {/* Plates weight row */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink)' }}>2. 槓片重量</span>
          <div className="unit-toggle" role="group" aria-label="槓片計算方式">
            <button
              type="button"
              className={`unit-opt ${plateMode === 'perSide' ? 'active' : ''}`}
              onClick={() => setPlateMode('perSide')}
            >
              單邊 ×2
            </button>
            <button
              type="button"
              className={`unit-opt ${plateMode === 'total' ? 'active' : ''}`}
              onClick={() => setPlateMode('total')}
            >
              雙邊總重
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input
            type="number"
            inputMode="decimal"
            step="0.5"
            className="input"
            style={{ flex: 1, padding: '6px 10px', background: 'var(--surface)' }}
            value={plateWeight}
            onChange={(e) => setPlateWeight(e.target.value)}
            placeholder={plateMode === 'perSide' ? '輸入單邊槓片（例：25）' : '輸入雙邊總片重'}
            aria-label="槓片重量"
          />
          <div className="unit-toggle" role="group" aria-label="槓片單位">
            <button
              type="button"
              className={`unit-opt ${plateUnit === 'kg' ? 'active' : ''}`}
              onClick={() => setPlateUnit('kg')}
            >
              KG
            </button>
            <button
              type="button"
              className={`unit-opt ${plateUnit === 'lb' ? 'active' : ''}`}
              onClick={() => setPlateUnit('lb')}
            >
              LB
            </button>
          </div>
        </div>

        {/* Quick plate adder buttons */}
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
          {quickPlates.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => addPlate(p)}
              style={{
                fontSize: 11,
                padding: '3px 8px',
                borderRadius: 8,
                border: '1px solid var(--border-strong)',
                background: 'var(--surface)',
                color: 'var(--ink)',
                fontWeight: 600,
              }}
            >
              +{p}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setPlateWeight('')}
            style={{
              fontSize: 11,
              padding: '3px 7px',
              borderRadius: 8,
              border: '1px solid var(--border-strong)',
              background: 'var(--surface)',
              color: 'var(--ink-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
            }}
            title="清零槓片"
          >
            <RotateCcw size={10} /> 歸零
          </button>
        </div>
      </div>

      {/* Live Result + Apply to set */}
      <div
        style={{
          background: 'var(--surface)',
          borderRadius: 10,
          padding: '8px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--brand)' }}>
            總重：{totalKg} kg（{totalLb} lb）
          </span>
          <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            槓 {barNum}
            {barUnit} + 片 {plateTotalRaw}
            {plateUnit}
          </span>
        </div>

        {/* Target set picker */}
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 11, color: 'var(--ink-muted)', marginRight: 2 }}>填入：</span>
          {Array.from({ length: setCount }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setTargetIdx(i)}
              style={{
                fontSize: 11,
                padding: '2px 7px',
                borderRadius: 999,
                border: safeTarget === i ? '1.5px solid var(--brand)' : '1px solid var(--border-strong)',
                background: safeTarget === i ? 'var(--brand)' : 'var(--surface-subtle)',
                color: safeTarget === i ? '#fff' : 'var(--ink-muted)',
                fontWeight: 600,
              }}
            >
              第{i + 1}組
            </button>
          ))}
          <button
            type="button"
            onClick={() => setTargetIdx('all')}
            style={{
              fontSize: 11,
              padding: '2px 7px',
              borderRadius: 999,
              border: safeTarget === 'all' ? '1.5px solid var(--brand)' : '1px solid var(--border-strong)',
              background: safeTarget === 'all' ? 'var(--brand)' : 'var(--surface-subtle)',
              color: safeTarget === 'all' ? '#fff' : 'var(--ink-muted)',
              fontWeight: 600,
            }}
          >
            全部
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ minHeight: 30, fontSize: 12 }}
            onClick={() => onApply(safeTarget, totalKg, 'kg')}
          >
            帶入 {totalKg} kg
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ minHeight: 30, fontSize: 12 }}
            onClick={() => onApply(safeTarget, totalLb, 'lb')}
          >
            帶入 {totalLb} lb
          </button>
        </div>
      </div>
    </div>
  );
}
