import { formatDateLocal } from '../data/seedData';
import { computeFuelAnalytics } from './fuelAnalytics';
import type {
  AppSettings,
  ButlerData,
  DailyCategory,
  DailyLog,
  SearchHit,
  VehicleType,
} from '../types/butler';

const SYNONYM_GROUPS: string[][] = [
  ['輪胎', '輪子', '胎皮', '後輪', '前輪', '換胎', '車輪', '米其林', '天使胎'],
  ['機油', '換油', '齒輪油', '空濾', '濾網', '保養', '機車', '摩托車', '重機'],
  ['加油', '油耗', '公升', '油錢', '汽油', '中油', '台塑'],
  ['牙醫', '洗牙', '看牙', '牙齒', '智齒'],
  ['冷氣', '空調', '除濕機', '濾網', '清潔', '清洗'],
  ['濾芯', '濾心', '淨水器', 'brita', '飲水'],
  ['胸', '胸肌', '臥推', '胸推', '夾胸', '上斜'],
  ['背', '背肌', '下拉', '划船', '引體'],
  ['腿', '腿日', '深蹲', '硬舉', '腿推', '下肢'],
  ['肩', '肩膀', '肩推', '側平舉'],
  ['有氧', '跑步', '慢跑', '飛輪', '游泳'],
  ['健檢', '體檢', '抽血', '看醫生', '醫療'],
  ['帳單', '繳費', '電費', '水費', '信用卡'],
];

const STOP_WORDS = new Set([
  '我',
  '你',
  '他',
  '的',
  '了',
  '嗎',
  '呢',
  '啊',
  '喔',
  '是',
  '在',
  '有',
  '去',
  '做',
  '過',
  '什麼',
  '甚麼',
  '時候',
  '哪天',
  '哪一天',
  '幾天',
  '幾次',
  '多少',
  '上次',
  '最近',
  '一次',
  '幫我',
  '查',
  '查一下',
  '請問',
  '一下',
  '今年',
  '這個月',
  '這週',
  '這周',
  '總共',
  '花',
  '花了',
  '多少錢',
  '最重',
  '紀錄',
  '記錄',
  '？',
  '?',
  '，',
  ',',
  '。',
  ' ',
]);

