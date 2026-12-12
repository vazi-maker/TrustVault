import { Lock, LogOut, ShieldCheck, Sliders, User } from "lucide-react";

function Settings({
  currentUser,
  wsConnected,
  apiUrl,
  sidebarCollapsed,
  onToggleSidebarCollapsed,
  defaultViewMode,
  onChangeDefaultViewMode,
  onNavigateAudit,
  onLogout,
}) {
  return (
    <div className="tv-page-enter">
      <div className="tv-settings-grid">
        {/* Profile & Account Information */}
        <section className="tv-panel tv-card-animate">
          <div className="tv-panel-header">
            <h3 className="tv-panel-title">
              <User size={18} color="#2563EB" />
              Profile & Account Information
            </h3>
            <span className="tv-badge green">Verified JWT</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px", fontSize: "13px" }}>
            <div>
              <span style={{ color: "#8491A5", display: "block", fontSize: "11px", fontWeight: 700 }}>
                FULL NAME
              </span>
              <strong>{currentUser?.name || "—"}</strong>
            </div>
            <div>
              <span style={{ color: "#8491A5", display: "block", fontSize: "11px", fontWeight: 700 }}>
                EMAIL ADDRESS
              </span>
              <strong>{currentUser?.email || "—"}</strong>
            </div>
            <div>
              <span style={{ color: "#8491A5", display: "block", fontSize: "11px", fontWeight: 700 }}>
                ROLE & USER ID
              </span>
              <span className="tv-badge blue" style={{ marginTop: "4px" }}>
                {(currentUser?.role || "user").toUpperCase()} • ID #{currentUser?.id}
              </span>
            </div>
            {currentUser?.created_at && (
              <div>
                <span style={{ color: "#8491A5", display: "block", fontSize: "11px", fontWeight: 700 }}>
                  ACCOUNT CREATED
                </span>
                <span>{new Date(currentUser.created_at).toLocaleString()}</span>
              </div>
            )}
          </div>
        </section>

        {/* Security Settings & Real-Time Status */}
        <section className="tv-panel tv-card-animate">
          <div className="tv-panel-header">
            <h3 className="tv-panel-title">
              <ShieldCheck size={18} color="#10B981" />
              Security & Session Status
            </h3>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px", fontSize: "13px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Real-Time Revocation Socket (`/ws`)</span>
              <span className={`tv-badge ${wsConnected ? "green" : "amber"}`}>
                {wsConnected ? "Connected" : "Fallback Polling"}
              </span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Authentication Method</span>
              <span className="tv-badge blue">Bearer HS256 JWT</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Backend API Endpoint</span>
              <code style={{ fontSize: "12px", color: "#475569" }}>{apiUrl}</code>
            </div>
            <div style={{ paddingTop: "8px", borderTop: "1px solid #E2E8F0", display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="tv-btn tv-btn-secondary tv-btn-sm"
                onClick={onNavigateAudit}
              >
                <Lock size={14} /> Inspect Audit Trail
              </button>
            </div>
          </div>
        </section>

        {/* Application Appearance (Persisted Locally) */}
        <section className="tv-panel tv-card-animate">
          <div className="tv-panel-header">
            <h3 className="tv-panel-title">
              <Sliders size={18} color="#2563EB" />
              Application Appearance
            </h3>
            <span className="tv-badge slate">Saved Locally</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "16px", fontSize: "13px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
              <div>
                <div style={{ fontWeight: 600 }}>Sidebar Mode</div>
                <div style={{ fontSize: "12px", color: "#8491A5" }}>
                  Toggle between expanded and compact icon sidebar
                </div>
              </div>
              <button
                type="button"
                className="tv-btn tv-btn-secondary tv-btn-sm"
                onClick={onToggleSidebarCollapsed}
              >
                {sidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              </button>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
              <div>
                <div style={{ fontWeight: 600 }}>Default My Documents Layout</div>
                <div style={{ fontSize: "12px", color: "#8491A5" }}>
                  Choose Grid cards or List table by default
                </div>
              </div>
              <select
                className="tv-select"
                value={defaultViewMode}
                onChange={(e) => onChangeDefaultViewMode(e.target.value)}
                aria-label="Default view mode"
              >
                <option value="grid">Grid View</option>
                <option value="list">List View</option>
              </select>
            </div>
          </div>
        </section>

        {/* Session Control */}
        <section className="tv-panel tv-card-animate">
          <div className="tv-panel-header">
            <h3 className="tv-panel-title">
              <LogOut size={18} color="#EF4444" />
              Session Control
            </h3>
          </div>
          <p style={{ fontSize: "13px", color: "#475569", marginBottom: "16px" }}>
            Signing out clears your JWT access token from browser storage and
            closes your authenticated WebSocket session.
          </p>
          <button
            type="button"
            className="tv-btn tv-btn-danger"
            onClick={onLogout}
          >
            <LogOut size={15} /> Logout of TrustVault
          </button>
        </section>
      </div>
    </div>
  );
}

export default Settings;
