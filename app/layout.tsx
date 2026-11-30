import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "截库 · 截图不止是存下，更是用上",
  description:
    "把每一张截图变成能搜索、能执行的数据：AI 自动识别截图内容并归档，表格一键导出 Excel、聊天一键生成待办、通知一键进日历。",
};

// 可爱风改版字体：站酷快乐体（标题）+ Noto Sans SC（正文）
// 走国内镜像 CDN（fonts.loli.net，Google Fonts 的大陆可用镜像），
// 加载失败时优雅降级到系统字体（globals.css 已配好 fallback 栈），不阻塞渲染。
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <head>
        <link rel="preconnect" href="https://fonts.loli.net" />
        <link rel="preconnect" href="https://gstatic.loli.net" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.loli.net/css2?family=Noto+Sans+SC:wght@400;500;700&family=ZCOOL+KuaiLe&display=swap"
        />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
