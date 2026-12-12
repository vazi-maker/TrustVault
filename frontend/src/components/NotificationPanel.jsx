import { Bell, CheckCircle2, Info, ShieldAlert } from "lucide-react";

function NotificationPanel({ notifications = [], onClearAll }) {
  return (
    <div className="tv-dropdown-menu" role="region" aria-label="Notifications">
      <div className="tv-dropdown-header">
        <span>Security & Activity Alerts</span>
        {notifications.length > 0 && (
          <button
            type="button"
            className="tv-dropdown-link"
            onClick={onClearAll}
          >
            Clear all
          </button>
        )}
      </div>

      <div className="tv-notif-list">
        {notifications.length === 0 ? (
          <div
            style={{
              padding: "24px 16px",
              textAlign: "center",
              color: "#8491A5",
              fontSize: "13px",
            }}
          >
            <Bell size={20} style={{ marginBottom: "6px", opacity: 0.6 }} />
            <div>No new notifications in this session.</div>
          </div>
        ) : (
          notifications.map((item) => (
            <div key={item.id} className="tv-notif-item">
              {item.type === "danger" ? (
                <ShieldAlert size={16} color="#EF4444" style={{ flexShrink: 0, marginTop: "2px" }} />
              ) : item.type === "success" ? (
                <CheckCircle2 size={16} color="#10B981" style={{ flexShrink: 0, marginTop: "2px" }} />
              ) : (
                <Info size={16} color="#2563EB" style={{ flexShrink: 0, marginTop: "2px" }} />
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ color: "#172033", lineHeight: 1.4 }}>
                  {item.message}
                </div>
                <span className="tv-notif-time">
                  {new Date(item.timestamp).toLocaleTimeString()}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default NotificationPanel;
