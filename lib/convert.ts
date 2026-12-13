// F5 · 三个一键转换器（纯函数，客户端/服务端均可用）
// 设计意图：转换完全基于识别阶段已落库的 structured 数据，点击时不再次调用模型，
// 保证「一键」的即时体验；转换产物为标准格式（xlsx / ics / 文本），不锁定在产品内。

import * as XLSX from 'xlsx';

// ---------- 结构化数据类型（与识别提示词约定一致） ----------
export interface ChatTodo {
  task?: string;
  deadline?: string;
  source?: string;
}

export interface NoticeEvent {
  summary?: string;
  start?: string; // YYYY-MM-DD HH:mm
  end?: string;
}

export function asChatTodos(structured: unknown): ChatTodo[] {
  const s = structured as { todos?: unknown } | null;
  return Array.isArray(s?.todos) ? (s.todos as ChatTodo[]) : [];
}

export function asNoticeEvents(structured: unknown): NoticeEvent[] {
  const s = structured as { events?: unknown } | null;
  return Array.isArray(s?.events) ? (s.events as NoticeEvent[]) : [];
}

// ---------- structured 归一化（防模型输出形态漂移，2026-12-01 线上取证） ----------
// 已证实的三类漂移：
// 1. rows 被模型多套一层壳：structured: { table: { rows } }（导致详情页显示"无表格数据"）；
// 2. 行宽不齐：某格被拆成多格（7 格 vs 6 列头）→ Excel 导出整列右移、内容溢出到表头之外的列；
// 3. 尾部全空行 / 单元格内含原始换行符。
// normalizeTableRows 是纯函数：vision.ts（识别落库前）与 asTableRows（旧数据转换时）共用，
// 保证库里已落库的旧记录在导出/划重点时同样被修正。
export function normalizeTableRows(rawRows: unknown[]): string[][] {
  // 先统一单元格：字符串化 + 内部换行合并为空格
  const rows = rawRows
    .filter((r) => Array.isArray(r))
    .map((r) => (r as unknown[]).map((c) => String(c ?? '').replace(/[\r\n]+/g, ' ').trim()));
  // 丢弃全空行（尾部空行取证于 demo 数据）
  const nonEmpty = rows.filter((r) => r.some((c) => c !== ''));
  if (nonEmpty.length === 0) return [];
  // 目标宽度：以第一行（表头）为锚。表头尾部的空列是模型幻觉列（E2E 取证：6 列头后跟 3 个空列），
  // 剥掉后数据行里落在这些列的内容（教室/周次）会经下方超宽合并逻辑并回最后一个真实列。
  const first = nonEmpty[0];
  let width = first.length;
  while (width > 1 && first[width - 1] === '') width--;
  return nonEmpty.map((r) => {
    if (r.length <= width) return [...r, ...Array(width - r.length).fill('')];
    // 超宽：width-1 之前的格保留，末格 + 溢出格（width 下标起）合并为一格（过滤空串）
    const inRange = r.slice(0, width - 1);
    const overflow = r.slice(width).filter((c) => c !== '');
    const last = [r[width - 1], ...overflow].filter((c) => c !== '').join(' ');
    return [...inRange, last];
  });
}

export function asTableRows(structured: unknown): string[][] {
  const s = structured as Record<string, unknown> | null;
  // rows 的三种已知落点：structured.rows / structured.table.rows / 顶层 rows（vision 层兜底前落库的旧数据）
  const candidates = [
    s?.rows,
    (s?.table as Record<string, unknown> | undefined)?.rows,
  ];
  for (const cand of candidates) {
    if (Array.isArray(cand) && cand.some((r) => Array.isArray(r))) {
      return normalizeTableRows(cand as unknown[]);
    }
  }
  return [];
}

