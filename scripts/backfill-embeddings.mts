// 存量记录 embedding 回填（F6 上线前的历史数据）
// 运行：node scripts/backfill-embeddings.mts
// 只处理 embedding 为空的记录；逐条向量化并写回，输出如实统计。
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

// 先读 .env.local 再校验
for (const line of fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error('缺少 SUPABASE_URL / SUPABASE_SECRET_KEY');

function buildInput(summary: string, extractedText: string): string {
  return `${summary ?? ''}\n${extractedText ?? ''}`.slice(0, 4000);
}

async function embed(text: string): Promise<number[]> {
  const provider = process.env.EMBED_PROVIDER || 'SILICONFLOW';
  const endpoint =
    provider === 'ZHIPU'
      ? 'https://open.bigmodel.cn/api/paas/v4/embeddings'
      : 'https://api.siliconflow.cn/v1/embeddings';
  const apiKey =
    provider === 'ZHIPU' ? process.env.ZHIPU_API_KEY : process.env.SILICONFLOW_API_KEY;
  if (!apiKey) throw new Error(`缺少向量厂商 ${provider} 的 API Key`);
  const model = process.env.EMBED_MODEL || (provider === 'ZHIPU' ? 'embedding-3' : 'BAAI/bge-m3');
  const body: Record<string, unknown> = { model, input: text };
  if (provider === 'ZHIPU') body.dimensions = 1024;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  return json.data[0].embedding;
}

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false },
});

const { data: rows, error } = await supabase
  .from('screenshots')
  .select('id, summary, extracted_text')
  .is('embedding', null);
if (error) throw new Error(error.message);

console.log(`待回填记录：${rows?.length ?? 0} 条`);
let ok = 0;
let failed = 0;
for (const row of rows ?? []) {
  try {
    const embedding = await embed(buildInput(row.summary, row.extracted_text));
    const { error: upErr } = await supabase.from('screenshots').update({ embedding }).eq('id', row.id);
    if (upErr) throw new Error(upErr.message);
    ok++;
    console.log(`  ✅ ${row.id}`);
  } catch (e) {
    failed++;
    console.log(`  ❌ ${row.id}: ${e instanceof Error ? e.message : e}`);
  }
}
console.log(`\n完成：成功 ${ok}，失败 ${failed}`);
process.exit(failed > 0 ? 1 : 0);
