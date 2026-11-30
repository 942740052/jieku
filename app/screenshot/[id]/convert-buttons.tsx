'use client';

// F5 · 一键转换交互区（客户端组件）
// 按截图类型只展示适用的转换入口；转换在点击时基于 structured 纯本地生成，不再调模型。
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
  type ChatTodo,
} from '@/lib/convert';

export default function ConvertButtons({
  category,
  structured,
}: {
  category: string;
  structured: unknown;
}) {
  const [copied, setCopied] = useState(false);
  const [showTodos, setShowTodos] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const baseBtn =
    'h-9 px-4 rounded-lg text-sm font-medium transition-opacity';
  const activeBtn = `${baseBtn} bg-[#4a6cf7] text-white hover:opacity-90`;
  const disabledBtn = `${baseBtn} bg-slate-100 text-slate-400 cursor-not-allowed`;

  const rows = asTableRows(structured);
  const todos = asChatTodos(structured);
  const events = asNoticeEvents(structured);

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
        className={activeBtn}
        onClick={guard(() =>
          downloadBlob(buildExcelBlob(rows), `截库-表格-${Date.now()}.xlsx`),
        )}
      >
        ⬇ 导出 Excel（{rows.length - 1} 行）
      </button>
    ) : (
      <button className={disabledBtn} disabled title="识别结果中没有表格数据">
        导出 Excel（无表格数据）
      </button>
    ));

  // —— 聊天类：生成待办 ——
  const chatSection = category === 'chat' && (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {todos.length > 0 && (
          <button className={activeBtn} onClick={() => setShowTodos((v) => !v)}>
            {showTodos ? '收起待办' : `✅ 生成待办（${todos.length} 项）`}
          </button>
        )}
        <button
          className={todos.length > 0 ? activeBtn : disabledBtn}
          disabled={todos.length === 0}
          onClick={guard(async () => {
            await navigator.clipboard.writeText(buildTodoText(todos));
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })}
        >
          {copied ? '已复制 ✓' : '复制待办'}
        </button>
        <button
          className={todos.length > 0 ? activeBtn : disabledBtn}
          disabled={todos.length === 0}
          onClick={guard(() =>
            downloadText(buildTodoText(todos), `截库-待办-${Date.now()}.md`, 'text/markdown'),
          )}
        >
          下载待办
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
        className={activeBtn}
        onClick={guard(() =>
          downloadText(buildIcsText(events), `截库-日历-${Date.now()}.ics`, 'text/calendar'),
        )}
      >
        📅 下载日历（{events.length} 个日程）
      </button>
    ) : (
      <button className={disabledBtn} disabled title="识别结果中没有可加入的日程">
        加入日历（无日程数据）
      </button>
    ));

  const section = tableSection || chatSection || noticeSection || (
    <p className="text-sm text-slate-400">该类型暂无可转换的内容</p>
  );

  return (
    <div>
      <h2 className="text-sm font-medium text-slate-700 mb-2">一键转换</h2>
      {section}
      {error && <p className="mt-2 text-xs text-red-500">转换失败：{error}</p>}
    </div>
  );
}

function TodoList({ todos }: { todos: ChatTodo[] }) {
  return (
    <ul className="space-y-2 bg-white border border-slate-200 rounded-xl p-4">
      {todos.map((t, i) => (
        <li key={i} className="text-sm text-slate-700 leading-relaxed">
          <span className="inline-block mr-2 text-[#4a6cf7]">☐</span>
          {t.task || '（未识别任务）'}
          {t.deadline && <span className="ml-1 text-xs text-amber-600">截止：{t.deadline}</span>}
          {t.source && <span className="ml-1 text-xs text-slate-400">来自：{t.source}</span>}
        </li>
      ))}
    </ul>
  );
}
