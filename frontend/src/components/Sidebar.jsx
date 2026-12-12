import {
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FolderLock,
  LayoutDashboard,
  Lock,
  LogOut,
  Send,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
  Users,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "my-documents", label: "My Documents", icon: FolderLock },
  { id: "upload", label: "Upload Documents", icon: UploadCloud },
  { id: "shared-with-me", label: "Shared With Me", icon: Share2 },
  { id: "shared-by-me", label: "Shared By Me", icon: Send },
  { id: "permissions", label: "Permissions & Access", icon: FileCheck2 },
  { id: "audit", label: "Audit Trail", icon: ShieldAlert },
  { id: "users", label: "User Management", icon: Users },
  { id: "settings", label: "Settings", icon: Settings },
];

function Sidebar({
  activePage,
  onSelectPage,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  currentUser,
  onLogout,
  badges = {},
}) {
  const initials = (currentUser?.name || "U")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      <div
        className={`tv-sidebar-backdrop ${mobileOpen ? "open" : ""}`}
        onClick={onCloseMobile}
      />

      <aside
        className={`tv-sidebar ${collapsed ? "collapsed" : ""} ${
          mobileOpen ? "mobile-open" : ""
        }`}
        aria-label="Primary Sidebar"
      >
        <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
          <div className="tv-sidebar-header">
            <div className="tv-brand">
              <span className="tv-brand-icon">
                <ShieldCheck size={20} />
              </span>
              {!collapsed && (
                <div className="tv-brand-text">
                  <span className="tv-brand-name">TrustVault</span>
                  <span className="tv-brand-sub">Secure · Share · Protect</span>
                </div>
              )}
            </div>

            <button
              type="button"
              className="tv-collapse-btn"
              onClick={onToggleCollapse}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
            </button>
          </div>

          <nav className="tv-sidebar-nav">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              const badgeValue = badges[item.id];

              return (
                <button
                  key={item.id}
                  type="button"
                  className={`tv-nav-item ${isActive ? "active" : ""}`}
                  onClick={() => {
                    onSelectPage(item.id);
                    onCloseMobile();
                  }}
                  title={collapsed ? item.label : undefined}
                >
                  <Icon size={18} style={{ flexShrink: 0 }} />
                  {!collapsed && <span>{item.label}</span>}
                  {!collapsed && badgeValue > 0 && (
                    <span className="tv-nav-badge">{badgeValue}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="tv-sidebar-footer">
          {!collapsed && (
            <div className="tv-sidebar-security-card">
              <div className="tv-sidebar-security-title">
                <Lock size={14} color="#60A5FA" />
                <span>Your Data Our Priority</span>
              </div>
              <p className="tv-sidebar-security-desc">
                End-to-end security for your valuable documents.
              </p>
            </div>
          )}

          <div className="tv-sidebar-user">
            <span className="tv-user-avatar">{initials}</span>
            {!collapsed && (
              <div className="tv-user-meta">
                <span className="tv-user-name">
                  {currentUser?.name || "Authenticated User"}
                </span>
                <span className="tv-user-role">
                  {currentUser?.role || "user"}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            className="tv-logout-btn"
            onClick={onLogout}
            title="Logout"
          >
            <LogOut size={16} />
            {!collapsed && <span>Logout</span>}
          </button>

          {!collapsed && (
            <div className="tv-sidebar-copyright">
              © {new Date().getFullYear()} TrustVault Security
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

export default Sidebar;
