import { Fragment, useState, type ReactNode } from 'react';
import { ArrowUpRight, Bot, Send, Sparkles } from 'lucide-react';
import { askButlerAI } from '../lib/aiSearch';
import { generateId } from '../lib/storage';
import type {
  AppSettings,
  ButlerData,
  ChatMessage,
  SearchHit,
} from '../types/butler';

interface AiSearchViewProps {
  data: ButlerData;
  settings: AppSettings;
  onJumpToRecord: (hit: SearchHit) => void;
  onOpenSettings: () => void;
}

const EXAMPLE_QUESTIONS = [
  '分析一下我的跑步並給建議',
  '結合班表安排這週運動',
  '我什麼時候換輪胎的？',
  '機車保養跟油耗表現如何？',
  '臥推最重推多少？',
  '這個月運動幾次？',
];

function renderInlineBold(text: string): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} style={{ color: 'var(--ink)', fontWeight: 700 }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function renderFormattedAnswer(rawText: string): ReactNode {
  const lines = rawText.split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, lineHeight: 1.6 }}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} style={{ height: 4 }} />;
        }
        if (/^[-*_]{3,}$/.test(line)) {
          return (
            <hr
              key={idx}
              style={{
                border: 'none',
                borderTop: '1px solid var(--border)',
                margin: '4px 0',
              }}
            />
          );
        }
        const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
        if (headingMatch) {
          const level = headingMatch[1].length;
          return (
            <div
              key={idx}
              style={{
                fontWeight: 700,
                fontSize: level <= 2 ? 15 : 14,
                color: level <= 3 ? 'var(--brand)' : 'var(--ink)',
                marginTop: idx === 0 ? 0 : 6,
              }}
            >
              {renderInlineBold(headingMatch[2])}
            </div>
          );
        }
        const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
        if (bulletMatch) {
          return (
            <div key={idx} style={{ display: 'flex', gap: 6, paddingLeft: 2 }}>
              <span style={{ color: 'var(--brand)', fontWeight: 700, flexShrink: 0 }}>•</span>
              <span style={{ flex: 1 }}>{renderInlineBold(bulletMatch[1])}</span>
            </div>
          );
        }
        return <div key={idx}>{renderInlineBold(line)}</div>;
      })}
    </div>
  );
}

export function AiSearchView({
  data,
  settings,
  onJumpToRecord,
  onOpenSettings,
}: AiSearchViewProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: '你好！我是你的個人生活管家。\n你可以直接用自然語言問我任何記過的事，或請我分析你的跑步、重訓、班表與油耗趨勢！',
      timestamp: new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' }),
      providerLabel:
        settings.aiProvider === 'gemini' && settings.geminiApiKey
          ? 'Gemini AI'
          : settings.aiProvider === 'openai' && settings.openaiApiKey
            ? 'OpenAI'
            : '內建智慧引擎',
    },
  ]);

  const activeEngineLabel =
    settings.aiProvider === 'gemini' && settings.geminiApiKey
      ? 'Gemini AI 已啟用'
      : settings.aiProvider === 'openai' && settings.openaiApiKey
        ? 'OpenAI 已啟用'
        : '內建智慧引擎（免 API Key）';

  async function submitQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const nowTime = new Date().toLocaleTimeString('zh-TW', {
      hour: '2-digit',
      minute: '2-digit',
    });

    const userMsg: ChatMessage = {
      id: generateId('msg'),
      role: 'user',
      text: trimmed,
      timestamp: nowTime,
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');
    setLoading(true);

    try {
      const result = await askButlerAI(trimmed, data, settings);
      const botMsg: ChatMessage = {
        id: generateId('msg'),
        role: 'assistant',
        text: result.answer,
        timestamp: new Date().toLocaleTimeString('zh-TW', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        sources: result.sources,
        providerLabel: result.providerLabel,
      };
      setMessages((prev) => [...prev, botMsg]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={17} style={{ color: 'var(--brand)' }} />
            <h2 className="section-title">AI 管家搜尋引擎</h2>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenSettings}>
            {activeEngineLabel}
          </button>
        </div>

        <form
          className="ai-composer"
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(question);
          }}
        >
          <input
            id="ai-search-input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="問我任何事：分析一下我的跑步並給建議"
            disabled={loading}
          />
          <button
            type="submit"
            id="btn-ai-ask"
            className="btn btn-primary btn-sm"
            disabled={loading || !question.trim()}
          >
            <Send size={14} /> 詢問
          </button>
        </form>

        <div className="chip-row" aria-label="範例提問">
          {EXAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              className="chip"
              onClick={() => submitQuestion(q)}
              disabled={loading}
            >
              {q}
            </button>
          ))}
        </div>
      </section>

      <section className="ai-chat-list" aria-label="AI 問答對話紀錄">
        {messages.map((msg) => (
          <div key={msg.id} className={`chat-bubble ${msg.role}`}>
            {msg.role === 'assistant' && (
              <div
                className="record-meta"
                style={{ marginBottom: 6, justifyContent: 'space-between' }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600, color: 'var(--brand)' }}>
                  <Bot size={14} /> {msg.providerLabel || '生活管家'}
                </span>
                <span>{msg.timestamp}</span>
              </div>
            )}
            {msg.role === 'assistant' ? renderFormattedAnswer(msg.text) : <div>{msg.text}</div>}

            {msg.sources && msg.sources.length > 0 && (
              <div className="source-list">
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)' }}>
                  參考來源紀錄（點擊跳轉查看）：
                </span>
                {msg.sources.map((hit) => (
                  <button
                    key={`${hit.kind}-${hit.id}`}
                    type="button"
                    className="source-card"
                    onClick={() => onJumpToRecord(hit)}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                        <span
                          className={`badge ${
                            hit.kind === 'calendar'
                              ? 'badge-cal'
                              : hit.kind === 'daily'
                                ? 'badge-daily'
                                : 'badge-fit'
                          }`}
                        >
                          {hit.badge}
                        </span>
                        <span style={{ color: 'var(--ink-muted)' }}>{hit.date}</span>
                      </div>
                      <div style={{ fontWeight: 600, color: 'var(--ink)' }}>{hit.title}</div>
                      <div style={{ color: 'var(--ink-muted)' }}>{hit.subtitle}</div>
                    </div>
                    <ArrowUpRight size={16} style={{ flexShrink: 0, color: 'var(--brand)' }} />
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="chat-bubble assistant" style={{ color: 'var(--ink-muted)' }}>
            正在翻閱你的行事曆、日常與健身紀錄...
          </div>
        )}
      </section>
    </>
  );
}
