-- 截库 · 数据库初始化脚本（V0.3 T6）
-- 执行方式：Supabase 控制台 → SQL Editor → 新建查询 → 粘贴全部内容 → Run
-- 内容：启用 pgvector 扩展 + 建 screenshots 表 + 索引
-- RLS 说明：表创建后 RLS 默认开启（无策略即默认拒绝），应用全部经服务端
-- secret 密钥访问（绕过 RLS），浏览器端不做直连，无需额外策略。

-- 1. 启用向量扩展（语义搜索用）
create extension if not exists vector with schema extensions;

-- 2. 截图主表
create table public.screenshots (
  id              uuid primary key default gen_random_uuid(),
  anon_owner_id   text        not null,                 -- 免登录匿名库 ID（localStorage 生成）
  storage_path    text        not null,                 -- 原图在 Storage 的路径
  thumb_path      text,                                 -- 缩略图路径
  category        text        not null default 'other'
                  check (category in ('table', 'chat', 'notice', 'other', 'pending', 'failed')),  -- 截图类型（pending/failed 为异步识别状态哨兵）
  summary         text,                                 -- AI 一句话摘要
  extracted_text  text,                                 -- AI 提取的完整可读文本
  structured      jsonb,                                -- AI 结构化字段（表格数据/待办项/日历事件）
  embedding       vector(1024),                         -- 语义向量（智谱 Embedding-3 指定 1024 维；
                                                        -- pgvector HNSW 索引上限 2000 维，2048 维建不了索引）
  created_at      timestamptz not null default now()
);

-- 3. 查询用索引
create index idx_screenshots_owner on public.screenshots (anon_owner_id, created_at desc);
create index idx_screenshots_category on public.screenshots (category);

-- 4. 语义检索索引（HNSW，余弦距离；数据量大后显著加速）
create index idx_screenshots_embedding on public.screenshots
  using hnsw (embedding vector_cosine_ops);

-- 5. 授权：经管理 API / 部分途径建的表不会自动授给 API 角色，
--    不补这条会报 permission denied for table screenshots
grant all on public.screenshots to anon, authenticated, service_role;
