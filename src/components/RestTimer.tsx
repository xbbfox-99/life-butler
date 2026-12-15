import { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Timer, Volume2, VolumeX } from 'lucide-react';

export interface RestTimerController {
  durationSec: number;
  remainingSec: number;
  running: boolean;
  finished: boolean;
  soundOn: boolean;
  progress: number;
  startPreset: (sec: number) => void;
  toggleRun: () => void;
  reset: () => void;
  adjustSeconds: (delta: number) => void;
  toggleSound: () => void;
  dismissFinished: () => void;
}

const PRESETS = [
  { label: '60秒', sec: 60 },
  { label: '90秒', sec: 90 },
  { label: '2分', sec: 120 },
  { label: '3分', sec: 180 },
];

export function formatTimerClock(totalSec: number): string {
  const safe = Math.max(0, Math.ceil(totalSec));
  const mm = Math.floor(safe / 60);
  const ss = safe % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function useRestTimer(initialSec = 90): RestTimerController {
  const [durationSec, setDurationSec] = useState(initialSec);
  const [remainingSec, setRemainingSec] = useState(initialSec);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [soundOn, setSoundOn] = useState(true);

  const endAtRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  const primeAudio = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtor();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
    } catch {
      // Audio playback optional
    }
  }, []);

  const triggerAlert = useCallback(() => {
    // Android vibration
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([220, 100, 220, 100, 360]);
      }
    } catch {
      // Ignore vibration errors
    }

    // Crisp 3-tone gym timer chime via Web Audio API
    if (!soundOnRef.current) return;
    try {
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      if (ctx.state === 'suspended') void ctx.resume();
      const now = ctx.currentTime;
      const notes = [
        { freq: 880, start: 0, dur: 0.14 },
        { freq: 880, start: 0.2, dur: 0.14 },
        { freq: 1174.66, start: 0.42, dur: 0.28 },
      ];
      for (const n of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.freq, now + n.start);
        gain.gain.setValueAtTime(0.001, now + n.start);
        gain.gain.exponentialRampToValueAtTime(0.24, now + n.start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur + 0.02);
      }
    } catch {
      // Ignore audio errors
    }
  }, []);

  useEffect(() => {
    if (!running || endAtRef.current === null) return;

    const tick = () => {
      if (endAtRef.current === null) return;
      const diffMs = endAtRef.current - Date.now();
      if (diffMs <= 0) {
        endAtRef.current = null;
        setRemainingSec(0);
        setRunning(false);
        setFinished(true);
        triggerAlert();
      } else {
        setRemainingSec(Math.ceil(diffMs / 1000));
      }
    };

    tick();
    const id = window.setInterval(tick, 250);
    const onVis = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [running, triggerAlert]);

  const startPreset = useCallback(
    (sec: number) => {
      primeAudio();
      const safe = Math.max(5, sec);
      setDurationSec(safe);
      setRemainingSec(safe);
      setFinished(false);
      endAtRef.current = Date.now() + safe * 1000;
      setRunning(true);
    },
    [primeAudio]
  );

  const toggleRun = useCallback(() => {
    primeAudio();
    if (running) {
      if (endAtRef.current !== null) {
        const left = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
        setRemainingSec(left);
      }
      endAtRef.current = null;
      setRunning(false);
    } else {
      const startFrom = remainingSec > 0 ? remainingSec : durationSec;
      setRemainingSec(startFrom);
      setFinished(false);
      endAtRef.current = Date.now() + startFrom * 1000;
      setRunning(true);
    }
  }, [primeAudio, running, remainingSec, durationSec]);

  const reset = useCallback(() => {
    endAtRef.current = null;
    setRunning(false);
    setFinished(false);
    setRemainingSec(durationSec);
  }, [durationSec]);

  const adjustSeconds = useCallback(
    (delta: number) => {
      primeAudio();
      if (running && endAtRef.current !== null) {
        const nextEnd = Math.max(Date.now() + 1000, endAtRef.current + delta * 1000);
        endAtRef.current = nextEnd;
        const left = Math.ceil((nextEnd - Date.now()) / 1000);
        setRemainingSec(left);
        setDurationSec((prev) => Math.max(prev, left));
      } else {
        const base = remainingSec > 0 ? remainingSec : durationSec;
        const next = Math.max(10, Math.min(600, base + delta));
        setRemainingSec(next);
        setDurationSec(next);
        setFinished(false);
      }
    },
    [primeAudio, running, remainingSec, durationSec]
  );

  const toggleSound = useCallback(() => {
    setSoundOn((prev) => !prev);
  }, []);

  const dismissFinished = useCallback(() => {
    setFinished(false);
    setRemainingSec(durationSec);
  }, [durationSec]);

  const progress =
    durationSec > 0 ? Math.min(1, Math.max(0, 1 - remainingSec / durationSec)) : 0;

  return {
    durationSec,
    remainingSec,
    running,
    finished,
    soundOn,
    progress,
    startPreset,
    toggleRun,
    reset,
    adjustSeconds,
    toggleSound,
    dismissFinished,
  };
}

