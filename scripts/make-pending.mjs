// 上传一张图到 demo 库制造 pending 态（供截图），20 秒后自动清除任务无需处理（会自然终态）
import fs from 'node:fs';
const BASE = 'https://jieku-app.traesite.cn';
const img = fs.readFileSync('d:/trae-active/TRAE AI全国大学生创造力大赛/model-test/screenshots/01-timetable.png');
const fd = new FormData();
fd.append('file', new Blob([img], { type: 'image/png' }), '01-timetable.png');
fd.append('owner', 'demo');
const up = await (await fetch(`${BASE}/api/upload`, { method: 'POST', body: fd })).json();
const an = await (await fetch(`${BASE}/api/analyze`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ storagePath: up.storagePath, owner: 'demo' }),
})).json();
console.log(JSON.stringify({ id: an.id, category: an.category }));
