// 服务端 Supabase 客户端（secret 密钥，绕过 RLS）
// 约束：仅限 Next.js 服务端（API 路由 / Server 组件）使用，浏览器端禁止直连。
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cached: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  // 部署平台拒绝在环境变量名中携带 SECRET 字样（SERVICE_993511），
  // 因此线上运行时以 SUPABASE_SERVICE_KEY 作为别名注入，本地仍用 SUPABASE_SECRET_KEY。
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    throw new Error('缺少 SUPABASE_URL / SUPABASE_SECRET_KEY 环境变量');
  }
  if (!cached) {
    cached = createClient(url, key, { auth: { persistSession: false } });
  }
  return cached;
}

export function getPublicImageUrl(storagePath: string): string {
  const url = process.env.SUPABASE_URL;
  if (!url) throw new Error('缺少 SUPABASE_URL 环境变量');
  return `${url}/storage/v1/object/public/screenshots/${storagePath}`;
}
