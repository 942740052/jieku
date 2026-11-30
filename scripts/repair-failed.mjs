// 修复上线后的一次性补救工具：重跑识别失败/空白摘要的行（原地更新，不产生新行）
// 运行：node --experimental-strip-types --env-file=.env.local scripts/repair-failed.mjs [ownerId]
// 不传 ownerId 时默认处理全部 failed 行；摘要兜底卡（other+空摘要）需传 ownerId 一并处理。
import { analyzeScreenshot } from '../lib/vision.ts';
import { embedText, buildEmbeddingInput } from '../lib/embedding.ts';
import { getPublicImageUrl } from '../lib/supabase.ts';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SECRET = process.env.SUPABASE_SECRET_KEY;
const ownerFilter = process.argv[2];

const headers = {
  apikey: SECRET,
  Authorization: `Bearer ${SECRET}`,
  'Content-Type': 'application/json',
};

// 1. 找目标行：failed 终态行；若指定 owner，连同空摘要行（历史上的数组输出空白卡）一起
const sel = new URL(`${SUPABASE_URL}/rest/v1/screenshots`);
sel.searchParams.set('select', 'id,anon_owner_id,category,summary,storage_path');
sel.searchParams.set('category', 'eq.failed');
const selRes = await fetch(sel, { headers });
let rows = await selRes.json();

if (ownerFilter) {
  const u = new URL(`${SUPABASE_URL}/rest/v1/screenshots`);
  u.searchParams.set('select', 'id,anon_owner_id,category,summary,storage_path');
  u.searchParams.set('anon_owner_id', `eq.${ownerFilter}`);
  u.searchParams.set('summary', 'eq.');
  const r2 = await fetch(u, { headers });
  rows = [...rows, ...(await r2.json())];
}

console.log(`待重跑 ${rows.length} 行`);
let ok = 0;
for (const row of rows) {
  const imageUrl = getPublicImageUrl(row.storage_path);
  try {
    const imgRes = await fetch(imageUrl);
    if (!imgRes.ok) throw new Error(`图片拉取失败 HTTP ${imgRes.status}`);
    const mime = imgRes.headers.get('content-type')?.split(';')[0] || 'image/png';
    const b64 = Buffer.from(await imgRes.arrayBuffer()).toString('base64');

    const outcome = await analyzeScreenshot(b64, mime);
    const r = outcome.result;

    // 向量化失败不阻断归档修复，仅缺搜索索引
    let embedding = null;
    try {
      embedding = await embedText(buildEmbeddingInput(r.summary, r.extractedText));
    } catch (e) {
      console.log(`  [WARN] ${row.id} 向量化失败: ${e instanceof Error ? e.message : e}`);
    }

    const patch = {
      category: r.category,
      summary: r.summary,
      extracted_text: r.extractedText,
      structured: r.structured,
      ...(embedding ? { embedding } : {}),
    };
    const patchRes = await fetch(
      `${SUPABASE_URL}/rest/v1/screenshots?id=eq.${row.id}`,
      { method: 'PATCH', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(patch) },
    );
    if (!patchRes.ok) throw new Error(`更新失败 HTTP ${patchRes.status}: ${(await patchRes.text()).slice(0, 150)}`);
    ok++;
    console.log(`[OK] ${row.id} ${row.category}→${r.category} 摘要=${r.summary}`);
  } catch (e) {
    console.log(`[SKIP] ${row.id} ${e instanceof Error ? e.message : e}`);
  }
}
console.log(`完成：成功 ${ok}/${rows.length}`);
