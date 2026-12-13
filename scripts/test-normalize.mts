// 归一化层回归测试：node scripts/test-normalize.mts
// 覆盖 2026-12-01 线上取证的三类模型输出漂移 + 通知时间兜底 + 坐标式重建 + 双采样打分 + 列宽自适应
import {
  normalizeTableRows,
  asTableRows,
  ensureNoticeEvents,
  buildExcelBlob,
  buildTableRowsFromCells,
  tableQualityScore,
  type NoticeEvent,
} from '../lib/convert.ts';

// 双采样择优打分：好结果（真实课程格多）应得分高于坏结果（把表头/标签复读进内容格）
const goodOutcome = {
  structured: { rows: [['节次', '周一', '周二'], ['1-2节', '数据结构 @A101', ''], ['3-4节', '线性代数 @B202', '高数 @C303']] },
};
const badOutcome = {
  structured: { rows: [['节次', '周一', '周二'], ['1-2节', '1-2节', '周一'], ['3-4节', '节次', '']] },
};
assert('双采样打分：好结果 > 坏结果', tableQualityScore(goodOutcome) > tableQualityScore(badOutcome), JSON.stringify([tableQualityScore(goodOutcome), tableQualityScore(badOutcome)]));

// 边界（2026-12-13 取证）：丢整列（周五课全没）的样本不得因其他列读出格多而胜出——
// 覆盖列维度（每列 +3）使丢列样本的列覆盖分损失大于零散多读出的格。
const lostFriday = {
  structured: {
    rows: [
      ['节次', '周一', '周二', '周三', '周四'],
      ['1-2节', '软设 @A101', 'Web前端 @B202', '数构 @C303', '软管 @D404'],
      ['3-4节', 'Python @A101', '微信小程序 @B202', '创新创业 @C303', 'JavaWeb @D404'],
    ],
  },
};
const fullFriday = {
  structured: {
    rows: [
      ['节次', '周一', '周二', '周三', '周四', '周五'],
      ['1-2节', '软设 @A101', 'Web前端 @B202', '数构 @C303', '软管 @D404', '近代史 @E505'],
      ['3-4节', 'Python @A101', '微信小程序 @B202', '创新创业 @C303', 'JavaWeb @D404', '软件测试 @E505'],
    ],
  },
};
assert('丢周五列的样本得分低于完整样本（覆盖列维度生效）', tableQualityScore(fullFriday) > tableQualityScore(lostFriday), JSON.stringify([tableQualityScore(fullFriday), tableQualityScore(lostFriday)]));
assert('覆盖列维度计入分数（good + 列数×3）', tableQualityScore(goodOutcome) === 3 + 2 * 3, tableQualityScore(goodOutcome));

