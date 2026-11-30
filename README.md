# 截库 · Jieku

截图不止是存下，更是用上。

把每一张截图变成能搜索、能执行的数据：AI 自动识别截图内容并归档，表格截图一键导出 Excel、聊天截图一键生成待办、通知截图一键进日历，全库语义搜索。

- **在线体验**：https://jieku-app.traesite.cn
- **源码**：https://github.com/942740052/jieku

当前版本 **v0.3**（2026-11-30）。变更记录见 [CHANGELOG.md](CHANGELOG.md)。

为 TRAE AI 全国大学生创造力大赛 · 校园生活赛道而建。目标用户是大学生与初入职场者——人均手机数千张截图，90% 存下后再没被打开：找不到、看不懂、用不上。

---

## 一、它是什么

一个免登录的截图管理 Web 应用。打开即用，匿名库 ID 存在浏览器 localStorage，换浏览器即换库：

- **拖拽 / 粘贴 / 多选上传** —— Ctrl+V 直接进流程，上传秒回占位卡，识别转后台执行
- **AI 识别归档** —— 视觉模型自动分类（表格 / 聊天 / 通知 / 其他），抽取全文与结构化数据
- **卡片流 + 分类筛选** —— 按类型浏览，识别完成自动刷新
- **语义搜索** —— 自然语言找截图，基于摘要 + 全文向量化，pgvector 余弦检索
- **一键转换** —— 转换基于已落库的结构化数据本地生成，点击时不调模型：
  - 表格 → Excel（.xlsx，含表头）
  - 聊天 → 待办清单（复制 / 下载 .md）
  - 通知 → 日历（.ics，导入即用）
- **标准格式产物** —— 转换结果不锁定在产品内，导出即走

---

## 二、30 秒上手（在线版）

1. 打开 https://jieku-app.traesite.cn
2. 拖一张截图进上传区，或直接 Ctrl+V 粘贴
3. 等几秒，卡片上出现分类标签和摘要
4. 点卡片进详情页，按类型一键导出 Excel / 待办 / 日历
5. 顶部搜索框试试自然语言，比如「课表」「选课通知」

---

## 三、本地开发

```bash
npm install
npm run dev   # http://localhost:3000
```

在 `.env.local` 配置以下环境变量（均不提交进仓库）：

| 变量 | 说明 |
|---|---|
| `SUPABASE_URL` | Supabase 项目地址 |
| `SUPABASE_SECRET_KEY` | 服务端密钥（仅 API 路由使用，浏览器禁止直连） |
| `ZHIPU_API_KEY` | 智谱开放平台 Key（视觉识别 / 向量化） |
| `VISION_PROVIDER` | 视觉厂商，默认 `ZHIPU` |
| `VISION_MODEL` | 视觉模型，默认 `glm-4v-flash`，线上用 `glm-4.6v-flash` |
| `VISION_FALLBACK_MODEL` | 限流 / 失败时的降级模型 |
| `EMBED_PROVIDER` | 向量厂商，默认 `SILICONFLOW` |
| `SILICONFLOW_API_KEY` | SiliconFlow Key（bge-m3，1024 维） |

数据库初始化：在 Supabase SQL Editor 依次执行 `supabase/schema.sql` 与 `supabase/search.sql`（需启用 pgvector 扩展）。

---

## 四、技术栈

| 层 | 选型 |
|---|---|
| 前端 | Next.js 16（App Router）· React 19 · Tailwind CSS 4 |
| 后端 | Next.js API Routes（上传 / 识别 / 归档 / 搜索） |
| 数据库 | Supabase Postgres + pgvector + Storage |
| 视觉识别 | 智谱 GLM-4V 系列（厂商经 `VISION_PROVIDER` 切换，业务零感知） |
| 向量化 | SiliconFlow bge-m3（1024 维，与 `screenshots.embedding` 列一致） |
| 转换 | SheetJS（xlsx）· ics 文本生成（均为本地纯函数） |

---

## 五、已知限制

- 匿名库 ID 存 localStorage，清浏览器数据即丢库入口（换设备不互通）
- 视觉模型输出上限会导致超长表格识别降级为部分行（如实展示，不隐藏）
- 识别质量依赖截图清晰度；模型偶发格式缺陷由容错修复器兜底，不保证 100% 解析成功
- 向量化口径为「摘要 + 全文」，更换 Embedding 模型需重建索引回填

---

## 六、License

[MIT](LICENSE)
