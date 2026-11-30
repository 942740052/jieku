'use client';

// F1 + F3 · 首页：上传区（拖拽/粘贴/多选）+ 截图卡片流 + 分类筛选
// 免登录设计：匿名库 ID 存 localStorage，换浏览器即换库（V0.2 决议 4.3）
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';

interface CardItem {
  id: string;
  category: string;
  summary: string | null;
  createdAt: string;
  imageUrl: string;
}

// 识别中的占位卡片（本地预览，无 id）
interface PendingItem {
  localUrl: string;
  name: string;
  status: 'uploading' | 'analyzing' | 'failed';
  error?: string;
}

type Filter = 'all' | 'table' | 'chat' | 'notice' | 'other';

const CATEGORY_LABEL: Record<string, string> = {
  table: '表格',
  chat: '聊天',
  notice: '通知',
  other: '其他',
  pending: '识别中',
  failed: '识别失败',
};

const CATEGORY_STYLE: Record<string, string> = {
  table: 'bg-blue-50 text-blue-600',
  chat: 'bg-emerald-50 text-emerald-600',
  notice: 'bg-amber-50 text-amber-600',
  other: 'bg-slate-100 text-slate-500',
  pending: 'bg-violet-50 text-violet-600',
  failed: 'bg-red-50 text-red-600',
};

function getOwnerId(): string {
  let id = localStorage.getItem('jieku_owner_id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('jieku_owner_id', id);
  }
  return id;
}

