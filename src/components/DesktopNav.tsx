// 桌面网页版的左侧导航栏。
// 只在宽度 ≥1100px 时显示（样式见 styles/desktop.css）；手机/窄屏仍是原来的底部 Bar。
// 与底部 Bar 的关系：Bar 是 Pixso 导出的贴底图标条，桌面版整体隐藏，由这里接管跳转。
import { useLocation, useNavigate } from "react-router";
import "@/styles/desktop.css";

type Tab = {
  to: string;
  label: string;
  /** 用于判断当前页高亮：pathname 以它开头即算命中 */
  match: string[];
  icon: React.ReactNode;
};

const ICON = {
  home: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M9.5 21v-6h5v6" />
    </svg>
  ),
  science: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H12a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H5.5A1.5 1.5 0 0 1 4 16.5z" />
      <path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H14v16h4.5A1.5 1.5 0 0 0 20 18.5z" />
    </svg>
  ),
  community: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5A8 8 0 1 1 21 12z" />
      <path d="M8.5 11h7M8.5 14h4" />
    </svg>
  ),
  service: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" />
    </svg>
  ),
  mine: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.2-3.4 4.2-5 8-5s6.8 1.6 8 5" />
    </svg>
  ),
};

const TABS: Tab[] = [
  { to: "/", label: "首页", match: ["/"], icon: ICON.home },
  { to: "/science", label: "科普", match: ["/science"], icon: ICON.science },
  { to: "/community", label: "社区", match: ["/community"], icon: ICON.community },
  { to: "/service", label: "服务", match: ["/service", "/mall", "/shop"], icon: ICON.service },
  { to: "/mine", label: "我的", match: ["/mine", "/orders", "/settings", "/reminders", "/status"], icon: ICON.mine },
];

/** 当前页面是否属于这个 Tab（首页要排除其它前缀） */
function isActive(tab: Tab, pathname: string): boolean {
  if (tab.to === "/") return pathname === "/" || pathname === "/migao" || pathname === "/lulu" || pathname === "/archive" || pathname === "/paipai";
  return tab.match.some((m) => pathname === m || pathname.startsWith(m + "/"));
}

export default function DesktopNav() {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // 登录/注册页不显示侧栏（那是全屏单页）
  if (pathname.startsWith("/login")) return null;

  return (
    <aside className="app-sidebar" aria-label="主导航">
      <div className="asb-brand" onClick={() => navigate("/")} role="button" tabIndex={0}>
        <span className="asb-logo">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <ellipse cx="12" cy="14.5" rx="5.2" ry="4.2" />
            <ellipse cx="6.2" cy="9.2" rx="2.1" ry="2.6" />
            <ellipse cx="17.8" cy="9.2" rx="2.1" ry="2.6" />
            <ellipse cx="9.3" cy="5.6" rx="1.9" ry="2.4" />
            <ellipse cx="14.7" cy="5.6" rx="1.9" ry="2.4" />
          </svg>
        </span>
        <span className="asb-brand-text">
          <b>PetPal</b>
          <i>宠伴万象</i>
        </span>
      </div>

      <nav className="asb-nav">
        {TABS.map((t) => (
          <button
            key={t.to}
            className={"asb-item" + (isActive(t, pathname) ? " is-active" : "")}
            onClick={() => navigate(t.to)}
          >
            <span className="asb-icon">{t.icon}</span>
            <span className="asb-label">{t.label}</span>
          </button>
        ))}
      </nav>

      <div className="asb-foot">
        <button className="asb-item asb-sub" onClick={() => navigate("/settings")}>
          <span className="asb-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3.2" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </span>
          <span className="asb-label">设置</span>
        </button>
        <p className="asb-note">桌面网页版</p>
      </div>
    </aside>
  );
}