export function daysDiffFromToday(dateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${dateStr}T00:00:00`);
  return Math.round((today.getTime() - target.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatRelativeDays(dateStr: string): string {
  const diff = daysDiffFromToday(dateStr);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff === -1) return '明天';
  if (diff > 1) return `${diff} 天前`;
  return `${Math.abs(diff)} 天後`;
}

function expandQueryTerms(query: string): string[] {
  const normalized = query.toLowerCase().trim();
  const terms = new Set<string>();

  // Extract English / numeric tokens
  const asciiTokens = normalized.match(/[a-z0-9]+/g) || [];
  for (const tok of asciiTokens) {
    if (tok.length >= 2) terms.add(tok);
  }

  // Extract Chinese character bigrams & trigrams + direct synonym matches
  for (const group of SYNONYM_GROUPS) {
    if (group.some((word) => normalized.includes(word))) {
      for (const w of group) terms.add(w);
    }
  }

  // Strip punctuation and stopwords to get meaningful CJK chunks
  const cleaned = normalized
    .replace(/[？?！!，,。.\s]+/g, ' ')
    .replace(
      /(我|請問|幫我查|查一下|什麼時候|甚麼時候|哪一天|哪天|上次|最近一次|今年|這個月|這週|這周|總共|花了多少錢|多少錢|幾次|最重多少|最重|的|了|嗎|呢)/g,
      ' '
    )
    .trim();

  const chunks = cleaned.split(/\s+/).filter(Boolean);
  for (const chunk of chunks) {
    if (STOP_WORDS.has(chunk)) continue;
    terms.add(chunk);
    if (chunk.length >= 2) {
      for (let i = 0; i <= chunk.length - 2; i++) {
        const bg = chunk.slice(i, i + 2);
        if (!STOP_WORDS.has(bg)) terms.add(bg);
      }
    }
  }

  return Array.from(terms).filter((t) => t.length > 0 && !STOP_WORDS.has(t));
}

function scoreText(text: string, query: string, terms: string[]): number {
  const lower = text.toLowerCase();
  let score = 0;
  const cleanQuery = query.toLowerCase().replace(/[？?！!，,。.\s]+/g, '');

  if (cleanQuery.length >= 2 && lower.includes(cleanQuery)) {
    score += 20;
  }

  // Check if primary group keyword appears in query AND text
  for (const group of SYNONYM_GROUPS) {
    const inQuery = group.some((w) => cleanQuery.includes(w));
    if (inQuery) {
      for (const w of group) {
        if (lower.includes(w)) {
          score += cleanQuery.includes(w) ? 14 : 8;
        }
      }
    }
  }

  for (const term of terms) {
    if (lower.includes(term)) {
      score += term.length >= 2 ? 5 : 2;
    }
  }
  return score;
}

export function retrieveRelevantRecords(query: string, data: ButlerData, limit = 8): SearchHit[] {
  const terms = expandQueryTerms(query);
  const hits: SearchHit[] = [];

  for (const item of data.dailyLogs) {
    const searchable = [
      item.title,
      item.category,
      item.tags.join(' '),
      item.notes || '',
      item.mileage ? `里程 ${item.mileage}` : '',
      item.cost ? `${item.cost}元` : '',
    ].join(' ');
    const score = scoreText(searchable, query, terms);
    if (score > 0) {
      const parts: string[] = [item.category];
      if (item.cost) parts.push(`NT$ ${item.cost.toLocaleString()}`);
      if (item.mileage) parts.push(`里程 ${item.mileage.toLocaleString()} km`);
      hits.push({
        kind: 'daily',
        id: item.id,
        date: item.logDate,
        title: item.title,
        subtitle: parts.join(' · '),
        score,
        badge: '日常',
      });
    }
  }

  for (const item of data.fitnessLogs) {
    const exerciseText = item.exercises
      .map((ex) => `${ex.name} ${ex.weightKg}kg ${ex.reps}下 ${ex.sets}組`)
      .join(' ');
    const searchable = [
      item.title,
      item.focusArea,
      exerciseText,
      item.notes || '',
      '健身 運動 重訓 訓練',
      item.bodyWeightKg ? `體重 ${item.bodyWeightKg}` : '',
    ].join(' ');
    const score = scoreText(searchable, query, terms);
    if (score > 0) {
      const topEx = item.exercises[0]
        ? `${item.exercises[0].name} ${item.exercises[0].weightKg > 0 ? `${item.exercises[0].weightKg}kg` : ''}`
        : '';
      hits.push({
        kind: 'fitness',
        id: item.id,
        date: item.workoutDate,
        title: `${item.title}（${item.focusArea}）`,
        subtitle: `${item.durationMin} 分鐘${topEx ? ` · ${topEx}` : ''}`,
        score,
        badge: '健身',
      });
    }
  }

  for (const item of data.calendarEvents) {
    const searchable = [
      item.title,
      item.category,
      item.location || '',
      item.notes || '',
      '行程 行事曆 提醒 待辦',
    ].join(' ');
    const score = scoreText(searchable, query, terms);
    if (score > 0) {
      hits.push({
        kind: 'calendar',
        id: item.id,
        date: item.eventDate,
        title: item.title,
        subtitle: `${item.startTime || '全天'}${item.location ? ` · ${item.location}` : ''}`,
        score,
        badge: '行程',
      });
    }
  }

  return hits
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.date.localeCompare(a.date);
    })
    .slice(0, limit);
}

/**
 * Built-in local intelligent Q&A engine (zero API key required).
 */
export function answerLocally(
  query: string,
  data: ButlerData
): { answer: string; sources: SearchHit[] } {
  const q = query.trim();
  const lower = q.toLowerCase();
  const todayStr = formatDateLocal(new Date());
  const currentMonth = todayStr.slice(0, 7);

  // 0. Shift schedule query (班表 / 上什麼班 / 休假 / 早班 / 晚班 / 中班 / 日班)
  if (/(班表|上什麼班|上甚麼班|什麼班|甚麼班|值班|休假|排休|早班|中班|晚班|日班|大夜|小夜)/.test(q)) {
    const sched = data.shiftSchedule;
    const assign = sched?.assignments || {};
    const typeMap = new Map((sched?.shiftTypes || []).map((t) => [t.id, t]));
    const allDates = Object.keys(assign).sort();

    if (allDates.length === 0) {
      return {
        answer: '目前還沒有排班紀錄，可以先到「行事曆 → 班表行事曆」點「排班／循環設定」建立循環班表喔！',
        sources: [],
      };
    }

    // Specific date query (今天 / 明天 / 後天 / YYYY-MM-DD / MM/DD / M月D日)
    let targetYmd: string | null = null;
    const now = new Date();
    if (/今天|今日/.test(q)) {
      targetYmd = todayStr;
    } else if (/明天|明日/.test(q)) {
      const d = new Date(now);
      d.setDate(d.getDate() + 1);
      targetYmd = formatDateLocal(d);
    } else if (/後天/.test(q)) {
      const d = new Date(now);
      d.setDate(d.getDate() + 2);
      targetYmd = formatDateLocal(d);
    } else {
      const fullM = q.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
      const shortM = q.match(/(\d{1,2})[/月.-](\d{1,2})[日號]?/);
      if (fullM) {
        targetYmd = `${fullM[1]}-${fullM[2].padStart(2, '0')}-${fullM[3].padStart(2, '0')}`;
      } else if (shortM) {
        targetYmd = `${now.getFullYear()}-${shortM[1].padStart(2, '0')}-${shortM[2].padStart(2, '0')}`;
      }
    }

    if (targetYmd) {
      const sid = assign[targetYmd];
      const st = sid ? typeMap.get(sid) : undefined;
      if (!st) {
        return {
          answer: `${targetYmd}（${formatRelativeDays(targetYmd)}）目前尚未排班。`,
          sources: [],
        };
      }
      return {
        answer: `${targetYmd}（${formatRelativeDays(targetYmd)}）的班別是：**${st.name}（${st.label}）**${st.timeRange ? `，時段 ${st.timeRange}` : ''}。`,
        sources: [
          {
            kind: 'calendar',
            id: `shift-${targetYmd}`,
            date: targetYmd,
            title: `班表：${st.name}（${st.label}）`,
            subtitle: st.timeRange || (st.isOff ? '休假日' : '排班日'),
            score: 100,
            badge: '班表',
          },
        ],
      };
    }

    // Off-day / rest query or monthly summary
    const isNextMonth = /下個月|下月/.test(q);
    const refMonthDate = new Date(now.getFullYear(), now.getMonth() + (isNextMonth ? 1 : 0), 1);
    const targetMonth = `${refMonthDate.getFullYear()}-${String(refMonthDate.getMonth() + 1).padStart(2, '0')}`;

    if (/(休假|排休|哪幾天休|休幾天)/.test(q)) {
      const offDates = allDates.filter((d) => {
        if (!d.startsWith(targetMonth)) return false;
        const st = typeMap.get(assign[d]);
        return Boolean(st?.isOff);
      });
      if (offDates.length === 0) {
        return {
          answer: `${targetMonth} 目前沒有標記為休假／國假的排班日期。`,
          sources: [],
        };
      }
      const listStr = offDates
        .map((d) => `${d.slice(5)}（${typeMap.get(assign[d])?.label || '休'}）`)
        .join('、');
      return {
        answer: `${targetMonth} 共有 ${offDates.length} 天休假：\n${listStr}`,
        sources: [],
      };
    }

    // Default: show next 7 upcoming scheduled days
    const upcomingShifts = allDates.filter((d) => d >= todayStr).slice(0, 7);
    if (upcomingShifts.length > 0) {
      const lines = ['你接下來 7 天的班表：'];
      for (const d of upcomingShifts) {
        const st = typeMap.get(assign[d]);
        if (!st) continue;
        lines.push(
          `• ${d}（${formatRelativeDays(d)}）：${st.name}（${st.label}）${st.timeRange ? ` · ${st.timeRange}` : ''}`
        );
      }
      return {
        answer: lines.join('\n'),
        sources: [],
      };
    }
  }

  // 0.5 Fuel economy query (油耗 / 每公里油錢 / 平均油耗)
  if (/(油耗|一公升跑|每公升|每公里油錢|耗油)/.test(q)) {
    const fuel = computeFuelAnalytics(data.dailyLogs);
    if (fuel.vehiclesWithData.length === 0) {
      return {
        answer: '目前還沒有加油公升數與里程紀錄，在日常速記輸入「機車加油 4.5公升 里程50588」就可以開始追蹤油耗！',
        sources: [],
      };
    }

    const askedCar = /(汽車|開車|房車|休旅車|四輪)/.test(q);
    const askedMoto = /(機車|摩托車|重機|二輪)/.test(q);
    const targetVehicles: VehicleType[] = askedCar
      ? ['汽車']
      : askedMoto
        ? ['機車']
        : fuel.vehiclesWithData;

    const lines: string[] = [];
    const sources: SearchHit[] = [];

    for (const v of targetVehicles) {
      const s = fuel.byVehicle[v];
      if (!s || s.records.length === 0) {
        lines.push(`• ${v}：目前還沒有加油紀錄。`);
        continue;
      }
      if (s.avgKmPerLiter === undefined) {
        lines.push(
          `• ${v}：目前已記錄 ${s.records.length} 筆加油（最新里程 ${s.latestMileage?.toLocaleString() ?? '未填'} km），只要再記錄下一次加油與里程就會自動算出油耗！`
        );
      } else {
        lines.push(
          `• ${v}：最新油耗 **${s.latestKmPerLiter} km/L**，平均油耗 **${s.avgKmPerLiter} km/L**（累計追蹤 ${s.totalDistanceKm.toLocaleString()} km${s.avgCostPerKm ? ` · 平均每公里油錢 NT$ ${s.avgCostPerKm}` : ''}）。`
        );
      }
      const recent = s.records[s.records.length - 1];
      if (recent) {
        sources.push({
          kind: 'daily',
          id: recent.log.id,
          date: recent.log.logDate,
          title: recent.log.title,
          subtitle: `${recent.liters} L${recent.mileage ? ` · ${recent.mileage.toLocaleString()} km` : ''}${recent.kmPerLiter ? ` · ${recent.kmPerLiter} km/L` : ''}`,
          score: 100,
          badge: '油耗',
        });
      }
    }

    return {
      answer: lines.join('\n'),
      sources,
    };
  }

  // 1. Upcoming schedule / calendar query
  if (/(行程|待辦|要幹嘛|要做什麼|提醒|明天|這週|這周|接下來)/.test(q)) {
    const upcoming = data.calendarEvents
      .filter((e) => !e.completed && e.eventDate >= todayStr)
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate));

    const dueSoon = data.dailyLogs
      .filter((d) => d.nextDueDate && d.nextDueDate >= todayStr)
      .sort((a, b) => (a.nextDueDate || '').localeCompare(b.nextDueDate || ''))
      .slice(0, 3);

    if (upcoming.length === 0 && dueSoon.length === 0) {
      return {
        answer: '目前接下來沒有未完成的待辦行程或保養提醒，時間很充裕喔！',
        sources: [],
      };
    }

    const lines: string[] = [];
    if (upcoming.length > 0) {
      lines.push(`接下來有 ${upcoming.length} 項預定行程：`);
      for (const e of upcoming.slice(0, 5)) {
        lines.push(
          `• ${e.eventDate}（${formatRelativeDays(e.eventDate)}）${e.startTime ? ` ${e.startTime}` : ''}：${e.title}${e.location ? ` @ ${e.location}` : ''}`
        );
      }
    }
    if (dueSoon.length > 0) {
      lines.push('\n即將到期的日常保養提醒：');
      for (const d of dueSoon) {
        lines.push(
          `• ${d.nextDueDate}（${formatRelativeDays(d.nextDueDate!)}）：${d.title} 預計再次保養/更換`
        );
      }
    }

    return {
      answer: lines.join('\n'),
      sources: upcoming.slice(0, 5).map((e) => ({
        kind: 'calendar',
        id: e.id,
        date: e.eventDate,
        title: e.title,
        subtitle: `${e.startTime || '全天'}${e.location ? ` · ${e.location}` : ''}`,
        score: 100,
        badge: '行程',
      })),
    };
  }

  // 2. Fitness PR / Weight / Frequency query
  if (/(健身|重訓|運動|臥推|深蹲|硬舉|體重|練胸|練背|練腿)/.test(q)) {
    const sortedFit = [...data.fitnessLogs].sort((a, b) =>
      b.workoutDate.localeCompare(a.workoutDate)
    );

    // Body weight query
    if (/體重/.test(q)) {
      const withWeight = sortedFit.filter((f) => typeof f.bodyWeightKg === 'number');
      if (withWeight.length === 0) {
        return { answer: '目前還沒有體重紀錄，可以在「健身記錄」新增訓練時順手填寫體重。', sources: [] };
      }
      const latest = withWeight[0];
      const oldest = withWeight[withWeight.length - 1];
      const delta = Number(((latest.bodyWeightKg || 0) - (oldest.bodyWeightKg || 0)).toFixed(1));
      const deltaStr = delta === 0 ? '持平' : delta > 0 ? `增加 ${delta} kg` : `減少 ${Math.abs(delta)} kg`;
      return {
        answer: `你最近一次紀錄的體重是 ${latest.bodyWeightKg} kg（${latest.workoutDate}，${formatRelativeDays(latest.workoutDate)}）。\n與最早一筆紀錄（${oldest.workoutDate}，${oldest.bodyWeightKg} kg）相比，變化為${deltaStr}。`,
        sources: withWeight.slice(0, 3).map((f) => ({
          kind: 'fitness',
          id: f.id,
          date: f.workoutDate,
          title: `${f.title} · 體重 ${f.bodyWeightKg} kg`,
          subtitle: `${f.focusArea} · ${f.durationMin} 分鐘`,
          score: 90,
          badge: '健身',
        })),
      };
    }

    // Specific exercise PR query
    const prKeywords = ['臥推', '深蹲', '硬舉', '下拉', '划船', '腿推', '彎舉', '肩推', '夾胸', '下壓'];
    const matchedExKey = prKeywords.find((k) => q.includes(k));
    if (matchedExKey) {
      let bestWeightKg = -1;
      let bestDate = '';
      let bestDetail = '';
      let bestLogId = '';
      const matchedLogs: SearchHit[] = [];

      for (const f of sortedFit) {
        for (const ex of f.exercises) {
          if (ex.name.includes(matchedExKey)) {
            const unit = ex.unit || 'kg';
            const rawVal = typeof ex.inputWeight === 'number' ? ex.inputWeight : ex.weightKg;
            const label = unit === 'lb' ? `${rawVal} lb (≈${ex.weightKg} kg)` : `${rawVal} kg`;
            matchedLogs.push({
              kind: 'fitness',
              id: f.id,
              date: f.workoutDate,
              title: `${ex.name} ${label} × ${ex.reps}下 × ${ex.sets}組`,
              subtitle: `${f.title} · ${f.workoutDate}`,
              score: 95,
              badge: '健身',
            });
            if (ex.weightKg > bestWeightKg) {
              bestWeightKg = ex.weightKg;
              bestDate = f.workoutDate;
              bestDetail = `${ex.name} ${label} × ${ex.reps} 下 × ${ex.sets} 組`;
              bestLogId = f.id;
            }
          }
        }
      }

      if (bestWeightKg >= 0 && bestLogId) {
        return {
          answer: `關於「${matchedExKey}」，你的最佳紀錄（PR）是在 ${bestDate}（${formatRelativeDays(bestDate)}）：\n🏆 ${bestDetail}\n\n共找到 ${matchedLogs.length} 筆相關訓練紀錄。`,
          sources: matchedLogs.slice(0, 4),
        };
      }
    }

    // Monthly count & general fitness summary
    if (/(幾次|次數|這個月|本月|統計|最近)/.test(q) && !/(練胸|練背|練腿)/.test(q)) {
      const thisMonthLogs = sortedFit.filter((f) => f.workoutDate.startsWith(currentMonth));
      const totalMin = thisMonthLogs.reduce((acc, f) => acc + f.durationMin, 0);
      const areas = thisMonthLogs.reduce<Record<string, number>>((acc, f) => {
        acc[f.focusArea] = (acc[f.focusArea] || 0) + 1;
        return acc;
      }, {});
      const areaSummary = Object.entries(areas)
        .map(([k, v]) => `${k} ${v} 次`)
        .join('、');

      return {
        answer: `這個月（${currentMonth}）你總共完成了 ${thisMonthLogs.length} 次健身訓練，累計運動 ${totalMin} 分鐘${areaSummary ? `（部位分佈：${areaSummary}）` : ''}。\n最近一次訓練是 ${sortedFit[0]?.workoutDate || '尚無'} 的「${sortedFit[0]?.title || ''}」。`,
        sources: thisMonthLogs.slice(0, 5).map((f) => ({
          kind: 'fitness',
          id: f.id,
          date: f.workoutDate,
          title: `${f.title}（${f.focusArea}）`,
          subtitle: `${f.durationMin} 分鐘 · ${f.exercises.length} 個動作`,
          score: 90,
          badge: '健身',
        })),
      };
    }
  }

  // 3. General retrieval across all records (e.g., "我什麼時候換輪胎的？", "機車保養花了多少錢？")
  const hits = retrieveRelevantRecords(q, data, 6);

  if (hits.length === 0) {
    return {
      answer: `在你的行事曆、日常記錄和健身記錄中，暫時找不到與「${q}」直接相關的資料。\n你可以試著換個關鍵字（例如：輪胎、機油、牙醫、臥推、冷氣），或到對應頁面新增一筆紀錄！`,
      sources: [],
    };
  }

  // Sort top strong matches by date descending for chronological reporting
  const maxScore = hits[0].score;
  const strongHits = hits
    .filter((h) => h.score >= Math.max(8, maxScore * 0.55))
    .sort((a, b) => b.date.localeCompare(a.date));

  const primary = strongHits[0] || hits[0];

  // Cost aggregation query
  if (/(多少錢|花費|花了|費用|開銷)/.test(lower)) {
    const matchedDailyIds = new Set(strongHits.filter((h) => h.kind === 'daily').map((h) => h.id));
    const matchedDailies = data.dailyLogs.filter((d) => matchedDailyIds.has(d.id));
    const totalCost = matchedDailies.reduce((sum, d) => sum + (d.cost || 0), 0);

    if (matchedDailies.length > 0 && totalCost > 0) {
      const breakdown = matchedDailies
        .sort((a, b) => b.logDate.localeCompare(a.logDate))
        .map(
          (d) =>
            `• ${d.logDate}：${d.title}${d.cost ? `（NT$ ${d.cost.toLocaleString()}）` : ''}`
        )
        .join('\n');
      return {
        answer: `相關紀錄共有 ${matchedDailies.length} 筆，累計花費 NT$ ${totalCost.toLocaleString()}：\n${breakdown}`,
        sources: strongHits.slice(0, 5),
      };
    }
  }

  // Build detailed answer for the most recent matching record
  let detailBlock = '';
  if (primary.kind === 'daily') {
    const rec = data.dailyLogs.find((d) => d.id === primary.id) as DailyLog | undefined;
    if (rec) {
      const extras: string[] = [];
      if (rec.cost) extras.push(`花費 NT$ ${rec.cost.toLocaleString()}`);
      if (rec.mileage) extras.push(`當時里程 ${rec.mileage.toLocaleString()} km`);
      if (rec.nextDueDate)
        extras.push(`預計下次提醒：${rec.nextDueDate}（${formatRelativeDays(rec.nextDueDate)}）`);
      detailBlock = `你最近一次相關紀錄是在 ${rec.logDate}（${formatRelativeDays(rec.logDate)}）：\n📌 ${rec.title}${extras.length ? `\n💰 ${extras.join('｜')}` : ''}${rec.notes ? `\n📝 備註：${rec.notes}` : ''}`;
    }
  } else if (primary.kind === 'fitness') {
    const rec = data.fitnessLogs.find((f) => f.id === primary.id);
    if (rec) {
      const exList = rec.exercises
        .map((e) => `${e.name}${e.weightKg > 0 ? ` ${e.weightKg}kg` : ''} × ${e.reps}下 × ${e.sets}組`)
        .join('、');
      detailBlock = `你最近一次相關健身紀錄是在 ${rec.workoutDate}（${formatRelativeDays(rec.workoutDate)}）：\n🏋️ ${rec.title}（${rec.focusArea}，${rec.durationMin} 分鐘）\n📋 動作：${exList}${rec.notes ? `\n📝 備註：${rec.notes}` : ''}`;
    }
  } else {
    const rec = data.calendarEvents.find((c) => c.id === primary.id);
    if (rec) {
      detailBlock = `在行事曆中找到相關行程：${rec.eventDate}（${formatRelativeDays(rec.eventDate)}）${rec.startTime ? ` ${rec.startTime}` : ''}：\n📅 ${rec.title}${rec.location ? ` @ ${rec.location}` : ''}${rec.notes ? `\n📝 備註：${rec.notes}` : ''}`;
    }
  }

  if (strongHits.length > 1) {
    const others = strongHits
      .slice(1, 4)
      .map((h) => `• ${h.date}（${formatRelativeDays(h.date)}）：${h.title}`)
      .join('\n');
    detailBlock += `\n\n另外也查到較早期的 ${strongHits.length - 1} 筆相關紀錄：\n${others}`;
  }

  return {
    answer: detailBlock,
    sources: strongHits.slice(0, 5),
  };
}

/**
 * Hybrid AI Engine: uses Gemini or OpenAI API with RAG context if configured,
 * otherwise runs the built-in local smart engine (and gracefully falls back on error).
 */
export async function askButlerAI(
  query: string,
  data: ButlerData,
  settings: AppSettings
): Promise<{ answer: string; sources: SearchHit[]; providerLabel: string }> {
  const localResult = answerLocally(query, data);
  const retrieved =
    localResult.sources.length > 0
      ? localResult.sources
      : retrieveRelevantRecords(query, data, 6);

  const wantsGemini = settings.aiProvider === 'gemini' && settings.geminiApiKey.trim().length > 0;
  const wantsOpenAI = settings.aiProvider === 'openai' && settings.openaiApiKey.trim().length > 0;

  if (!wantsGemini && !wantsOpenAI) {
    return {
      ...localResult,
      providerLabel: '內建智慧引擎',
    };
  }

  const today = formatDateLocal(new Date());
  const fuelSummary = computeFuelAnalytics(data.dailyLogs);
  const shiftTypesMap = new Map((data.shiftSchedule?.shiftTypes || []).map((t) => [t.id, t]));
  const recentMonthPrefix = today.slice(0, 7);
  const nextMonthDate = new Date();
  nextMonthDate.setMonth(nextMonthDate.getMonth() + 1);
  const nextMonthPrefix = `${nextMonthDate.getFullYear()}-${String(nextMonthDate.getMonth() + 1).padStart(2, '0')}`;
  const shiftEntries = Object.entries(data.shiftSchedule?.assignments || {})
    .filter(([d]) => d.startsWith(recentMonthPrefix) || d.startsWith(nextMonthPrefix))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, sid]) => {
      const st = shiftTypesMap.get(sid);
      return { date, shift: st?.name || sid, label: st?.label || '', isOff: Boolean(st?.isOff) };
    });

  const compactFitnessLogs = [...data.fitnessLogs]
    .sort((a, b) => b.workoutDate.localeCompare(a.workoutDate))
    .slice(0, 45)
    .map((f) => {
      if (!f.garminMetrics) return f;
      const { series: _omitSeries, ...summaryMetrics } = f.garminMetrics;
      return { ...f, garminMetrics: summaryMetrics };
    });

  const compactDailyLogs = [...data.dailyLogs]
    .sort((a, b) => b.logDate.localeCompare(a.logDate))
    .slice(0, 80);

  const compactCalendar = [...data.calendarEvents]
    .sort((a, b) => b.eventDate.localeCompare(a.eventDate))
    .slice(0, 40);

  const contextPayload = {
    today,
    calendarEvents: compactCalendar,
    shiftSchedule: shiftEntries,
    dailyLogs: compactDailyLogs,
    fuelAnalytics: Object.fromEntries(
      fuelSummary.vehiclesWithData.map((v) => {
        const s = fuelSummary.byVehicle[v];
        return [
          v,
          {
            recordCount: s.records.length,
            latestMileage: s.latestMileage,
            latestKmPerLiter: s.latestKmPerLiter,
            avgKmPerLiter: s.avgKmPerLiter,
            avgCostPerKm: s.avgCostPerKm,
            totalDistanceKm: s.totalDistanceKm,
          },
        ];
      })
    ),
    fitnessLogs: compactFitnessLogs,
  };

  const systemPrompt = `你是一位親切、專業且擅長數據分析的「個人生活管家（LifeButler）」，使用繁體中文（台灣用語）回答。
今天日期是 ${today}。
你可以讀取使用者的完整個人資料：行事曆、循環班表、日常與花費保養記錄、汽機車油耗統計、重訓動作重量紀錄、以及 Garmin 有氧運動表現（配速、心率、步頻、距離、訓練負荷、VO2Max 等）。
請嚴格根據以下 JSON 資料回答與分析：
1. 查詢紀錄時，清楚指出具體日期與「距離今天幾天前／幾天後」。
2. 當使用者要求「分析、統計、趨勢、建議」時，主動整理關鍵數字、變化趨勢、亮點與具體可執行的改善建議（例如結合班表休假日建議訓練安排、分析配速與重訓進步幅度、檢查保養與油耗變化）。
3. 回答條理分明、簡潔好讀，絕對不要捏造資料中不存在的紀錄。

使用者資料 JSON：
${JSON.stringify(contextPayload)}`;

  try {
    if (wantsGemini) {
      const apiKey = settings.geminiApiKey.trim();
      const geminiModels: { id: string; label: string; thinkingLevel?: 'LOW' }[] = [
        { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', thinkingLevel: 'LOW' },
        { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', thinkingLevel: 'LOW' },
        { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
      ];
      let lastError = '';
      for (const m of geminiModels) {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 18000);
        try {
          const generationConfig: Record<string, unknown> = {
            maxOutputTokens: 8192,
          };
          if (m.thinkingLevel) {
            generationConfig.thinkingConfig = { thinkingLevel: m.thinkingLevel };
          }

          const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${m.id}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [{ text: `${systemPrompt}\n\n使用者問題：${query}` }],
                  },
                ],
                generationConfig,
              }),
            }
          );

          if (resp.ok) {
            const json = await resp.json();
            const parts: { text?: string; thought?: boolean }[] =
              json?.candidates?.[0]?.content?.parts || [];
            const text = parts
              .filter((p) => !p.thought && typeof p.text === 'string')
              .map((p) => p.text)
              .join('\n')
              .trim();
            if (text) {
              return {
                answer: text,
                sources: retrieved,
                providerLabel: m.label,
              };
            }
            lastError = `${m.id} 回傳空內容`;
            continue;
          }

          let detail = `HTTP ${resp.status}`;
          try {
            const errJson = await resp.json();
            if (errJson?.error?.message) {
              detail = `HTTP ${resp.status}: ${errJson.error.message}`;
            }
          } catch {
            // ignore non-json error body
          }
          lastError = `${m.id} (${detail})`;

          // Stop immediately if API key itself is invalid or blocked
          if (
            resp.status === 401 ||
            resp.status === 403 ||
            detail.toLowerCase().includes('api key')
          ) {
            throw new Error(`API Key 無效或未啟用 Gemini API（${detail}）`);
          }
        } catch (innerErr) {
          if (innerErr instanceof Error && innerErr.name === 'AbortError') {
            lastError = `${m.id} 回應逾時（>18秒）`;
            continue;
          }
          if (
            innerErr instanceof Error &&
            innerErr.message.includes('API Key 無效')
          ) {
            throw innerErr;
          }
          lastError = innerErr instanceof Error ? innerErr.message : String(innerErr);
        } finally {
          window.clearTimeout(timer);
        }
      }
      throw new Error(`Gemini 呼叫失敗：${lastError}`);
    }

    if (wantsOpenAI) {
      const apiKey = settings.openaiApiKey.trim();
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.2,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: query },
          ],
        }),
      });
      if (!resp.ok) {
        throw new Error(`OpenAI HTTP ${resp.status}`);
      }
      const json = await resp.json();
      const text = json?.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error('OpenAI 回傳空內容');
      return {
        answer: text,
        sources: retrieved,
        providerLabel: 'OpenAI',
      };
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : '連線失敗';
    return {
      answer: `${localResult.answer}\n\n（註：雲端 AI API 呼叫失敗：${errMsg}，已自動切換為內建智慧引擎回答）`,
      sources: localResult.sources,
      providerLabel: '內建引擎（自動備援）',
    };
  }

  return { ...localResult, providerLabel: '內建智慧引擎' };
}

export async function testGeminiApiKey(
  rawApiKey: string
): Promise<{ ok: boolean; message: string }> {
  const apiKey = rawApiKey.trim();
  if (!apiKey) {
    return { ok: false, message: '請先貼上 Gemini API Key（AIza...）' };
  }
  const models: { id: string; label: string; thinkingLevel?: 'LOW' }[] = [
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', thinkingLevel: 'LOW' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', thinkingLevel: 'LOW' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  ];
  let lastMsg = '';
  for (const m of models) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    try {
      const generationConfig: Record<string, unknown> = { maxOutputTokens: 256 };
      if (m.thinkingLevel) {
        generationConfig.thinkingConfig = { thinkingLevel: m.thinkingLevel };
      }
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${m.id}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: '回覆「OK」即可' }] }],
            generationConfig,
          }),
        }
      );
      if (resp.ok) {
        return { ok: true, message: `連線成功！已啟用 ${m.label}` };
      }
      let detail = `HTTP ${resp.status}`;
      try {
        const errJson = await resp.json();
        if (errJson?.error?.message) detail = errJson.error.message;
      } catch {
        // ignore
      }
      lastMsg = `${m.id}：${detail}`;
      if (resp.status === 401 || resp.status === 403 || detail.toLowerCase().includes('api key')) {
        return { ok: false, message: `金鑰無效（${detail}），請確認是否從 Google AI Studio 複製最新金鑰` };
      }
    } catch (e) {
      lastMsg = e instanceof Error && e.name === 'AbortError' ? `${m.id} 逾時` : String(e);
    } finally {
      window.clearTimeout(timer);
    }
  }
  return { ok: false, message: `連線失敗（${lastMsg}）` };
}

export interface ParsedLineItem {
  name: string;
  amount: number;
}

export interface ParsedDailyDetails {
  log: Omit<DailyLog, 'id' | 'createdAt' | 'updatedAt'>;
  location?: string;
  nextMileageHint?: number;
  items: ParsedLineItem[];
  hasExtractedKeyInfo: boolean;
}

function addDaysToDateStr(baseDateStr: string, days: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return formatDateLocal(dt);
}

function addMonthsToDateStr(baseDateStr: string, months: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const dt = new Date(y, m - 1 + months, d);
  return formatDateLocal(dt);
}

function parseWeekdayOffset(today: Date, weekdayChar: string): string {
  const map: Record<string, number> = {
    日: 0,
    天: 0,
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
  };
  const target = map[weekdayChar];
  if (target === undefined) return formatDateLocal(today);
  const curr = today.getDay();
  const diff = curr + 7 - target;
  const d = new Date(today);
  d.setDate(d.getDate() - diff);
  return formatDateLocal(d);
}

const NON_ITEM_PREFIX_RE = /^(?:花了?|花費|費用|總共|共|合計|總計|付了?|刷了?|大約|約|金額|價格)$/;

/**
 * Rich natural-language key-info extractor for Taiwan daily life logs.
 * Supports both single-event logs and multi-item logs like:
 * - "昨天去信義車行換機車後輪(米其林) 花了1,650元 里程24800km 3個月後檢查 #機車"
 * - "麥當勞 牛肉堡2000元 雞肉堡1000元"
 */
export function parseQuickDailyDetails(input: string): ParsedDailyDetails {
  const raw = input.trim();
  let text = raw;
  const today = new Date();
  const todayStr = formatDateLocal(today);
  let logDate = todayStr;
  let extractedDate = false;

  // 1. Extract explicit nextDueDate & next mileage FIRST
  let nextDueDate: string | undefined;
  let nextMileageHint: number | undefined;

  const nextMileMatch = text.match(
    /(?:下次|預計|再)\s*(\d{1,3}(?:,\d{3})+|\d{3,6})\s*(?:km|公里)(?:再?(?:換|保養|檢查))?/i
  );
  if (nextMileMatch) {
    nextMileageHint = Number(nextMileMatch[1].replace(/,/g, ''));
    text = text.replace(nextMileMatch[0], ' ');
  }

  const nextFullDateMatch = text.match(
    /(?:下次|提醒|回診|到期|預計|再換|複診)\s*[:：]?\s*(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})\s*[日號]?/
  );
  if (nextFullDateMatch) {
    nextDueDate = `${nextFullDateMatch[1]}-${nextFullDateMatch[2].padStart(2, '0')}-${nextFullDateMatch[3].padStart(2, '0')}`;
    text = text.replace(nextFullDateMatch[0], ' ');
  } else {
    const nextShortDateMatch = text.match(
      /(?:下次|提醒|回診|到期|預計|再換|複診)\s*[:：]?\s*(\d{1,2})\s*[/月]\s*(\d{1,2})\s*[日號]?/
    );
    if (nextShortDateMatch) {
      const m = Number(nextShortDateMatch[1]);
      const d = Number(nextShortDateMatch[2]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        let year = today.getFullYear();
        const candidate = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (candidate < todayStr) year += 1;
        nextDueDate = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        text = text.replace(nextShortDateMatch[0], ' ');
      }
    }
  }

  // 2. Extract logDate (full date, short M/D, or relative date)
  const fullDateMatch = text.match(/(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})\s*[日號]?/);
  if (fullDateMatch) {
    logDate = `${fullDateMatch[1]}-${fullDateMatch[2].padStart(2, '0')}-${fullDateMatch[3].padStart(2, '0')}`;
    text = text.replace(fullDateMatch[0], ' ');
    extractedDate = true;
  } else {
    const shortDateMatch = text.match(
      /(?:^|[\s，,、])(\d{1,2})\s*[/月]\s*(\d{1,2})\s*[日號]?(?=[\s，,、]|$|\D)/
    );
    if (shortDateMatch) {
      const m = Number(shortDateMatch[1]);
      const d = Number(shortDateMatch[2]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        let year = today.getFullYear();
        const candidate = new Date(year, m - 1, d);
        if (candidate.getTime() - today.getTime() > 7 * 86400000) year -= 1;
        logDate = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        text = text.replace(shortDateMatch[0], ' ');
        extractedDate = true;
      }
    }
  }

  if (!extractedDate) {
    const daysAgoMatch = text.match(/(\d{1,2})\s*天前/);
    const lastWeekMatch = text.match(/(?:上週|上周|上禮拜)([一二三四五六日天])/);
    if (text.includes('大前天')) {
      logDate = addDaysToDateStr(todayStr, -3);
      text = text.replace(/大前天/g, ' ');
      extractedDate = true;
    } else if (text.includes('前天')) {
      logDate = addDaysToDateStr(todayStr, -2);
      text = text.replace(/前天/g, ' ');
      extractedDate = true;
    } else if (text.includes('昨天')) {
      logDate = addDaysToDateStr(todayStr, -1);
      text = text.replace(/昨天/g, ' ');
      extractedDate = true;
    } else if (text.includes('今天')) {
      text = text.replace(/今天/g, ' ');
      extractedDate = true;
    } else if (daysAgoMatch) {
      logDate = addDaysToDateStr(todayStr, -Number(daysAgoMatch[1]));
      text = text.replace(daysAgoMatch[0], ' ');
      extractedDate = true;
    } else if (lastWeekMatch) {
      logDate = parseWeekdayOffset(today, lastWeekMatch[1]);
      text = text.replace(lastWeekMatch[0], ' ');
      extractedDate = true;
    }
  }

  // 3. Relative nextDueDate (computed from logDate)
  if (!nextDueDate) {
    const relRemMatch = text.match(
      /(?:(?:下次|提醒|預計)\s*)?(半年|半個?年|(\d{1,2})\s*(個?月|週|周|星期|禮拜|天|年))\s*後(?:再?(?:換|更換|檢查|保養|回診|清潔|清洗|洗|複診))?/
    );
    if (relRemMatch) {
      if (relRemMatch[1].startsWith('半')) {
        nextDueDate = addMonthsToDateStr(logDate, 6);
      } else {
        const num = Number(relRemMatch[2]);
        const unit = relRemMatch[3];
        if (unit.includes('年')) nextDueDate = addMonthsToDateStr(logDate, num * 12);
        else if (unit.includes('月')) nextDueDate = addMonthsToDateStr(logDate, num);
        else if (unit === '天') nextDueDate = addDaysToDateStr(logDate, num);
        else nextDueDate = addDaysToDateStr(logDate, num * 7);
      }
      text = text.replace(relRemMatch[0], ' ');
    }
  }

  // 4. Extract explicit #tags
  const explicitTags: string[] = [];
  text = text.replace(/#([^\s#，,、]+)/g, (_m, tag: string) => {
    if (tag.trim()) explicitTags.push(tag.trim());
    return ' ';
  });

  // 5. Extract mileage BEFORE multi-item costs so "里程24800" is never confused with a price
  let mileage: number | undefined;
  const mileMatch =
    text.match(/(?:里程|表數|總里程)\s*[:：]?\s*(\d{1,3}(?:,\d{3})+|\d{2,6})\s*(?:km|公里)?/i) ||
    text.match(/(\d{1,3}(?:,\d{3})+|\d{3,6})\s*(?:km|公里)/i);
  if (mileMatch) {
    mileage = Number(mileMatch[1].replace(/,/g, ''));
    text = text.replace(mileMatch[0], ' ');
  }

  // 5.5 Extract fuel liters (e.g. "4.538公升", "35.2L", "4.2升") & vehicle type
  let fuelLiters: number | undefined;
  let vehicle: VehicleType | undefined;
  const fuelMatch = text.match(/(\d+(?:\.\d{1,3})?)\s*(?:公升|升|L\b|l\b)/);
  if (fuelMatch) {
    const parsedL = Number(fuelMatch[1]);
    if (Number.isFinite(parsedL) && parsedL > 0 && parsedL <= 150) {
      fuelLiters = parsedL;
      text = text.replace(fuelMatch[0], ' ');
    }
  }
  if (/(汽車|開車|房車|休旅車|轎車|貨車|四輪)/.test(raw)) {
    vehicle = '汽車';
  } else if (/(機車|摩托車|重機|速克達|二輪|小綿羊)/.test(raw)) {
    vehicle = '機車';
  } else if (fuelLiters !== undefined) {
    vehicle = fuelLiters > 12 ? '汽車' : '機車';
  }

  // 6. Extract explicit notes after "備註:" / "註:"
  const noteParts: string[] = [];
  const noteMatch = text.match(/(?:備註|註)\s*[:：]\s*(.+)$/);
  if (noteMatch) {
    noteParts.push(noteMatch[1].trim());
    text = text.replace(noteMatch[0], ' ');
  }

  // 7. Extract location / shop (@店家 or 去/在 XXX車行/牙醫/診所/醫院/保養廠/門市)
  let location: string | undefined;
  const atLocMatch = text.match(/@([^\s，,、。]+)/);
  if (atLocMatch) {
    location = atLocMatch[1].trim();
    text = text.replace(atLocMatch[0], ' ');
  } else {
    const shopMatch = text.match(
      /(?:去|在|到)([\u4e00-\u9fa5A-Za-z0-9]{2,12}?(?:機車行|車行|保養廠|輪胎行|加油站|牙醫診所|牙醫|診所|醫院|門市|旗艦店|專賣店|賣場|中心))/
    );
    if (shopMatch) {
      location = shopMatch[1].trim();
      text = text.replace(shopMatch[0], ' ');
    }
  }

  // 8. Extract multi-item <name><price> OR single cost
  let cost: number | undefined;
  let explicitTotal: number | undefined;
  const items: ParsedLineItem[] = [];

  // Pull out explicit "總共/共/合計 3000元" first if there are other amounts in the sentence
  const totalCheckRe = /(?:總共|合計|總計|共)\s*[:：]?\s*(?:NT\$|\$|＄)?\s*(\d{1,3}(?:,\d{3})+|\d{1,6})\s*(?:元|塊|nt)?/i;

  // Match multiple item+price pairs with explicit currency unit (元/塊/NT/$)
  // Allows multi-word alphanumeric product suffixes (e.g. "pixel11 pro", "iPhone 16 Pro") while keeping CJK store prefixes separate.
  const itemWithUnitRe =
    /([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9\-/（）()]{0,16}?(?:\s+(?!\d+(?:,\d{3})*\s*(?:元|塊|nt\b))[A-Za-z0-9][A-Za-z0-9\-/]{0,10}){0,3})\s*(?:(?:NT\$|\$|＄)\s*(\d{1,3}(?:,\d{3})+|\d{1,6})(?:\s*(?:元|塊))?|(\d{1,3}(?:,\d{3})+|\d{1,6})\s*(?:元|塊|nt\b))/gi;

  const unitMatches = Array.from(text.matchAll(itemWithUnitRe));
  const candidateItems: { full: string; name: string; amount: number }[] = [];
  for (const m of unitMatches) {
    const rawName = (m[1] || '').trim().replace(/^(?:購買|買了?|購入)\s*/, '');
    const numStr = (m[2] || m[3] || '').replace(/,/g, '');
    const amount = Number(numStr);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    if (/^(?:總共|合計|總計|共)$/.test(rawName)) {
      explicitTotal = amount;
      text = text.replace(m[0], ' ');
      continue;
    }
    if (!rawName || NON_ITEM_PREFIX_RE.test(rawName)) continue;
    candidateItems.push({ full: m[0], name: rawName, amount });
  }

  const hasExplicitCurrency = /(?:NT\$|\$|＄|\d\s*(?:元|塊|nt\b))/i.test(text);

  if (candidateItems.length >= 2) {
    for (const ci of candidateItems) {
      items.push({ name: ci.name, amount: ci.amount });
      text = text.replace(ci.full, ' ');
    }
    const totM = text.match(totalCheckRe);
    if (totM) {
      explicitTotal = Number(totM[1].replace(/,/g, ''));
      text = text.replace(totM[0], ' ');
    }
    cost = explicitTotal ?? items.reduce((s, it) => s + it.amount, 0);
  } else {
    // Fallback: multi-item WITHOUT currency unit, e.g. "麥當勞 牛肉堡2000 雞肉堡1000"
    // Only run when NO explicit currency marker exists, and require the item name to end with a CJK char
    // so product model numbers like "pixel11", "iPhone16", "jkf484", "S25" are never mistaken for prices.
    const bareItemRe =
      /([\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9\-]{0,12}?[\u4e00-\u9fa5])\s*(\d{1,3}(?:,\d{3})+|\d{2,6})(?![\d.,A-Za-z]|(?:km|公里|天|月|年|週|周|號|日|點|分|秒|kg|lb|公斤|磅|下|組|psi|寸|吋|入|包|盒|瓶|罐|杯|顆|支|件|片|條|公升|升|毫升|公克|克|人|份|樓))/gi;
    const bareMatches = hasExplicitCurrency
      ? []
      : Array.from(text.matchAll(bareItemRe)).filter(
          (m) => !NON_ITEM_PREFIX_RE.test((m[1] || '').trim())
        );
    if (bareMatches.length >= 2) {
      for (const bm of bareMatches) {
        const nm = (bm[1] || '').trim();
        const amt = Number(bm[2].replace(/,/g, ''));
        if (nm && amt > 0) {
          items.push({ name: nm, amount: amt });
          text = text.replace(bm[0], ' ');
        }
      }
      cost = explicitTotal ?? items.reduce((s, it) => s + it.amount, 0);
    } else {
      // Single cost extraction
      const costPatterns = [
        /(?:NT\$|\$|＄)\s*(\d{1,3}(?:,\d{3})+|\d{1,6})(?:\s*(?:元|塊))?/i,
        /(?:花了?|花費|費用|掛號費|總共|共|付了?|刷了?)\s*[:：]?\s*(\d{1,3}(?:,\d{3})+|\d{1,6})\s*(?:元|塊|nt)?/i,
        /(\d{1,3}(?:,\d{3})+|\d{1,6})\s*(?:元|塊|nt\b)/i,
      ];
      for (const pat of costPatterns) {
        const m = text.match(pat);
        if (m) {
          cost = Number(m[1].replace(/,/g, ''));
          text = text.replace(m[0], ' ');
          break;
        }
      }
      if (cost === undefined && explicitTotal !== undefined) cost = explicitTotal;
    }
  }

  // Format itemized notes cleanly
  if (items.length > 0) {
    const itemSummary = items.map((it) => `${it.name} NT$ ${it.amount.toLocaleString()}`).join('、');
    noteParts.unshift(`明細：${itemSummary}`);
  }
  if (location) noteParts.push(`地點：${location}`);
  if (nextMileageHint) noteParts.push(`下次保養里程：約 ${nextMileageHint.toLocaleString()} km`);

  // Clean up remaining text (store / subject prefix)
  const remainingText = text
    .replace(/[，,、+＋]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^(?:去了?|在|到|有|把|買了?|點了?|吃了?)\s*/, '')
    .trim();

  // Build smart title
  let finalTitle = remainingText || (fuelLiters !== undefined ? `${vehicle || '機車'}加油` : raw);
  if (items.length >= 2) {
    const itemNames =
      items.length <= 3
        ? items.map((it) => it.name).join('、')
        : `${items.slice(0, 2).map((it) => it.name).join('、')}等 ${items.length} 項`;
    finalTitle = remainingText ? `${remainingText}（${itemNames}）` : itemNames;
  }

  // 9. Smart category classification
  let category: DailyCategory = '生活備忘';
  if (
    /(機車|汽車|車行|輪胎|輪子|後輪|前輪|機油|齒輪油|保養|煞車|來令片|空濾|電瓶|皮帶|火星塞|胎壓|洗車|驗車|加油|汽油|油錢|中油|台塑)/.test(
      raw
    ) ||
    fuelLiters !== undefined
  ) {
    category = '汽機車保養';
  } else if (
    /(冷氣|洗衣機|除濕機|冰箱|熱水器|水電|修繕|維修|濾網|清潔|大掃除|燈泡|馬桶|漏水)/.test(raw)
  ) {
    category = '居家維修';
  } else if (
    /(看醫生|牙醫|洗牙|拔牙|健檢|抽血|疫苗|打針|掛號|吃藥|醫院|診所|回診|復健|中醫|眼鏡|體檢)/.test(
      raw
    )
  ) {
    category = '醫療健康';
  } else if (
    /(購買|買了?|購入|換新|濾芯|耗材|牙刷|跑鞋|球鞋|鞋子|手機|耳機|保護貼|保護殼|電池|筆電|平板|手錶|相機|pixel|iphone|ipad|macbook|繳費|帳單|訂閱|麥當勞|肯德基|摩斯|星巴克|全聯|好市多|家樂福|超商|7-11|全家|便當|飲料|咖啡|火鍋|拉麵|餐廳|漢堡|牛肉堡|雞肉堡|薯條)/i.test(
      raw
    ) ||
    items.length >= 2
  ) {
    category = '消費換新';
  }

  // 10. Auto keyword tags
  const tags: string[] = [...explicitTags];
  const candidateTags = [
    '機車',
    '汽車',
    '加油',
    '輪胎',
    '後輪',
    '前輪',
    '機油',
    '齒輪油',
    '空濾',
    '煞車',
    '電瓶',
    '保養',
    '洗車',
    '冷氣',
    '濾網',
    '濾芯',
    '洗衣機',
    '除濕機',
    '清潔',
    '牙醫',
    '洗牙',
    '健檢',
    '回診',
    '跑鞋',
    '繳費',
    '訂閱',
    '麥當勞',
    '肯德基',
    '星巴克',
    '全聯',
    '好市多',
    '家樂福',
    '咖啡',
  ];
  for (const t of candidateTags) {
    if (raw.includes(t) && !tags.includes(t)) tags.push(t);
  }
  if (fuelLiters !== undefined && !tags.includes('加油')) tags.push('加油');
  // If multi-item has a clean store/prefix token (like "麥當勞" or "丹丹漢堡"), include it as a tag
  if (items.length >= 2 && remainingText && remainingText.length <= 10 && !tags.includes(remainingText)) {
    tags.unshift(remainingText);
  }
  if (location && !tags.includes(location)) tags.push(location);
  if (tags.length === 0) tags.push(category);

  const hasExtractedKeyInfo = Boolean(
    extractedDate ||
      cost !== undefined ||
      items.length > 0 ||
      mileage !== undefined ||
      fuelLiters !== undefined ||
      nextDueDate ||
      location ||
      nextMileageHint ||
      explicitTags.length > 0 ||
      category !== '生活備忘'
  );

  return {
    log: {
      title: finalTitle,
      logDate,
      category,
      cost,
      mileage,
      fuelLiters,
      vehicle,
      nextDueDate,
      tags: Array.from(new Set(tags)).slice(0, 6),
      notes: noteParts.length > 0 ? noteParts.join(' · ') : undefined,
    },
    location,
    nextMileageHint,
    items,
    hasExtractedKeyInfo,
  };
}

/**
 * Quick one-line natural language parser for daily logs.
 * Example: "今天換機車後輪 1650元 里程24800"
 */
export function parseQuickDailyInput(input: string): Omit<DailyLog, 'id' | 'createdAt' | 'updatedAt'> {
  return parseQuickDailyDetails(input).log;
}