export default function Home() {
  const [owner, setOwner] = useState<string | null>(null);
  const [cards, setCards] = useState<CardItem[]>([]);
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [dragOver, setDragOver] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<CardItem[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchEnabled, setSearchEnabled] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = getOwnerId();
    setOwner(id);
    fetch(`/api/list?owner=${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((d) => setCards(d.items ?? []))
      .catch(() => {});
  }, []);

  // 粘贴上传：Ctrl+V 直接进流程
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) =>
        f.type.startsWith('image/'),
      );
      if (files.length > 0) handleFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 语义搜索：输入防抖 500ms，有词进搜索态，清空回卡片流
  useEffect(() => {
    if (!owner) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      setSearchError(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/search?owner=${encodeURIComponent(owner)}&q=${encodeURIComponent(q)}`,
        );
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || '搜索失败');
        setSearchResults(d.items ?? []);
        setSearchError(null);
        setSearchEnabled(true); // 请求成功说明搜索服务可用，后续不再禁用输入框
      } catch (e) {
        setSearchResults([]);
        setSearchError(e instanceof Error ? e.message : String(e));
      } finally {
        setSearching(false);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [searchQuery, owner]);

  // 识别轮询：卡片流里存在 pending/failed 之外的 pending 态行时，每 3s 拉一次列表刷新终态。
  // failed 是终态（上传/入库失败留痕），不触发轮询；全部到终态后自动停止。
  const hasAnalyzing = cards.some((c) => c.category === 'pending');
  useEffect(() => {
    if (!owner || !hasAnalyzing) return;
    const timer = setInterval(() => {
      fetch(`/api/list?owner=${encodeURIComponent(owner)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.items) setCards(d.items);
        })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [owner, hasAnalyzing]);

  const handleFiles = useCallback(async (files: File[]) => {
    const ownerId = getOwnerId();
    for (const file of files) {
      const localUrl = URL.createObjectURL(file);
      const pendingItem: PendingItem = { localUrl, name: file.name, status: 'uploading' };
      setPending((p) => [...p, pendingItem]);

      try {
        // 第一步：上传到 Storage（快）
        const fd = new FormData();
        fd.append('file', file);
        fd.append('owner', ownerId);
        const upRes = await fetch('/api/upload', { method: 'POST', body: fd });
        const up = await upRes.json();
        if (!upRes.ok) throw new Error(up.error || '上传失败');

        setPending((p) =>
          p.map((x) => (x.localUrl === localUrl ? { ...x, status: 'analyzing' } : x)),
        );

        // 第二步：AI 识别归档——异步化后接口秒回占位行，真实分类由轮询刷新
        const anRes = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ storagePath: up.storagePath, owner: ownerId }),
        });
        const an = await anRes.json();
        if (!anRes.ok) throw new Error(an.error || '识别失败');

        // 占位卡换成数据库行（pending 态卡片，轮询会自动更新为终态）
        setPending((p) => p.filter((x) => x.localUrl !== localUrl));
        setCards((c) => [
          {
            id: an.id,
            category: an.category,
            summary: an.summary,
            createdAt: an.createdAt,
            imageUrl: an.imageUrl,
          },
          ...c,
        ]);
      } catch (e) {
        setPending((p) =>
          p.map((x) =>
            x.localUrl === localUrl
              ? { ...x, status: 'failed', error: e instanceof Error ? e.message : String(e) }
              : x,
          ),
        );
      }
    }
  }, []);

  const shown =
    filter === 'all' ? cards : cards.filter((c) => c.category === filter);

  return (
    <div className="flex-1 w-full">
      {/* 顶栏 */}
      <header className="sticky top-0 z-10 bg-white/85 backdrop-blur border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center gap-4">
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-bold tracking-wide">
              截<span className="text-[#4a6cf7]">库</span>
            </span>
            <span className="hidden sm:inline text-xs text-slate-400">截图不止是存下，更是用上</span>
          </div>
          <div className="flex-1" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={searchEnabled ? '搜索你的截图库…' : '语义搜索 · 试搜「课表」'}
            className="w-44 sm:w-64 h-8 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 placeholder:text-slate-400 focus:outline-none focus:border-[#4a6cf7]"
          />
          {searching && (
            <span className="inline-block h-3 w-3 rounded-full border-2 border-[#4a6cf7] border-t-transparent animate-spin" />
          )}
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-8">
        {/* 上传区 */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const files = Array.from(e.dataTransfer.files).filter((f) =>
              f.type.startsWith('image/'),
            );
            if (files.length > 0) handleFiles(files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-2xl border-2 border-dashed px-6 py-10 text-center cursor-pointer transition-colors ${
            dragOver
              ? 'border-[#4a6cf7] bg-blue-50/60'
              : 'border-slate-300 bg-white hover:border-[#4a6cf7]/60 hover:bg-blue-50/30'
          }`}
        >
          <div className="text-3xl mb-2">📷</div>
          <p className="text-sm text-slate-600">
            拖拽截图到这里，或 <span className="text-[#4a6cf7] font-medium">点击选择文件</span>
            ，也可以直接 <span className="text-[#4a6cf7] font-medium">Ctrl+V 粘贴</span>
          </p>
          <p className="mt-1 text-xs text-slate-400">AI 自动识别内容并归档 · 支持批量 · 单张不超过 10MB</p>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length > 0) handleFiles(files);
              e.target.value = ''; // 允许重复选同一文件
            }}
          />
        </div>

        {/* 搜索态：有搜索词时替换筛选与卡片流 */}
        {searchQuery.trim() ? (
          <div>
            <h2 className="text-sm text-slate-600 mb-4">
              {searchError ? (
                <span className="text-red-500">搜索失败：{searchError}</span>
              ) : searching ? (
                '搜索中…'
              ) : (
                <>找到 {searchResults?.length ?? 0} 条相关截图</>
              )}
            </h2>
            {!searching && (searchResults?.length ?? 0) > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {searchResults!.map((c) => (
                  <Link
                    key={c.id}
                    href={`/screenshot/${c.id}`}
                    className="rounded-xl border border-slate-200 bg-white shadow-sm hover:shadow-md transition-shadow overflow-hidden"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={c.imageUrl} alt={c.summary ?? ''} className="h-36 w-full object-cover" />
                    <div className="p-3">
                      <span
                        className={`inline-block text-xs px-2 py-0.5 rounded-full ${CATEGORY_STYLE[c.category] ?? CATEGORY_STYLE.other}`}
                      >
                        {CATEGORY_LABEL[c.category] ?? '其他'}
                      </span>
                      <p className="mt-2 text-sm text-slate-700 leading-snug line-clamp-2">
                        {c.summary || '（无摘要）'}
                      </p>
                      <p className="mt-1.5 text-xs text-slate-400">
                        相关度 {Math.round(((c as CardItem & { similarity?: number }).similarity ?? 0) * 100)}%
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
            {!searching && !searchError && (searchResults?.length ?? 0) === 0 && (
              <div className="mt-16 text-center text-slate-400">
                <p className="text-4xl mb-3">🔍</p>
                <p className="text-sm">没有找到相关截图</p>
              </div>
            )}
          </div>
        ) : (
          <>
        {/* 分类筛选 */}
        <div className="mt-8 flex items-center gap-2">
          {(
            [
              ['all', '全部'],
              ['table', '表格'],
              ['chat', '聊天'],
              ['notice', '通知'],
              ['other', '其他'],
            ] as [Filter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`h-8 px-4 rounded-full text-sm transition-colors ${
                filter === key
                  ? 'bg-[#4a6cf7] text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:border-[#4a6cf7]/50'
              }`}
            >
              {label}
              <span className="ml-1 text-xs opacity-70">
                {key === 'all' ? cards.length : cards.filter((c) => c.category === key).length}
              </span>
            </button>
          ))}
        </div>

        {/* 识别中的占位卡片 */}
        {pending.length > 0 && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {pending.map((p) => (
              <div
                key={p.localUrl}
                className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.localUrl} alt={p.name} className="h-36 w-full object-cover" />
                <div className="p-3">
                  {p.status === 'failed' ? (
                    <p className="text-xs text-red-500 leading-relaxed">识别失败：{p.error}</p>
                  ) : (
                    <p className="text-xs text-slate-400 flex items-center gap-2">
                      <span className="inline-block h-3 w-3 rounded-full border-2 border-[#4a6cf7] border-t-transparent animate-spin" />
                      {p.status === 'uploading' ? '上传中…' : 'AI 识别归档中…'}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 卡片流 */}
        {shown.length > 0 ? (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {shown.map((c) => (
              <Link
                key={c.id}
                href={`/screenshot/${c.id}`}
                className="group rounded-xl border border-slate-200 bg-white shadow-sm hover:shadow-md transition-shadow overflow-hidden"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.imageUrl} alt={c.summary ?? ''} className="h-36 w-full object-cover" />
                <div className="p-3">
                  <span
                    className={`inline-block text-xs px-2 py-0.5 rounded-full ${CATEGORY_STYLE[c.category] ?? CATEGORY_STYLE.other}`}
                  >
                    {CATEGORY_LABEL[c.category] ?? '其他'}
                  </span>
                  <p className="mt-2 text-sm text-slate-700 leading-snug line-clamp-2 group-hover:text-slate-900">
                    {c.summary || '（无摘要）'}
                  </p>
                  <p className="mt-1.5 text-xs text-slate-400">
                    {new Date(c.createdAt).toLocaleString('zh-CN', { hour12: false })}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          pending.length === 0 && (
            <div className="mt-16 text-center text-slate-400">
              <p className="text-4xl mb-3">🗂️</p>
              <p className="text-sm">还没有截图。上传第一张，让它变成能用的数据。</p>
            </div>
          )
        )}
          </>
        )}
      </main>
    </div>
  );
}
