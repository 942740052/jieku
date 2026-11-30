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

export function asTableRows(structured: unknown): unknown[][] {
  const s = structured as { rows?: unknown } | null;
  return Array.isArray(s?.rows) && (s.rows as unknown[]).every((r) => Array.isArray(r))
    ? (s.rows as unknown[][])
    : [];
}

// ---------- 表格 → Excel ----------
export function buildExcelBlob(rows: unknown[][], sheetName = 'Sheet1'): Blob {
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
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
