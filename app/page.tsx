'use client';

// F1 + F3 · 首页：上传区（拖拽/粘贴/多选）+ 截图卡片流 + 分类筛选
// 免登录设计：匿名库 ID 存 localStorage，换浏览器即换库（V0.2 决议 4.3）
// 可爱风改版（V0.3.1）：手帐贴纸奶油风，吉祥物「库库」，拍立得卡片流——仅换视觉，逻辑不动
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Mascot from './mascot';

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
  table: '🧾 表格',
  chat: '💬 聊天',
  notice: '📣 通知',
  other: '🎀 其他',
  pending: '🍳 识别中',
  failed: '😵 识别失败',
};

const CATEGORY_STYLE: Record<string, string> = {
  table: 'bg-[#E3EDFF] text-[#4A6CF7]',
  chat: 'bg-[#DDF5EB] text-[#34B98A]',
  notice: 'bg-[#FFF0D4] text-[#C77B00]',
  other: 'bg-[#EFE7FA] text-[#8A66C9]',
  pending: 'bg-[#EDE3FA] text-[#8A66C9]',
  failed: 'bg-[#FFE3E3] text-[#D9534F]',
};

// 筛选糖豆：key → [emoji 标签, 激活色 class]
const FILTERS: [Filter, string, string][] = [
  ['all', '🍡 全部', 'c-all'],
  ['table', '🧾 表格', 'c-table'],
  ['chat', '💬 聊天', 'c-chat'],
  ['notice', '📣 通知', 'c-notice'],
  ['other', '🎀 其他', 'c-other'],
];

// 拍立得卡片的手抖角度与胶带颜色，按序号循环制造手帐感
const TILTS = [-0.8, 0.7, -0.5, 0.9, -0.6, 0.5];
const TAPES = ['', 'mint', 'butter', 'sky'];

function getOwnerId(): string {
  let id = localStorage.getItem('jieku_owner_id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('jieku_owner_id', id);
  }
  return id;
}

// 拍立得卡片的公共外观（图片占位底纹 + 内容区）
function cardStyle(i: number): React.CSSProperties {
  return {
    ['--tilt' as string]: `${TILTS[i % TILTS.length]}deg`,
    animationDelay: `${(i % 8) * 0.05}s`,
  };
}

function CardBody({ category, summary, meta }: { category: string; summary: string | null; meta: string }) {
  return (
    <div className="px-1 pt-2.5">
      <span
        className={`inline-block text-[11px] px-2.5 py-0.5 rounded-full -rotate-2 ${CATEGORY_STYLE[category] ?? CATEGORY_STYLE.other}`}
      >
        {CATEGORY_LABEL[category] ?? '🎀 其他'}
      </span>
      <p className="mt-2 text-[13px] leading-relaxed line-clamp-2 text-[color:var(--foreground)] min-h-[39px]">
        {summary || '（无摘要）'}
      </p>
      <p className="mt-1.5 text-[11px] text-[color:var(--ink-soft)]">{meta}</p>
    </div>
  );
}

