'use client';

// F5 · 一键转换交互区（客户端组件）
// 按截图类型只展示适用的转换入口；转换在点击时基于 structured 纯本地生成，不再调模型。
// 可爱风改版（V0.3.1）：糖果按钮 + 待办便签卡——仅换视觉，转换逻辑不动。
import { useState } from 'react';
import {
  buildExcelBlob,
  buildTodoText,
  buildIcsText,
  downloadBlob,
  downloadText,
  asTableRows,
  asChatTodos,
  asNoticeEvents,
  ensureNoticeEvents,
  type ChatTodo,
} from '@/lib/convert';

// 文件名时间戳在组件外生成：react-hooks/purity 规则不允许 render 作用域内出现 Date.now()，
// 抽到组件外的纯辅助函数后，实际调用时机仍是点击时刻，行为不变。
function stamp(prefix: string, ext: string): string {
  return `${prefix}-${Date.now()}.${ext}`;
}

export default function ConvertButtons({
  category,
  structured,
  extractedText = '',
}: {
  category: string;
  structured: unknown;
  extractedText?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [showTodos, setShowTodos] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = asTableRows(structured);
  const todos = asChatTodos(structured);
  // 旧数据兼容：events 时间全空时用识别原文正则兜底补时间（确定性逻辑，不调模型）
  const events = ensureNoticeEvents(asNoticeEvents(structured), extractedText);

  const guard = (fn: () => void) => () => {
    try {
      setError(null);
      fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // —— 表格类：导出 Excel ——
  const tableSection =
    category === 'table' &&
    (rows.length > 0 ? (
      <button
        className="k-candy xls"
        onClick={guard(() =>
          downloadBlob(buildExcelBlob(rows), stamp('截库-表格', 'xlsx')),
        )}
      >
        📊 导出 Excel（{rows.length - 1} 行）
      </button>
    ) : (
      <button className="k-candy" disabled title="识别结果中没有表格数据">
        📊 导出 Excel（无表格数据）
      </button>
    ));

  // —— 聊天类：生成待办 ——
  const chatSection = category === 'chat' && (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">
        {todos.length > 0 && (
          <button className="k-candy copy" onClick={() => setShowTodos((v) => !v)}>
            {showTodos ? '✅ 收起待办' : `✅ 生成待办（${todos.length} 项）`}
          </button>
        )}
        <button
          className="k-candy copy"
          disabled={todos.length === 0}
          onClick={guard(async () => {
            await navigator.clipboard.writeText(buildTodoText(todos));
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })}
        >
          {copied ? '已复制 ✓' : '📋 复制待办'}
        </button>
        <button
          className="k-candy dl"
          disabled={todos.length === 0}
          onClick={guard(() =>
            downloadText(buildTodoText(todos), stamp('截库-待办', 'md'), 'text/markdown'),
          )}
        >
          ⬇️ 下载待办
        </button>
      </div>
      {showTodos && <TodoList todos={todos} />}
    </div>
  );

  // —— 通知类：加入日历 ——
  const noticeSection =
    category === 'notice' &&
    (events.length > 0 ? (
      <button
        className="k-candy ics"
        onClick={guard(() =>
          downloadText(buildIcsText(events), stamp('截库-日历', 'ics'), 'text/calendar'),
        )}
      >
        📅 下载日历（{events.length} 个日程）
      </button>
    ) : (
      <button className="k-candy" disabled title="识别结果中没有可加入的日程">
        📅 下载日历（无日程数据）
      </button>
    ));

  const section = tableSection || chatSection || noticeSection || (
    <p className="text-sm text-[color:var(--ink-soft)]">该类型暂无可转换的内容</p>
  );

  return (
    <div>
      <h2 className="text-sm font-medium mb-2.5 flex items-center gap-1.5">
        ✂️ 一键转换
        <span className="font-normal text-xs text-[color:var(--ink-soft)]">（本地秒出，不调模型）</span>
      </h2>
      {section}
      {error && <p className="mt-2 text-xs text-red-500">转换失败：{error}</p>}
    </div>
  );
}

function TodoList({ todos }: { todos: ChatTodo[] }) {
  return (
    <ul className="k-todo-card space-y-1">
      {todos.map((t, i) => (
        <li key={i} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed py-1">
          <span className="k-todo-box" aria-hidden />
          <span>
            {t.task || '（未识别任务）'}
            {t.deadline && (
              <span className="ml-1.5 text-xs text-[#C77B00]">⏰ {t.deadline}</span>
            )}
            {t.source && (
              <span className="ml-1.5 text-xs text-[color:var(--ink-soft)]">来自：{t.source}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
