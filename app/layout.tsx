import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "截库 · 截图不止是存下，更是用上",
  description:
    "把每一张截图变成能搜索、能执行的数据：AI 自动识别截图内容并归档，表格一键导出 Excel、聊天一键生成待办、通知一键进日历。",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="zh-CN"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#f7f8fa] text-[#1a1d26]">{children}</body>
    </html>
  );
}
