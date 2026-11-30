// W3 · 能力边界取证：同图同提示词，测高档位视觉模型能否修复稀疏行对齐
// 仅取证，不改默认模型。运行：node scripts/probe-vision-models.mjs
import fs from 'node:fs';
for (const line of fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const PROMPT = fs.readFileSync(new URL('../lib/vision.ts', import.meta.url), 'utf8')
  .match(/const ANALYZE_PROMPT = `([\s\S]*?)`;/)[1];

// 真值（人工核对自图片）：5-6节 周五=大学物理，7-8节 周一=空/周二=数据库原理实验
const GT_CHECK = (rows) => {
  const r3 = rows[3], r4 = rows[4];
  const ok3 = r3 && r3[4] === '' && /大学物理/.test(r3[5] || '');
  const ok4 = r4 && r4[1] === '' && /数据库原理实验/.test(r4[2] || '');
  return `5-6节行${ok3 ? '✅' : '❌'} 7-8节行${ok4 ? '✅' : '❌'}`;
};

// 与 lib/vision.ts 同口径的 JSON 容错（仅字符串内控制符转义）
function sanitize(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString && ch === '\\') { out += ch + (text[i + 1] ?? ''); i++; continue; }
    if (ch === '"') { inString = !inString; out += ch; continue; }
    if (inString && ch.charCodeAt(0) < 0x20) {
      if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      continue;
    }
    out += ch;
  }
  return out;
}

const models = ['glm-4v-flash', 'glm-4.1v-thinking-flash', 'glm-4.6v-flash'];
const b64 = fs.readFileSync('d:/trae-active/TRAE AI全国大学生创造力大赛/model-test/screenshots/01-timetable.png').toString('base64');

for (const model of models) {
  try {
    const res = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ZHIPU_API_KEY}` },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [{ role: 'user', content: [
          { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
          { type: 'text', text: PROMPT },
        ] }],
      }),
    });
    if (!res.ok) {
      console.log(model, '→ HTTP', res.status, (await res.text()).slice(0, 120));
      continue;
    }
    const body = await res.json();
    const raw = body?.choices?.[0]?.message?.content ?? '';
    const stripped = raw.trim().replace(/^```(json)?\s*/i, '').replace(/```\s*$/, '');
    let json;
    try {
      json = JSON.parse(stripped);
    } catch {
      try {
        json = JSON.parse(sanitize(stripped));
      } catch {
        console.log(model, '→ JSON 解析失败，原始片段:', stripped.slice(0, 120).replace(/\n/g, '\\n'));
        continue;
      }
    }
    const rows = json.rows;
    if (!Array.isArray(rows) || rows.length < 5) {
      console.log(model, '→ rows 结构异常，完整输出前 2000 字:', JSON.stringify(json).slice(0, 2000));
      continue;
    }
    console.log(model, '→', GT_CHECK(rows), `(${body.usage?.total_tokens ?? '?'} tokens)`);
  } catch (e) {
    console.log(model, '→ 解析失败:', String(e).slice(0, 100));
  }
}