function Shot({ src, alt }: { src?: string; alt: string }) {
  return (
    <div
      className="h-36 rounded-[10px] overflow-hidden"
      style={{ background: 'repeating-linear-gradient(45deg,#FAF3E7,#FAF3E7 8px,#F5ECDD 8px,#F5ECDD 16px)' }}
    >
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} className="h-full w-full object-cover" />
      )}
    </div>
  );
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

  // 识别轮询：卡片流里存在 pending 态行时，每 3s 拉一次列表刷新终态。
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
      <header className="sticky top-0 z-10 bg-[#fff8ee]/85 backdrop-blur k-header-line">
        <div className="max-w-5xl mx-auto px-6 h-[68px] flex items-center gap-4">
          <div className="flex items-center gap-2.5">
            <Mascot className="h-9 w-9" />
            <div>
              <span className="font-kuaile text-2xl tracking-widest leading-none">
                截<span className="text-[color:var(--pink-deep)]">库</span>
              </span>
              <p className="hidden sm:block text-[11px] text-[color:var(--ink-soft)] leading-tight mt-0.5">
                截图不止是存下，更是用上 ♪
              </p>
            </div>
          </div>
          <div className="flex-1" />
          <div className="k-search flex items-center gap-2 rounded-full h-9 px-4 w-44 sm:w-64">
            <span className="text-sm" aria-hidden>🔍</span>
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={searchEnabled ? '搜索你的截图库…' : '语义搜索 · 试搜「课表」'}
              className="flex-1 min-w-0 bg-transparent text-sm text-[color:var(--foreground)] placeholder:text-[color:var(--ink-soft)] focus:outline-none"
            />
            {searching && (
              <span className="inline-block h-3 w-3 rounded-full border-2 border-[color:var(--primary)] border-t-transparent animate-spin" />
            )}
          </div>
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
          className={`k-upload relative px-6 py-9 text-center cursor-pointer ${dragOver ? 'dragover' : ''}`}
        >
          <span className="k-sparkle absolute left-[9%] top-[24%] text-lg" aria-hidden>✨</span>
          <span className="k-sparkle absolute right-[11%] top-[60%] text-lg" style={{ animationDelay: '.8s' }} aria-hidden>✨</span>
          <span className="k-sparkle absolute right-[22%] top-[18%] text-xs" style={{ animationDelay: '1.4s' }} aria-hidden>✦</span>
          <Mascot className="mascot-float h-24 w-24 mx-auto mb-1" />
          <p className="font-kuaile text-xl tracking-wide">
            把截图丢给库库吧～
            <span className="text-[color:var(--pink-deep)]">拖进来 / 点这里 / Ctrl+V</span>
            都可以哦
          </p>
          <p className="mt-2 text-xs text-[color:var(--ink-soft)]">
            AI 会帮你认出内容、贴好标签 · 可以一次投喂好几张 · 单张不超过 10MB
          </p>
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
            <h2 className="font-kuaile text-sm text-[color:var(--ink-soft)] mt-8 mb-4 tracking-wide">
              {searchError ? (
                <span className="text-red-500">搜索失败：{searchError}</span>
              ) : searching ? (
                '🔍 库库正在帮你找…'
              ) : (
                <>找到 {searchResults?.length ?? 0} 张相关截图 ✨</>
              )}
            </h2>
            {!searching && (searchResults?.length ?? 0) > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-4 gap-y-7">
                {searchResults!.map((c, i) => (
                  <Link
                    key={c.id}
                    href={`/screenshot/${c.id}`}
                    className="k-card relative block"
                    style={cardStyle(i)}
                  >
                    <span className={`k-tape ${TAPES[i % TAPES.length]}`} aria-hidden />
                    <Shot src={c.imageUrl} alt={c.summary ?? ''} />
                    <CardBody
                      category={c.category}
                      summary={c.summary}
                      meta={`✨ 相关度 ${Math.round(((c as CardItem & { similarity?: number }).similarity ?? 0) * 100)}%`}
                    />
                  </Link>
                ))}
              </div>
            )}
            {!searching && !searchError && (searchResults?.length ?? 0) === 0 && (
              <div className="mt-16 text-center text-[color:var(--ink-soft)]">
                <p className="text-4xl mb-3">🔍</p>
                <p className="text-sm">库里没有相关截图，换个词试试？</p>
              </div>
            )}
          </div>
        ) : (
          <>
        {/* 分类筛选糖豆 */}
        <div className="mt-8 mb-5 flex flex-wrap items-center gap-2.5">
          {FILTERS.map(([key, label, colorClass]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`k-chip px-4 py-2 rounded-full text-sm ${filter === key ? `active ${colorClass}` : ''}`}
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
          <div className="mb-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-4 gap-y-7">
            {pending.map((p, i) => (
              <div key={p.localUrl} className="k-card relative" style={cardStyle(i)}>
                <span className={`k-tape ${TAPES[i % TAPES.length]}`} aria-hidden />
                <div className="h-36 rounded-[10px] overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.localUrl} alt={p.name} className="h-full w-full object-cover" />
                </div>
                <div className="px-1 pt-2.5">
                  {p.status === 'failed' ? (
                    <p className="text-xs text-red-500 leading-relaxed">😵 识别失败：{p.error}</p>
                  ) : (
                    <p className="text-xs text-[color:var(--ink-soft)] flex items-center gap-2">
                      <span className="inline-block h-3 w-3 rounded-full border-2 border-[color:var(--primary)] border-t-transparent animate-spin" />
                      {p.status === 'uploading' ? '投喂中…' : '库库正在看…'}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 卡片流 */}
        {shown.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-4 gap-y-7">
            {shown.map((c, i) => (
              <Link
                key={c.id}
                href={`/screenshot/${c.id}`}
                className="k-card relative block"
                style={cardStyle(i)}
              >
                <span className={`k-tape ${TAPES[i % TAPES.length]}`} aria-hidden />
                <Shot src={c.imageUrl} alt={c.summary ?? ''} />
                <CardBody
                  category={c.category}
                  summary={c.summary}
                  meta={new Date(c.createdAt).toLocaleString('zh-CN', { hour12: false })}
                />
              </Link>
            ))}
          </div>
        ) : (
          pending.length === 0 && (
            <div className="mt-16 text-center text-[color:var(--ink-soft)]">
              <Mascot className="h-16 w-16 mx-auto mb-3 opacity-80" />
              <p className="text-sm">还没有截图。丢第一张给库库，让它变成能用的数据。</p>
            </div>
          )
        )}
          </>
        )}
      </main>
    </div>
  );
}