export function RestTimerCard({ timer }: { timer: RestTimerController }) {
  return (
    <section
      className="card"
      aria-label="組間休息倒數計時器"
      style={{
        padding: '14px 16px',
        borderColor: timer.finished
          ? 'var(--fit-accent)'
          : timer.running
            ? 'var(--brand)'
            : undefined,
        background: timer.finished ? 'var(--fit-soft)' : 'var(--surface)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Timer
            size={16}
            style={{ color: timer.finished ? 'var(--fit-accent)' : 'var(--brand)' }}
          />
          <span style={{ fontWeight: 700, fontSize: 14 }}>組間休息倒數</span>
          {timer.finished && (
            <span
              className="badge badge-fit"
              style={{ fontSize: 11, padding: '2px 8px' }}
            >
              時間到！準備下一組
            </span>
          )}
        </div>

        <button
          type="button"
          className="icon-btn"
          style={{ width: 32, height: 32, borderRadius: 10 }}
          onClick={timer.toggleSound}
          aria-label={timer.soundOn ? '關閉提示音' : '開啟提示音'}
          title={timer.soundOn ? '提示音已開啟' : '提示音已靜音'}
        >
          {timer.soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>
      </div>

      {/* Main countdown display + primary controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 10,
        }}
      >
        <div
          style={{
            fontSize: 34,
            fontWeight: 800,
            fontVariantNumeric: 'tabular-nums',
            letterSpacing: '0.03em',
            lineHeight: 1,
            color: timer.finished
              ? 'var(--fit-accent)'
              : timer.running
                ? 'var(--brand)'
                : 'var(--ink)',
          }}
        >
          {formatTimerClock(timer.remainingSec)}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ padding: '0 9px', minHeight: 34, fontSize: 12 }}
            onClick={() => timer.adjustSeconds(-15)}
          >
            -15s
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ padding: '0 9px', minHeight: 34, fontSize: 12 }}
            onClick={() => timer.adjustSeconds(15)}
          >
            +15s
          </button>
          <button
            type="button"
            className={`btn btn-sm ${timer.running ? 'btn-secondary' : 'btn-primary'}`}
            style={{ minHeight: 34, padding: '0 13px' }}
            onClick={timer.finished ? timer.dismissFinished : timer.toggleRun}
          >
            {timer.finished ? (
              '重來'
            ) : timer.running ? (
              <>
                <Pause size={14} /> 暫停
              </>
            ) : (
              <>
                <Play size={14} /> 開始
              </>
            )}
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 34, height: 34, borderRadius: 10 }}
            onClick={timer.reset}
            aria-label="重設計時器"
            title="重設"
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div
        style={{
          height: 6,
          borderRadius: 999,
          background: 'var(--surface-subtle)',
          overflow: 'hidden',
          marginBottom: 10,
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${Math.round((timer.finished ? 1 : timer.progress) * 100)}%`,
            background: timer.finished ? 'var(--fit-accent)' : 'var(--brand-grad)',
            borderRadius: 999,
            transition: 'width 0.25s linear',
          }}
        />
      </div>

      {/* Quick Presets */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
        {PRESETS.map((p) => {
          const isCurrent = timer.durationSec === p.sec && timer.running;
          return (
            <button
              key={p.sec}
              type="button"
              className={`chip ${isCurrent ? 'active' : ''}`}
              style={{
                justifyContent: 'center',
                minHeight: 32,
                padding: '0 8px',
                fontSize: 12,
                fontWeight: 600,
              }}
              onClick={() => timer.startPreset(p.sec)}
            >
              {p.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Compact 1-row rest timer bar shown inside the "記錄重訓" modal
 * so users can rest between sets without leaving their workout log.
 */
export function RestTimerMiniBar({ timer }: { timer: RestTimerController }) {
  return (
    <div
      style={{
        background: timer.finished ? 'var(--fit-soft)' : 'var(--surface-subtle)',
        border: timer.running
          ? '1.5px solid var(--brand)'
          : timer.finished
            ? '1.5px solid var(--fit-accent)'
            : '1px solid var(--border)',
        borderRadius: 14,
        padding: '8px 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Timer
            size={15}
            style={{ color: timer.finished ? 'var(--fit-accent)' : 'var(--brand)' }}
          />
          <span
            style={{
              fontWeight: 800,
              fontSize: 18,
              fontVariantNumeric: 'tabular-nums',
              color: timer.finished
                ? 'var(--fit-accent)'
                : timer.running
                  ? 'var(--brand)'
                  : 'var(--ink)',
            }}
          >
            {formatTimerClock(timer.remainingSec)}
          </span>
          <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            {timer.finished ? '休息結束！' : '組間休息'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ minHeight: 28, padding: '0 8px', fontSize: 11, background: 'var(--surface)' }}
            onClick={() => timer.adjustSeconds(15)}
          >
            +15s
          </button>
          <button
            type="button"
            className={`btn btn-sm ${timer.running ? 'btn-secondary' : 'btn-primary'}`}
            style={{ minHeight: 28, padding: '0 10px', fontSize: 11 }}
            onClick={timer.finished ? timer.dismissFinished : timer.toggleRun}
          >
            {timer.finished ? '重來' : timer.running ? '暫停' : '開始'}
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--surface)' }}
            onClick={timer.reset}
            aria-label="重設計時器"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        {PRESETS.map((p) => (
          <button
            key={p.sec}
            type="button"
            className="chip"
            style={{
              flex: 1,
              justifyContent: 'center',
              minHeight: 26,
              padding: '0 6px',
              fontSize: 11,
              background:
                timer.durationSec === p.sec && timer.running
                  ? 'var(--brand)'
                  : 'var(--surface)',
              color:
                timer.durationSec === p.sec && timer.running ? '#FFFFFF' : 'var(--ink)',
            }}
            onClick={() => timer.startPreset(p.sec)}
          >
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}
