import { useState } from "react";
import { Bell, ChevronDown, LogOut, Menu, Settings, User } from "lucide-react";
import NotificationPanel from "./NotificationPanel.jsx";
import SearchBar from "./SearchBar.jsx";

function Navbar({
  pageTitle,
  searchQuery,
  onSearchChange,
  wsConnected,
  currentUser,
  notifications = [],
  unreadCount = 0,
  onMarkNotificationsRead,
  onClearNotifications,
  onOpenMobileMenu,
  onNavigate,
  onLogout,
}) {
  const [showNotifs, setShowNotifs] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const initials = (currentUser?.name || "U")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="tv-navbar">
      <div className="tv-navbar-left">
        <button
          type="button"
          className="tv-mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
        >
          <Menu size={20} />
        </button>
        <h1 className="tv-page-heading">{pageTitle}</h1>
      </div>

      <div className="tv-navbar-right">
        <SearchBar
          value={searchQuery}
          onChange={onSearchChange}
          placeholder="Search documents, users, logs..."
        />

        <span
          className={`tv-ws-pill ${wsConnected ? "live" : "sync"}`}
          title={
            wsConnected
              ? "Authenticated WebSocket connected for real-time revocation"
              : "Fallback polling active"
          }
        >
          <span className="tv-ws-dot" />
          <span className="tv-ws-text">
            {wsConnected ? "Live Sync" : "Polling Sync"}
          </span>
        </span>

        <div className="tv-dropdown-anchor">
          <button
            type="button"
            className="tv-icon-btn"
            aria-label="Notifications"
            onClick={() => {
              const next = !showNotifs;
              setShowNotifs(next);
              setShowProfileMenu(false);
              if (next && onMarkNotificationsRead) {
                onMarkNotificationsRead();
              }
            }}
          >
            <Bell size={18} />
            {unreadCount > 0 && (
              <span className="tv-notif-count">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>

          {showNotifs && (
            <NotificationPanel
              notifications={notifications}
              onClearAll={() => {
                if (onClearNotifications) onClearNotifications();
                setShowNotifs(false);
              }}
            />
          )}
        </div>

        <div className="tv-dropdown-anchor">
          <button
            type="button"
            className="tv-profile-trigger"
            onClick={() => {
              setShowProfileMenu(!showProfileMenu);
              setShowNotifs(false);
            }}
          >
            <span className="tv-avatar-sm">{initials}</span>
            <div className="tv-profile-meta">
              <span className="tv-profile-name">
                {currentUser?.name || "Account"}
              </span>
              <span className="tv-profile-role">
                {currentUser?.role || "user"}
              </span>
            </div>
            <ChevronDown size={14} color="#8491A5" />
          </button>

          {showProfileMenu && (
            <div className="tv-dropdown-menu compact">
              <div
                className="tv-dropdown-header"
                style={{
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: "2px",
                }}
              >
                <span>{currentUser?.name}</span>
                <span
                  style={{ fontSize: "11px", color: "#8491A5", fontWeight: 500 }}
                >
                  {currentUser?.email}
                </span>
              </div>
              <div
                style={{
                  padding: "8px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                }}
              >
                <button
                  type="button"
                  className="tv-btn tv-btn-secondary tv-btn-sm"
                  style={{ justifyContent: "flex-start" }}
                  onClick={() => {
                    setShowProfileMenu(false);
                    onNavigate("settings");
                  }}
                >
                  <User size={14} /> Profile & Settings
                </button>
                <button
                  type="button"
                  className="tv-btn tv-btn-secondary tv-btn-sm"
                  style={{ justifyContent: "flex-start" }}
                  onClick={() => {
                    setShowProfileMenu(false);
                    onNavigate("audit");
                  }}
                >
                  <Settings size={14} /> Audit Trail
                </button>
                <button
                  type="button"
                  className="tv-btn tv-btn-danger tv-btn-sm"
                  style={{ justifyContent: "flex-start" }}
                  onClick={() => {
                    setShowProfileMenu(false);
                    onLogout();
                  }}
                >
                  <LogOut size={14} /> Logout
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default Navbar;
