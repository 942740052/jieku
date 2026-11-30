-- F6 · 语义检索函数
-- 执行方式：Supabase 控制台 SQL Editor，或经管理 API 代执行
create or replace function public.match_screenshots(
  query_embedding vector(1024),
  owner_id text,
  match_count int default 10
)
returns table (
  id uuid,
  category text,
  summary text,
  storage_path text,
  created_at timestamptz,
  similarity float
)
language sql stable
as $$
  select id, category, summary, storage_path, created_at,
         1 - (embedding <=> query_embedding) as similarity
  from public.screenshots
  where anon_owner_id = owner_id
    and embedding is not null
  order by embedding <=> query_embedding
  limit match_count;
$$;

-- 授权给 API 角色（与管理 API 建表同理，不授权会 permission denied）
grant execute on function public.match_screenshots(vector(1024), text, int) to anon, authenticated, service_role;