let failed = 0;
function assert(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}`, detail ?? '');
  }
}

console.log('== normalizeTableRows ==');
// 案例 1：7 格行 vs 6 列头（模型把"形势与政策 教2-108 1-8周"拆成 3 格）→ 溢出并入最后一格
const r1 = normalizeTableRows([
  ['节次', '周一', '周二', '周三', '周四', '周五'],
  ['1-2节 08:00', '高等数学', '大学英语', '数据结构', '高等数学', '形势与政策', '教2-108', '1-8周'],
]);
assert('行宽全部等于表头 6', r1.every((r) => r.length === 6), JSON.stringify(r1));
assert(
  '溢出内容并入周五格',
  r1[1][5] === '形势与政策 教2-108 1-8周',
  r1[1][5],
);

// 案例 2：尾部全空行被丢弃
const r2 = normalizeTableRows([
  ['时间', '课程', '地点'],
  ['周一', '高数', 'A101'],
  ['', '', ''],
]);
assert('全空行被丢弃，剩 2 行', r2.length === 2, JSON.stringify(r2));

// 案例 3：短行补空
const r3 = normalizeTableRows([
  ['a', 'b', 'c'],
  ['x'],
]);
assert('短行补齐 3 格', r3[1].length === 3 && r3[1][1] === '' && r3[1][2] === '', JSON.stringify(r3));

// 案例 4：单元格内换行合并为空格
const r4 = normalizeTableRows([['课程\n教室\n周次']]);
assert('换行合并为空格', r4[0][0] === '课程 教室 周次', r4[0][0]);

// 案例 5：表头带幻觉空列（E2E 取证：6 列头 + 3 空列，教室/周次被塞进第 7 列）
const r5 = normalizeTableRows([
  ['1节', '周一', '周二', '周三', '周四', '周五', '', '', ''],
  ['1-2节', '高等数学', '大学英语', '高等数学', '高等数学', '形势与政策', '教2-108 1-8周', '', ''],
]);
assert('幻觉空列被剥掉，行宽收敛为 6', r5.every((r) => r.length === 6), JSON.stringify(r5));
assert('第 7 列内容并回周五格', r5[1][5] === '形势与政策 教2-108 1-8周', r5[1][5]);

console.log('== asTableRows 嵌套壳兜底 ==');
// 线上取证：structured: { table: { rows } } → 之前返回 []（"无表格数据"）
const nested = { table: { rows: [['节次', '周一'], ['1-2节', '高数']] } };
const got = asTableRows(nested);
assert('structured.table.rows 被认领', got.length === 2 && got[1][1] === '高数', JSON.stringify(got));
assert('structured.rows 常规路径仍可用', asTableRows({ rows: [['a', 'b'], ['1', '2']] }).length === 2);
assert('非表格结构返回空', asTableRows({ events: [] }).length === 0);

console.log('== ensureNoticeEvents ==');
const text =
  '各学院、各年级本科生同学：2026-2027学年第二学期选课工作即将开始，' +
  '第一轮（预选）时间为 12月8日10:00 至 12月12日17:00，' +
  '第二轮（补选）时间为 12月15日10:00 至 12月17日17:00，请按时选课。';

// 案例 5：events 存在但时间全空（线上取证：ev0 start/end 为 ""）
const ev5: NoticeEvent[] = [{ summary: '选课时间安排', start: '', end: '' }];
const got5 = ensureNoticeEvents(ev5, text);
assert(
  '时间全空 → 按顺序补齐 start/end',
  got5[0]?.start === '2026-12-08 10:00' && got5[0]?.end === '2026-12-12 17:00',
  JSON.stringify(got5),
);

// 案例 6：events 缺失 → 时间两两配对生成
const got6 = ensureNoticeEvents([], text);
assert('events 缺失 → 配对生成 2 条', got6.length === 2, JSON.stringify(got6));
assert('第二条是补选时段', got6[1]?.start === '2026-12-15 10:00' && got6[1]?.end === '2026-12-17 17:00', JSON.stringify(got6[1]));

// 案例 7：时间正常时不改动
const ev7: NoticeEvent[] = [{ summary: '预选', start: '2026-12-08 10:00', end: '2026-12-12 17:00' }];
assert('时间正常 → 原样返回', ensureNoticeEvents(ev7, text)[0]?.start === '2026-12-08 10:00');

console.log('== buildExcelBlob 列宽自适应 ==');
// 线上取证：默认 8.5 字符宽导致长中文单元格截断/视觉溢出，被误读为"错位散乱"
const blob = buildExcelBlob([
  ['节次', '周一', '周五'],
  ['1-2节 08:00', '高等数学（下） 教1-201 1-16周', '形势与政策 教2-108 1-8周'],
  ['3-4节 10:00', '数据结构 教3-104', ''],
]);
assert('blob 非空', blob.size > 200, blob.size);
const XLSX_READ = await import('xlsx');
const wb = XLSX_READ.read(await blob.arrayBuffer(), { type: 'array', cellStyles: true });
const ws = wb.Sheets[wb.SheetNames[0]];
const cols = ws['!cols'] as { wch: number }[] | undefined;
assert('!cols 已设置', Array.isArray(cols) && cols.length === 3, JSON.stringify(cols));
assert('长内容列宽度足够（>=30）', !!cols && cols[1].wch >= 30, cols?.[1]);
assert('窄内容列不低于 10', !!cols && cols[2].wch >= 10 && cols[2].wch <= 48, cols?.[2]);

console.log('== buildTableRowsFromCells 坐标式重建 ==');
// 线上取证：二维数组逐行抄写时空格被惯性顺延（3-4节周三空→操作系统顶到周三列）。
// 坐标式 cells 让格子自描述，结构性防左移。
const coord = {
  headers: ['节次', '周一', '周二', '周三', '周四', '周五'],
  row_labels: ['1-2节 08:00', '3-4节 10:00', '5-6节 14:00', '7-8节 16:00'],
  cells: [
    { r: 0, c: 1, text: '高等数学(下) 教1-201 1-16周' },
    { r: 0, c: 2, text: '大学英语IV 外院-302 1-16周' },
    { r: 0, c: 3, text: '数据结构 机房-305 1-16周' },
    { r: 0, c: 4, text: '高等数学(下) 教1-201 1-16周' },
    { r: 0, c: 5, text: '形势与政策 教2-108 1-8周' },
    { r: 1, c: 1, text: '数据结构 教3-104 1-16周' },
    { r: 1, c: 2, text: '线性代数 教1-305 1-16周' },
    // r1 c3（周三）为空 → 不输出，测试"空格不被顶掉"
    { r: 1, c: 4, text: '操作系统 教3-206 3-17周' },
    { r: 1, c: 5, text: '数据结构实验 机房-305 5-16周(单)' },
    { r: 2, c: 1, text: '体育(篮球) 体育馆 1-16周' },
    { r: 2, c: 3, text: '数据库原理 教3-301 1-16周' },
    { r: 2, c: 5, text: '大学物理 物理楼-201 1-16周' },
    { r: 3, c: 2, text: '数据库原理实验 机房-308 6-15周(双)' },
    { r: 3, c: 3, text: '马克思主义基本原理 教2-115 1-16周' },
    { r: 3, c: 4, text: '线性代数 教1-305 1-16周' },
    { r: 9, c: 9, text: '越界垃圾应被丢弃' }, // 越界
  ],
};
const g = buildTableRowsFromCells(coord)!;
assert('重建为 5×6（表头+4 行）', g.length === 5 && g.every((r) => r.length === 6), JSON.stringify(g).slice(0, 200));
assert('首列由 row_labels 填充', g[1][0] === '1-2节 08:00' && g[2][0] === '3-4节 10:00', JSON.stringify([g[1][0], g[2][0]]));
assert('周三空格保持为空（不被顺延顶掉）', g[2][3] === '' && g[2][4] === '操作系统 教3-206 3-17周', JSON.stringify(g[2]));
assert('7-8节 周二=数据库原理实验', g[4][2].startsWith('数据库原理实验'), g[4][2]);
assert('越界 cell 被丢弃', !JSON.stringify(g).includes('越界'), '');

// 同格多条合并
const dup = buildTableRowsFromCells({
  headers: ['课程', '备注'],
  row_labels: ['R1'],
  cells: [{ r: 0, c: 1, text: '6-15周(双)' }, { r: 0, c: 1, text: '机房-308' }],
})!;
assert('同格多条合并为一格', dup[1][1] === '6-15周(双) 机房-308', dup[1][1]);

// 缺 cells / 空网格 → null（走 rows 兜底）
assert('缺 cells 返回 null', buildTableRowsFromCells({ headers: ['a'], row_labels: ['x'] }) === null);
assert('labels 全空且 cells 为空 → null', buildTableRowsFromCells({ headers: ['a'], row_labels: [''], cells: [] }) === null);

// 标签复读格剔除（2026-12-09 取证：坏输出把列头/节次标签复读进内容格）
const echo = buildTableRowsFromCells({
  headers: ['节次', '周一', '周二'],
  row_labels: ['1-2节 08:30', '3-4节 10:25'],
  cells: [
    { r: 0, c: 1, text: '周一' }, // 复读列头 → 剔除
    { r: 0, c: 2, text: '1-2节 08:30' }, // 复读本行标签 → 剔除（labels[0]）
    { r: 0, c: 2, text: '软件设计与体系结构 @IA313' }, // 真实内容保留
  ],
})!;
assert('列头复读格被剔除', echo[1][1] === '', JSON.stringify(echo));
assert('标签复读格被剔除但真实格保留', echo[1][2] === '软件设计与体系结构 @IA313', echo[1][2]);

console.log(failed === 0 ? '\n全部通过 ✅' : `\n${failed} 项失败 ❌`);
process.exit(failed === 0 ? 0 : 1);
