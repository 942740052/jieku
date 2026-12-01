// 库库划重点 · 从识别阶段已落库的 structured 本地提炼要点
// 设计约束与 convert.ts 一致：纯本地生成，点击/渲染时不调模型；
// 只做"提炼"不做"改写"，截图原文永远原样保留（详情页折叠层展示）。

import { asChatTodos, asNoticeEvents, asTableRows, ensureNoticeEvents, type ChatTodo, type NoticeEvent } from './convert';

export type DigestTagColor = 'mint' | 'butter' | 'sky' | 'lilac';

export interface DigestItem {
  tag: string;
  tagColor: DigestTagColor;
  /** 加粗的核心信息（时间 / 规模等），可空 */
  strong?: string;
  /** 常规文案 */
  text: string;
}

// 通知类日程的口吻彩蛋，按条目顺序循环
const NOTICE_SUFFIX = ['记下来～', '别错过啦！', '到时候见！', '冲鸭！'];

const EMPTY_ITEM: DigestItem = {
  tag: '库库',
  tagColor: 'butter',
  text: '没有可提炼的重点，看看原文吧～',
};

// "2026-12-08 10:00" → "12月8日 10:00"（识别口径为单时区校园场景，省年份更清爽）
function prettyDateTime(iso?: string): string | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return iso;
  return `${+m[2]}月${+m[3]}日 ${m[4]}:${m[5]}`;
}

export function buildDigest(category: string, structured: unknown, extractedText?: string): DigestItem[] {
  // 表格：规模概览 + 列头点名（数据来自 rows 首行原文）
  if (category === 'table') {
    const rows = asTableRows(structured);
    if (rows.length === 0) return [EMPTY_ITEM];
    const header = rows[0].map((c) => String(c ?? '').trim()).filter(Boolean);
    const items: DigestItem[] = [
      {
        tag: '规模',
        tagColor: 'sky',
        strong: `${Math.max(rows.length - 1, 0)} 行 × ${header.length || '?'} 列`,
        text: '表格已认好列，可直接导出 Excel',
      },
    ];
    if (header.length > 0) {
      items.push({ tag: '列头', tagColor: 'lilac', text: header.join(' · ') });
    }
    return items;
  }

  // 聊天：待办清单（闲聊不进重点）
  if (category === 'chat') {
    const todos: ChatTodo[] = asChatTodos(structured);
    if (todos.length === 0) {
      return [{ tag: '聊天', tagColor: 'mint', text: '没发现要行动的事项，放心摸鱼～' }];
    }
    return todos.map((t, i) => ({
      tag: '待办',
      tagColor: i % 2 === 0 ? 'mint' : 'butter',
      strong: t.deadline ? `截止 ${t.deadline}` : undefined,
      text: `${t.task || '（未识别任务）'}${t.source ? `（来自：${t.source}）` : ''}`,
    }));
  }

  // 通知：日程时间轴（start/end 全空时用 extractedText 正则兜底补时间，见 convert.ensureNoticeEvents）
  if (category === 'notice') {
    const events: NoticeEvent[] = ensureNoticeEvents(
      asNoticeEvents(structured),
      extractedText ?? '',
    );
    if (events.length === 0) return [EMPTY_ITEM];
    return events.map((e, i) => ({
      tag: e.summary || '日程',
      tagColor: i % 2 === 0 ? 'mint' : 'butter',
      strong: [prettyDateTime(e.start), prettyDateTime(e.end)].filter(Boolean).join(' ~ ') || undefined,
      text: NOTICE_SUFFIX[i % NOTICE_SUFFIX.length],
    }));
  }

  return [EMPTY_ITEM];
}