// ---------- 坐标式表格重建（2026-12-03） ----------
// 取证：模型逐行抄二维数组时，遇到空格会"惯性顺延"把后续内容左移一格（课表 3-4节 周三为空，
// 操作系统被顶到周三列）。坐标式输出（cells 带 r/c）让每个格子自描述，左移在结构上不可能发生；
// 本函数把 {headers, row_labels, cells} 确定性重建为矩形 rows。
export function buildTableRowsFromCells(
  rec: Record<string, unknown>,
  top: Record<string, unknown> = rec,
): string[][] | null {
  const headersRaw = Array.isArray(rec.headers) ? rec.headers : top.headers;
  const labelsRaw = Array.isArray(rec.row_labels) ? rec.row_labels : top.row_labels;
  const cellsRaw = Array.isArray(rec.cells) ? rec.cells : top.cells;
  if (!Array.isArray(headersRaw) || !Array.isArray(labelsRaw) || !Array.isArray(cellsRaw)) return null;
  const headers = (headersRaw as unknown[]).map((h) => String(h ?? '').replace(/[\r\n]+/g, ' ').trim());
  const labels = (labelsRaw as unknown[]).map((l) => String(l ?? '').replace(/[\r\n]+/g, ' ').trim());
  if (headers.length === 0 || labels.length === 0) return null;
  const grid = labels.map(() => headers.map(() => ''));
  for (const cell of cellsRaw as unknown[]) {
    if (!cell || typeof cell !== 'object') continue;
    const cRec = cell as Record<string, unknown>;
    const r = Number(cRec.r);
    const c = Number(cRec.c);
    if (!Number.isInteger(r) || !Number.isInteger(c)) continue;
    if (r < 0 || r >= labels.length || c < 0 || c >= headers.length) continue; // 越界格丢弃
    const text = String(cRec.text ?? '').replace(/[\r\n]+/g, ' ').trim();
    if (!text) continue;
    // 标签复读格剔除（2026-12-09 取证）：坏输出会把列头（"周一"）或本行节次标签
    // （"1-2节 08:30"）原样复读进内容格——这类格子必是垃圾，确定性丢弃
    if (text === headers[c] || text === labels[r]) continue;
    grid[r][c] = grid[r][c] ? `${grid[r][c]} ${text}` : text; // 同格多条合并
  }
  // 首列兜底：提示词要求 cells 只输出 c>=1，模型全输出或全不输出时都由 row_labels 补/让位
  labels.forEach((label, i) => {
    if (label && !grid[i][0]) grid[i][0] = label;
  });
  if (grid.every((row) => row.every((v) => v === ''))) return null;
  return [headers, ...grid];
}

// ---------- 表格质量分（双采样择优，2026-12-09 取证） ----------
// 同一张课表两次识别方差极大（一次列对齐良好、一次标签复读大面积丢内容）。
// 统计"真实内容格"数量——非空、且不是把表头/节次标签原样复读的格；
// 坏输出的特征是把 row_labels/headers 的值复读进内容格，真实课程格趋近 0。
// 2026-12-13 取证：质量分只数内容格时，丢整列（如周五两门课全没）的样本因其他列
// 读出格更多反而胜出。加入列覆盖维度：覆盖列数 × 3（课表一列通常 1–3 门课），
// 丢整列的样本覆盖分损失大于偶发多读出的零散格，择优结果更稳。
export function tableQualityScore(result: { structured: unknown }): number {
  const rows = (result.structured as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows) || rows.length === 0) return -1;
  const headerSet = new Set((rows[0] as unknown[]).map((c) => String(c ?? '').trim()));
  const labelSet = new Set((rows.slice(1) as unknown[][]).map((r) => String(r[0] ?? '').trim()));
  let good = 0;
  const coveredCols = new Set<number>();
  for (const row of rows.slice(1) as unknown[][]) {
    for (let c = 1; c < row.length; c++) {
      const t = String(row[c] ?? '').trim();
      if (!t) continue;
      if (!headerSet.has(t) && !labelSet.has(t)) {
        good++;
        coveredCols.add(c);
      }
    }
  }
  return good + coveredCols.size * 3;
}

// ---------- 通知事件时间兜底（确定性正则，不调模型） ----------
// 线上取证：同一选课通知多次识别，events 可能只有 summary 而 start/end 全空，或 events 为空；
// 「下载日历」会生成空日程。这里从 extracted_text 按校园通知的常见时间写法抽出时间轴补齐。
export function ensureNoticeEvents(events: NoticeEvent[], extractedText: string): NoticeEvent[] {
  const hasTime = (e: NoticeEvent) => !!e.start || !!e.end;
  const allMissing = events.length === 0 || events.every((e) => !hasTime(e));
  if (!allMissing) return events.map((e) => ({ ...e }));

  const times = extractDateTimes(extractedText);
  const filled = events.map((e) => ({ ...e }));
  if (times.length === 0) return filled;

  if (filled.length === 0) {
    // events 缺失：时间两两配对生成
    for (let i = 0; i + 1 < times.length; i += 2) {
      filled.push({ summary: `日程 ${filled.length + 1}`, start: times[i], end: times[i + 1] });
    }
    if (filled.length === 0 && times.length === 1) {
      filled.push({ summary: '日程 1', start: times[0], end: '' });
    }
    return filled;
  }
  // events 存在但时间全空：按出现顺序依次填 start/end
  let ti = 0;
  for (const e of filled) {
    if (!e.start && ti < times.length) e.start = times[ti++];
    if (!e.end && ti < times.length) e.end = times[ti++];
  }
  return filled;
}

