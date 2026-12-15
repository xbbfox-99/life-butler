import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Calendar,
  Fuel,
  Gauge,
  MapPin,
  Mic,
  MicOff,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { formatDateLocal } from '../data/seedData';
import { formatRelativeDays, parseQuickDailyDetails } from '../lib/aiSearch';
import { computeFuelAnalytics, extractFuelFromLog } from '../lib/fuelAnalytics';
import type { DailyCategory, DailyLog, VehicleType } from '../types/butler';

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecCtor = new () => SpeechRecLike;

function getSpeechRecognitionCtor(): SpeechRecCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecCtor;
    webkitSpeechRecognition?: SpeechRecCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

interface DailyLogsViewProps {
  logs: DailyLog[];
  highlightId: string | null;
  onAddLog: (log: Omit<DailyLog, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateLog: (id: string, log: Omit<DailyLog, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onDeleteLog: (id: string) => void;
}

const CATEGORIES: ('全部' | DailyCategory)[] = [
  '全部',
  '汽機車保養',
  '居家維修',
  '醫療健康',
  '消費換新',
  '生活備忘',
];

export function DailyLogsView({
  logs,
  highlightId,
  onAddLog,
  onUpdateLog,
  onDeleteLog,
}: DailyLogsViewProps) {
  const [activeCategory, setActiveCategory] = useState<'全部' | DailyCategory>('全部');
  const [activeFuelVehicle, setActiveFuelVehicle] = useState<VehicleType>('機車');
  const [searchTerm, setSearchTerm] = useState('');
  const [quickInput, setQuickInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecLike | null>(null);
  const voiceBaseRef = useRef<string>('');
  const [showSheet, setShowSheet] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Detailed / Edit form state
  const [title, setTitle] = useState('');
  const [logDate, setLogDate] = useState(() => formatDateLocal(new Date()));
  const [category, setCategory] = useState<DailyCategory>('汽機車保養');
  const [cost, setCost] = useState('');
  const [mileage, setMileage] = useState('');
  const [fuelLiters, setFuelLiters] = useState('');
  const [vehicle, setVehicle] = useState<'' | VehicleType>('');
  const [enableReminder, setEnableReminder] = useState(false);
  const [nextDueDate, setNextDueDate] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');

  function addMonthsToDate(baseYmd: string, months: number): string {
    const parts = baseYmd.split('-').map(Number);
    const d =
      parts.length === 3 && parts.every((n) => !Number.isNaN(n))
        ? new Date(parts[0], parts[1] - 1, parts[2])
        : new Date();
    d.setMonth(d.getMonth() + months);
    return formatDateLocal(d);
  }

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup stop errors
      }
    };
  }, []);

  function toggleVoiceInput() {
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      setIsListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceHint('目前瀏覽器不支援網頁語音辨識，建議用手機 Chrome／Safari 開啟，或直接點手機鍵盤麥克風輸入。');
      return;
    }

    setVoiceHint(null);
    voiceBaseRef.current = quickInput.trim();
    try {
      const rec = new Ctor();
      rec.lang = 'zh-TW';
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (ev) => {
        let transcript = '';
        for (let i = 0; i < ev.results.length; i++) {
          transcript += ev.results[i][0]?.transcript || '';
        }
        const combined = voiceBaseRef.current
          ? `${voiceBaseRef.current} ${transcript.trim()}`
          : transcript.trim();
        setQuickInput(combined);
      };
      rec.onerror = (ev) => {
        setIsListening(false);
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setVoiceHint('未取得麥克風權限，請在瀏覽器允許麥克風存取後再試。');
        } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setVoiceHint(`語音辨識發生錯誤（${ev.error}），請重試或使用鍵盤語音輸入。`);
        }
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
      setVoiceHint('無法啟動語音輸入，請確認瀏覽器已允許麥克風權限。');
    }
  }

  // Live smart extraction preview for quick-capture input
  const liveParsed = useMemo(() => {
    if (!quickInput.trim()) return null;
    return parseQuickDailyDetails(quickInput);
  }, [quickInput]);

  const fuelAnalytics = useMemo(() => computeFuelAnalytics(logs), [logs]);
  const selectedFuelVehicle: VehicleType = fuelAnalytics.vehiclesWithData.includes(
    activeFuelVehicle
  )
    ? activeFuelVehicle
    : fuelAnalytics.vehiclesWithData[0] || '機車';
  const activeFuelSummary = fuelAnalytics.byVehicle[selectedFuelVehicle];

  const filteredLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...logs]
      .filter((item) => {
        if (activeCategory !== '全部' && item.category !== activeCategory) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          (item.notes || '').toLowerCase().includes(q) ||
          item.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => b.logDate.localeCompare(a.logDate));
  }, [logs, activeCategory, searchTerm]);

  function openNewSheet(prefill?: Omit<DailyLog, 'id' | 'createdAt' | 'updatedAt'>) {
    setEditingId(null);
    setTitle(prefill?.title || '');
    setLogDate(prefill?.logDate || formatDateLocal(new Date()));
    setCategory(prefill?.category || '汽機車保養');
    setCost(prefill?.cost !== undefined ? String(prefill.cost) : '');
    setMileage(prefill?.mileage !== undefined ? String(prefill.mileage) : '');
    setFuelLiters(prefill?.fuelLiters !== undefined ? String(prefill.fuelLiters) : '');
    setVehicle(prefill?.vehicle || '');
    setEnableReminder(Boolean(prefill?.nextDueDate));
    setNextDueDate(prefill?.nextDueDate || '');
    setTagsText(prefill?.tags?.length ? prefill.tags.join(' ') : '');
    setNotes(prefill?.notes || '');
    setShowSheet(true);
  }

  function openEditSheet(item: DailyLog) {
    const extracted = extractFuelFromLog(item);
    setEditingId(item.id);
    setTitle(item.title);
    setLogDate(item.logDate);
    setCategory(item.category);
    setCost(item.cost !== undefined ? String(item.cost) : '');
    setMileage(item.mileage !== undefined ? String(item.mileage) : '');
    setFuelLiters(
      item.fuelLiters !== undefined
        ? String(item.fuelLiters)
        : extracted
          ? String(extracted.liters)
          : ''
    );
    setVehicle(item.vehicle || extracted?.vehicle || '');
    setEnableReminder(Boolean(item.nextDueDate));
    setNextDueDate(item.nextDueDate || '');
    setTagsText(item.tags.join(' '));
    setNotes(item.notes || '');
    setShowSheet(true);
  }

  function handleQuickCapture(e: React.FormEvent) {
    e.preventDefault();
    if (!quickInput.trim()) return;
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
    }
    const parsed = parseQuickDailyDetails(quickInput);
    onAddLog(parsed.log);
    if (activeCategory !== '全部' && activeCategory !== parsed.log.category) {
      setActiveCategory('全部');
    }
    setQuickInput('');
    setVoiceHint(null);
  }

  function handleApplyParsedToForm() {
    if (!liveParsed) return;
    openNewSheet(liveParsed.log);
    setQuickInput('');
    setVoiceHint(null);
  }

  function handleDetailedSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const tags = tagsText
      .split(/[,，\s#]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const parsedLiters = fuelLiters !== '' ? Number(fuelLiters) : undefined;
    const validLiters =
      parsedLiters !== undefined && Number.isFinite(parsedLiters) && parsedLiters > 0
        ? parsedLiters
        : undefined;

    const payload: Omit<DailyLog, 'id' | 'createdAt' | 'updatedAt'> = {
      title: title.trim(),
      logDate,
      category,
      cost: cost !== '' ? Number(cost) : undefined,
      mileage: mileage !== '' ? Number(mileage) : undefined,
      fuelLiters: validLiters,
      vehicle: vehicle || undefined,
      nextDueDate: enableReminder && nextDueDate ? nextDueDate : undefined,
      tags: tags.length > 0 ? tags : [category],
      notes: notes.trim() || undefined,
    };

    if (editingId) {
      onUpdateLog(editingId, payload);
    } else {
      onAddLog(payload);
    }
    setShowSheet(false);
    setEditingId(null);
  }

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <form className="quick-bar" onSubmit={handleQuickCapture}>
          <Sparkles
            size={18}
            style={{ color: 'var(--daily-accent)', alignSelf: 'center', flexShrink: 0 }}
          />
          <input
            id="daily-quick-input"
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            placeholder={
              isListening
                ? '正在聆聽中，請直接說出日常事項...'
                : '智慧速記或語音：昨天換後輪 1650元 里程24800'
            }
          />
          <button
            type="button"
            className="icon-btn"
            onClick={toggleVoiceInput}
            aria-label={isListening ? '停止語音輸入' : '語音輸入'}
            title={isListening ? '停止語音輸入' : '語音輸入（中文）'}
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              flexShrink: 0,
              background: isListening ? '#ef4444' : 'var(--surface-subtle)',
              color: isListening ? '#ffffff' : 'var(--ink-muted)',
              borderColor: isListening ? '#ef4444' : 'transparent',
            }}
          >
            {isListening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
          <button type="submit" className="btn btn-primary btn-sm">
            速記
          </button>
        </form>

        {isListening && (
          <div style={{ fontSize: 12, color: '#dc2626', fontWeight: 600, paddingLeft: 6 }}>
            ● 正在接收語音（繁體中文），說完後再點一次麥克風或直接按「速記」...
          </div>
        )}

        {voiceHint && (
          <div
            style={{
              fontSize: 12,
              color: 'var(--ink-muted)',
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: '8px 12px',
            }}
          >
            {voiceHint}
          </div>
        )}

        {/* Live Smart Recognition Key-Info Preview */}
        {liveParsed && (
          <div
            className="card"
            style={{
              padding: '12px 14px',
              background: 'var(--brand-soft)',
              borderColor: 'rgba(85, 113, 97, 0.26)',
              boxShadow: 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: 'var(--brand)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Sparkles size={13} /> 即時辨識關鍵資訊
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ minHeight: 26, padding: '0 10px', fontSize: 11, background: 'var(--surface)' }}
                onClick={handleApplyParsedToForm}
              >
                <Pencil size={11} /> 帶入詳細編輯
              </button>
            </div>

            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>
              {liveParsed.log.title}
            </div>

            {liveParsed.items.length > 0 && (
              <div className="record-meta" style={{ gap: 6 }}>
                {liveParsed.items.map((it, i) => (
                  <span
                    key={`${it.name}-${i}`}
                    className="badge badge-neutral"
                    style={{ background: 'var(--surface)', color: 'var(--ink)' }}
                  >
                    {it.name} NT$ {it.amount.toLocaleString()}
                  </span>
                ))}
              </div>
            )}

            <div className="record-meta" style={{ gap: 6 }}>
              <span className="badge badge-daily">{liveParsed.log.category}</span>
              <span className="badge badge-neutral" style={{ background: 'var(--surface)' }}>
                <Calendar size={11} /> {liveParsed.log.logDate}
              </span>
              {liveParsed.log.cost !== undefined && (
                <span className="badge badge-neutral" style={{ background: 'var(--surface)', color: 'var(--daily-accent)' }}>
                  <Wallet size={11} /> {liveParsed.items.length > 1 ? '合計 ' : ''}NT$ {liveParsed.log.cost.toLocaleString()}
                </span>
              )}
              {liveParsed.log.mileage !== undefined && (
                <span className="badge badge-neutral" style={{ background: 'var(--surface)' }}>
                  <Gauge size={11} /> {liveParsed.log.mileage.toLocaleString()} km
                </span>
              )}
              {liveParsed.log.fuelLiters !== undefined && (
                <span
                  className="badge badge-fit"
                  style={{ background: 'var(--surface)', color: 'var(--fit-accent)' }}
                >
                  <Fuel size={11} /> {liveParsed.log.fuelLiters} L
                  {liveParsed.log.vehicle ? `（${liveParsed.log.vehicle}）` : ''}
                </span>
              )}
              {liveParsed.log.nextDueDate && (
                <span className="badge badge-fit" style={{ background: 'var(--surface)' }}>
                  <Bell size={11} /> 下次提醒 {liveParsed.log.nextDueDate}
                </span>
              )}
              {liveParsed.location && (
                <span className="badge badge-neutral" style={{ background: 'var(--surface)' }}>
                  <MapPin size={11} /> {liveParsed.location}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <div
          className="quick-bar"
          style={{ flex: 1, padding: '6px 10px', boxShadow: 'none' }}
        >
          <Search size={16} style={{ color: 'var(--ink-faint)', alignSelf: 'center' }} />
          <input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="篩選關鍵字（輪胎、機油、冷氣...）"
          />
        </div>
        <button
          type="button"
          id="btn-add-daily-log"
          className="btn btn-secondary"
          style={{ flexShrink: 0 }}
          onClick={() => openNewSheet()}
        >
          <Plus size={16} /> 詳細新增
        </button>
      </div>

      <div className="chip-row" role="tablist" aria-label="日常記錄分類">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`chip ${activeCategory === cat ? 'active' : ''}`}
            onClick={() => setActiveCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {(activeCategory === '全部' || activeCategory === '汽機車保養') &&
        fuelAnalytics.vehiclesWithData.length > 0 &&
        activeFuelSummary && (
          <section
            className="card"
            aria-label="汽機車油耗統計"
            style={{
              padding: '13px 15px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 14 }}>
                <Fuel size={15} style={{ color: 'var(--fit-accent)' }} />
                <span>{selectedFuelVehicle}油耗統計</span>
              </div>
              {fuelAnalytics.vehiclesWithData.length > 1 ? (
                <div className="unit-toggle" role="group" aria-label="切換車輛">
                  {fuelAnalytics.vehiclesWithData.map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`unit-opt ${selectedFuelVehicle === v ? 'active' : ''}`}
                      onClick={() => setActiveFuelVehicle(v)}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="section-meta" style={{ fontSize: 12 }}>
                  共 {activeFuelSummary.records.length} 次加油
                </span>
              )}
            </div>

            {activeFuelSummary.avgKmPerLiter !== undefined ? (
              <div className="summary-strip" style={{ padding: '10px 4px', borderRadius: 14 }}>
                <div className="summary-cell">
                  <span className="summary-num" style={{ color: 'var(--fit-accent)' }}>
                    {activeFuelSummary.latestKmPerLiter}
                  </span>
                  <span className="summary-label">最新油耗 (km/L)</span>
                </div>
                <div className="summary-cell">
                  <span className="summary-num">{activeFuelSummary.avgKmPerLiter}</span>
                  <span className="summary-label">平均油耗 (km/L)</span>
                </div>
                <div className="summary-cell">
                  <span className="summary-num">
                    {activeFuelSummary.avgCostPerKm !== undefined
                      ? `$${activeFuelSummary.avgCostPerKm}`
                      : `${activeFuelSummary.totalDistanceKm}`}
                  </span>
                  <span className="summary-label">
                    {activeFuelSummary.avgCostPerKm !== undefined
                      ? '每公里油錢'
                      : '累計追蹤 (km)'}
                  </span>
                </div>
              </div>
            ) : (
              <div
                style={{
                  background: 'var(--surface-subtle)',
                  borderRadius: 12,
                  padding: '9px 12px',
                  fontSize: 12.5,
                  color: 'var(--ink-muted)',
                  lineHeight: 1.5,
                }}
              >
                已記錄基準加油（
                <strong style={{ color: 'var(--ink)' }}>
                  {activeFuelSummary.latestMileage
                    ? `${activeFuelSummary.latestMileage.toLocaleString()} km`
                    : '尚未填里程'}
                </strong>
                {' · '}
                {activeFuelSummary.records[activeFuelSummary.records.length - 1]?.liters} L），
                <strong>下次加油時填寫里程與公升數</strong>就會自動幫你算出油耗（km/L）！
              </div>
            )}
          </section>
        )}

      <div className="section-header" style={{ marginBottom: 0 }}>
        <span className="section-meta">共 {filteredLogs.length} 筆紀錄</span>
      </div>

      {filteredLogs.length === 0 ? (
        <div className="empty-state">找不到符合條件的日常記錄</div>
      ) : (
        <div className="record-list">
          {filteredLogs.map((item) => {
            const fuelMeta = fuelAnalytics.byLogId.get(item.id);
            return (
              <article
                key={item.id}
                className={`record-item ${highlightId === item.id ? 'highlight' : ''}`}
              >
                <div className="record-top">
                  <div style={{ minWidth: 0 }}>
                    <div className="record-meta" style={{ marginBottom: 4 }}>
                      <span className="badge badge-daily">{item.category}</span>
                      <span>
                        {item.logDate}（{formatRelativeDays(item.logDate)}）
                      </span>
                    </div>
                    <h3 className="record-title">{item.title}</h3>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ border: 'none', padding: 6, borderRadius: 8 }}
                      onClick={() => openEditSheet(item)}
                      aria-label="編輯日常記錄"
                      title="編輯"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ border: 'none', padding: 6, borderRadius: 8, color: 'var(--danger)' }}
                      onClick={() => onDeleteLog(item.id)}
                      aria-label="刪除日常記錄"
                      title="刪除"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="record-meta">
                  {item.cost !== undefined && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Wallet size={13} /> NT$ {item.cost.toLocaleString()}
                    </span>
                  )}
                  {item.mileage !== undefined && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Gauge size={13} /> {item.mileage.toLocaleString()} km
                    </span>
                  )}
                  {fuelMeta && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Fuel size={13} /> {fuelMeta.liters} L
                    </span>
                  )}
                  {item.nextDueDate && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--brand)' }}>
                      <Bell size={13} /> 下次提醒 {item.nextDueDate}
                    </span>
                  )}
                </div>

                {fuelMeta?.kmPerLiter !== undefined && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                    <span
                      className="badge badge-fit"
                      style={{ fontSize: 12, fontWeight: 700, padding: '3px 9px' }}
                    >
                      <Fuel size={11} /> 油耗 {fuelMeta.kmPerLiter} km/L
                    </span>
                    {fuelMeta.distanceKm !== undefined && (
                      <span className="badge badge-neutral" style={{ fontSize: 11.5 }}>
                        行駛 {fuelMeta.distanceKm.toLocaleString()} km
                      </span>
                    )}
                    {fuelMeta.costPerKm !== undefined && (
                      <span className="badge badge-neutral" style={{ fontSize: 11.5 }}>
                        NT$ {fuelMeta.costPerKm}/km
                      </span>
                    )}
                  </div>
                )}

                {item.notes && <p className="record-notes">{item.notes}</p>}

                {item.tags.length > 0 && (
                  <div className="record-meta">
                    {item.tags.map((tag) => (
                      <span key={tag} className="badge badge-neutral">
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {showSheet && (
        <div className="sheet-backdrop" onClick={() => setShowSheet(false)}>
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <h3 className="sheet-title">{editingId ? '編輯日常記錄' : '新增日常記錄'}</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowSheet(false)}
                aria-label="關閉"
              >
                <X size={18} />
              </button>
            </div>
            <form
              onSubmit={handleDetailedSubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div className="field">
                <label htmlFor="daily-title">做了什麼事？</label>
                <input
                  id="daily-title"
                  className="input"
                  placeholder="例如：更換機車後輪輪胎（米其林）"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="daily-date">日期</label>
                  <input
                    id="daily-date"
                    type="date"
                    className="input"
                    value={logDate}
                    onChange={(e) => setLogDate(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="daily-cat">分類</label>
                  <select
                    id="daily-cat"
                    className="select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as DailyCategory)}
                  >
                    {CATEGORIES.filter((c) => c !== '全部').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="daily-cost">花費金額 NT$（選填）</label>
                  <input
                    id="daily-cost"
                    type="number"
                    className="input"
                    placeholder="1650"
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="daily-mileage">里程數 km（選填）</label>
                  <input
                    id="daily-mileage"
                    type="number"
                    className="input"
                    placeholder="50588"
                    value={mileage}
                    onChange={(e) => setMileage(e.target.value)}
                  />
                </div>
              </div>
              {(category === '汽機車保養' || fuelLiters !== '') && (
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="daily-fuel">加油公升數 L（算油耗用）</label>
                    <input
                      id="daily-fuel"
                      type="number"
                      inputMode="decimal"
                      step="0.001"
                      className="input"
                      placeholder="例如：4.538"
                      value={fuelLiters}
                      onChange={(e) => setFuelLiters(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="daily-vehicle">車輛類型（區分油耗）</label>
                    <select
                      id="daily-vehicle"
                      className="select"
                      value={vehicle}
                      onChange={(e) => setVehicle(e.target.value as '' | VehicleType)}
                    >
                      <option value="">自動判斷</option>
                      <option value="機車">機車</option>
                      <option value="汽車">汽車</option>
                    </select>
                  </div>
                </div>
              )}
              <div className="field">
                <label htmlFor="daily-tags">標籤（空白分隔）</label>
                <input
                  id="daily-tags"
                  className="input"
                  placeholder="機車 輪胎 後輪"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                />
              </div>

              <div
                style={{
                  background: 'var(--surface-subtle)',
                  borderRadius: 14,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <label
                  htmlFor="daily-enable-reminder"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: 600,
                    color: 'var(--ink)',
                  }}
                >
                  <input
                    id="daily-enable-reminder"
                    type="checkbox"
                    checked={enableReminder}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setEnableReminder(checked);
                      if (checked && !nextDueDate) {
                        setNextDueDate(addMonthsToDate(logDate, 3));
                      }
                    }}
                    style={{ width: 17, height: 17, accentColor: 'var(--brand)', cursor: 'pointer' }}
                  />
                  <Bell size={14} style={{ color: enableReminder ? 'var(--brand)' : 'var(--ink-muted)' }} />
                  <span>設定下次保養／提醒日期</span>
                </label>

                {enableReminder && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <input
                      id="daily-due"
                      type="date"
                      className="input"
                      value={nextDueDate}
                      onChange={(e) => setNextDueDate(e.target.value)}
                      required
                    />
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {[
                        { label: '+1 個月', months: 1 },
                        { label: '+3 個月', months: 3 },
                        { label: '+6 個月', months: 6 },
                        { label: '+1 年', months: 12 },
                      ].map((preset) => (
                        <button
                          key={preset.months}
                          type="button"
                          className="chip"
                          style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
                          onClick={() => setNextDueDate(addMonthsToDate(logDate, preset.months))}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="field">
                <label htmlFor="daily-notes">詳細備註</label>
                <textarea
                  id="daily-notes"
                  className="textarea"
                  placeholder="型號、店家、下次注意事項..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {editingId && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      onDeleteLog(editingId);
                      setShowSheet(false);
                      setEditingId(null);
                    }}
                  >
                    刪除
                  </button>
                )}
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                  {editingId ? '儲存變更' : '儲存日常記錄'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
