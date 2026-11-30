// 吉祥物「库库」：一只会眨眼的小相机（内联 SVG，眨眼动画见 globals.css）
// 眼睛 class="eye" 走 k-blink 动画；外层可加 mascot-float 让它悬浮
export default function Mascot({ className = 'h-24 w-24' }: { className?: string }) {
  return (
    <svg className={`mascot ${className}`} viewBox="0 0 64 64" aria-hidden="true">
      {/* 顶部闪光 */}
      <circle cx="32" cy="6" r="2" fill="#FFD97D" />
      {/* 相机顶 + 机身 */}
      <rect x="22" y="9" width="20" height="9" rx="4.5" fill="#FFB7C6" stroke="#E87895" strokeWidth="2" />
      <rect x="6" y="14" width="52" height="40" rx="14" fill="#FF9FB4" stroke="#E87895" strokeWidth="2" />
      {/* 镜头 */}
      <circle cx="32" cy="34" r="13" fill="#FFF6E8" stroke="#E87895" strokeWidth="2" />
      <circle cx="32" cy="34" r="8.5" fill="#A0C4FF" stroke="#7B9BE8" strokeWidth="1.5" />
      <circle cx="29" cy="31" r="2.6" fill="#E7F0FF" />
      {/* 腮红 */}
      <ellipse cx="14" cy="36" rx="3.4" ry="2.2" fill="#FFC2CF" opacity=".9" />
      <ellipse cx="50" cy="36" rx="3.4" ry="2.2" fill="#FFC2CF" opacity=".9" />
      {/* 眼睛（眨眼动画） */}
      <ellipse className="eye" cx="21" cy="27" rx="2" ry="2.6" fill="#5B4B49" />
      <ellipse className="eye e2" cx="43" cy="27" rx="2" ry="2.6" fill="#5B4B49" />
      {/* 微笑 */}
      <path d="M29 44 Q32 47 35 44" stroke="#5B4B49" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      {/* 小手 */}
      <circle cx="10" cy="52" r="3.4" fill="#FFC2CF" stroke="#E87895" strokeWidth="1.5" />
      <circle cx="54" cy="52" r="3.4" fill="#FFC2CF" stroke="#E87895" strokeWidth="1.5" />
    </svg>
  );
}