// 从中文通知文本抽取时间点（ISO "YYYY-MM-DD HH:mm"）：
// 支持 "2026年12月8日 10:00" / "12月8日10:00" / "12-08 10:00" / "12月8日 10点00"；
// 年份缺省时从上下文推断（"2026-2027学年" 取起始年，否则取文本中首个四位数年份，再兜底当前年）。
function extractDateTimes(text: string): string[] {
  const out: string[] = [];
  let carryYear: number | null = null;
  const schoolYearMatch = text.match(/(\d{4})\s*[-–~至到]\s*\d{4}\s*学年/);
  const anyYearMatch = text.match(/(20\d{2})/);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const re = /(?:(20\d{2})\s*[-/年.])?\s*(\d{1,2})\s*[月/-]\s*(\d{1,2})\s*日?\s*(\d{1,2})[:：点]\s*(\d{2})?分?/g;
  for (const m of text.matchAll(re)) {
    const [, y, mo, d, h, mi] = m;
    const month = Number(mo);
    const day = Number(d);
    const hour = Number(h);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23) continue;
    const year: number = y ? Number(y) : (carryYear ?? (schoolYearMatch ? Number(schoolYearMatch[1]) : anyYearMatch ? Number(anyYearMatch[1]) : new Date().getFullYear()));
    if (!y) carryYear = year;
    out.push(`${year}-${p2(month)}-${p2(day)} ${p2(hour)}:${p2(Number(mi ?? 0))}`);
  }
  return out;
}

// ---------- 表格 → Excel ----------
// 列宽自适应（2026-12-03 线上取证）：不设列宽时 Excel 用默认 8.5 字符宽，中文长单元格
// （"高等数学（下） 教1-201 1-16周"约 30 字符宽）被截断、或在右侧空格时视觉溢出到相邻列，
// 看起来像"内容错位散乱"。按每列最长内容估算宽度（CJK 记 2 字符），下限 10、上限 48。
export function buildExcelBlob(rows: unknown[][], sheetName = 'Sheet1'): Blob {
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  const displayWidth = (s: string) =>
    [...s].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
  const colCount = rows.reduce((m, r) => Math.max(m, r.length), 0);
  worksheet['!cols'] = Array.from({ length: colCount }, (_, c) => {
    let max = 0;
    for (const r of rows) max = Math.max(max, displayWidth(String(r[c] ?? '')));
    return { wch: Math.min(Math.max(max + 2, 10), 48) };
  });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  const buf: ArrayBuffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

// ---------- 聊天 → 待办文本 ----------
export function buildTodoText(todos: ChatTodo[], title = '待办清单'): string {
  const lines: string[] = [`# ${title}`, ''];
  if (todos.length === 0) {
    lines.push('（未从截图中提取到明确待办）');
    return lines.join('\n');
  }
  for (const t of todos) {
    const parts = [`- [ ] ${t.task || '（未识别任务）'}`];
    if (t.deadline) parts.push(` 截止：${t.deadline}`);
    if (t.source) parts.push(`（来自：${t.source}）`);
    lines.push(parts.join(''));
  }
  return lines.join('\n');
}

// ---------- 通知 → 日历 .ics ----------
// 时间为本地浮定时间（无时区后缀），导入端按本时区解释，符合大学生单时区场景。
function icsEscape(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function toIcsDateTime(iso: string, fallback: Date): string | null {
  // "YYYY-MM-DD HH:mm" → "YYYYMMDDTHHmmss"；不合法则用 fallback 时间兜底
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  return `${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}00`;
}

function toUtcStamp(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}` +
    `T${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}Z`
  );
}

export function buildIcsText(events: NoticeEvent[], calendarName = '截库'): string {
  const now = toUtcStamp(new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//jieku//screenshots//CN`,
    'CALSCALE:GREGORIAN',
  ];
  for (const e of events) {
    const startStr = toIcsDateTime(e.start || '', new Date());
    if (!startStr) continue; // 起始时间解析失败的条目跳过，不产出脏事件
    const endStr = toIcsDateTime(e.end || '', new Date());
    const uid = `${crypto.randomUUID()}@jieku`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${now}`,
      `DTSTART:${startStr}`,
      `DTEND:${endStr ?? shiftHour(startStr, 1)}`, // 未给结束时间默认 1 小时
      `SUMMARY:${icsEscape(e.summary || '来自截库的日程')}`,
      `DESCRIPTION:${icsEscape('由截图「截库」识别生成')}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function shiftHour(basic: string, hours: number): string {
  // basic: YYYYMMDDTHHmm00 → 加 N 小时（跨日/月交给 Date 处理）
  const y = +basic.slice(0, 4), mo = +basic.slice(4, 6) - 1, d = +basic.slice(6, 8);
  const h = +basic.slice(9, 11), mi = +basic.slice(11, 13);
  const dt = new Date(y, mo, d, h + hours, mi);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}${p(dt.getMonth() + 1)}${p(dt.getDate())}T${p(dt.getHours())}${p(dt.getMinutes())}00`;
}

// ---------- 通用下载 ----------
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadText(text: string, filename: string, mime = 'text/plain') {
  downloadBlob(new Blob([text], { type: `${mime};charset=utf-8` }), filename);
}
