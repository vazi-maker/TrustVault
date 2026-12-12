import { useMemo, useState } from "react";
import {
  Activity,
  Download,
  Eye,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  UploadCloud,
} from "lucide-react";
import SearchBar from "../components/SearchBar.jsx";
import StatCard from "../components/StatCard.jsx";

function AuditTrail({
  auditLogs = [],
  auditForbidden = false,
  verification = null,
  isVerifying = false,
  searchQuery = "",
  onRefreshLogs,
  onVerifyChain,
}) {
  const [localSearch, setLocalSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");
  const [userFilter, setUserFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const effectiveQuery = (localSearch || searchQuery).trim().toLowerCase();

  const distinctUsers = useMemo(() => {
    const map = new Map();
    auditLogs.forEach((log) => {
      const label = log.actor_email || log.actor_name || `User #${log.actor_user_id}`;
      map.set(String(log.actor_user_id), label);
    });
    return Array.from(map.entries());
  }, [auditLogs]);

  const filteredLogs = useMemo(() => {
    return auditLogs.filter((log) => {
      if (actionFilter !== "ALL" && log.action !== actionFilter) return false;
      if (userFilter !== "ALL" && String(log.actor_user_id) !== userFilter) {
        return false;
      }
      if (dateFrom) {
        const logDate = new Date(log.created_at);
        const fromDate = new Date(`${dateFrom}T00:00:00`);
        if (logDate < fromDate) return false;
      }
      if (dateTo) {
        const logDate = new Date(log.created_at);
        const toDate = new Date(`${dateTo}T23:59:59`);
        if (logDate > toDate) return false;
      }
      if (!effectiveQuery) return true;
      return (
        String(log.id).includes(effectiveQuery) ||
        (log.action || "").toLowerCase().includes(effectiveQuery) ||
        (log.document_filename || "").toLowerCase().includes(effectiveQuery) ||
        (log.actor_email || "").toLowerCase().includes(effectiveQuery) ||
        (log.actor_name || "").toLowerCase().includes(effectiveQuery)
      );
    });
  }, [auditLogs, actionFilter, userFilter, dateFrom, dateTo, effectiveQuery]);

  const counts = useMemo(() => {
    return {
      total: auditLogs.length,
      upload: auditLogs.filter((l) => l.action === "UPLOAD").length,
      view: auditLogs.filter((l) => l.action === "VIEW").length,
      download: auditLogs.filter((l) => l.action === "DOWNLOAD").length,
      share: auditLogs.filter((l) => l.action === "SHARE").length,
      revoke: auditLogs.filter((l) => l.action === "REVOKE").length,
    };
  }, [auditLogs]);

  if (auditForbidden) {
    return (
      <div className="tv-page-enter">
        <div className="tv-empty-state">
          <ShieldAlert size={40} color="#F59E0B" />
          <h3 style={{ color: "#172033", fontSize: "17px" }}>
            Audit Trail Restricted
          </h3>
          <p style={{ fontSize: "13px", maxWidth: "480px" }}>
            Audit history and hash-chain verification are restricted to
            document owners and administrators (`HTTP 403`). Upload a document
            to view audit records for your owned files.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="tv-page-enter">
      {/* 6 Audit Stat Cards */}
      <section className="tv-stats-grid">
        <StatCard
          label="Total Audit Events"
          value={counts.total}
          description="Immutable SHA-256 records"
          icon={Activity}
          accent="navy"
        />
        <StatCard
          label="Uploads"
          value={counts.upload}
          description="UPLOAD events"
          icon={UploadCloud}
          accent="green"
        />
        <StatCard
          label="Views"
          value={counts.view}
          description="VIEW events"
          icon={Eye}
          accent="blue"
        />
        <StatCard
          label="Downloads"
          value={counts.download}
          description="DOWNLOAD events"
          icon={Download}
          accent="sky"
        />
        <StatCard
          label="Shares"
          value={counts.share}
          description="SHARE events"
          icon={Send}
          accent="amber"
        />
        <StatCard
          label="Revocations"
          value={counts.revoke}
          description="REVOKE events"
          icon={ShieldOff}
          accent="red"
        />
      </section>

      {/* Hash-Chain Verification Banner */}
      <section className="tv-panel tv-card-animate" style={{ marginBottom: "20px" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "14px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            {verification?.valid ? (
              <span className="tv-stat-icon green">
                <ShieldCheck size={22} />
              </span>
            ) : verification && verification.valid === false ? (
              <span className="tv-stat-icon red">
                <ShieldAlert size={22} />
              </span>
            ) : (
              <span className="tv-stat-icon blue">
                <ShieldCheck size={22} />
              </span>
            )}
            <div>
              <h3 style={{ fontSize: "15px", fontWeight: 700 }}>
                SHA-256 Hash-Chain Integrity
              </h3>
              {verification ? (
                <p style={{ fontSize: "13px", color: "#475569", marginTop: "2px" }}>
                  Status:{" "}
                  <strong
                    style={{
                      color: verification.valid ? "#047857" : "#DC2626",
                    }}
                  >
                    {verification.valid
                      ? "Verified — No Tampering Detected"
                      : "FAILED — Chain Integrity Compromised"}
                  </strong>{" "}
                  • Total Records Checked: {verification.total_records}
                  {typeof verification.invalid_count === "number" &&
                    ` • Invalid: ${verification.invalid_count}`}
                  {Array.isArray(verification.invalid_records) &&
                    ` • Invalid: ${verification.invalid_records.length}`}
                </p>
              ) : (
                <p style={{ fontSize: "13px", color: "#8491A5", marginTop: "2px" }}>
                  Verify cryptographic linkage (`previous_hash` → `event_hash`)
                  across all audit records.
                </p>
              )}
            </div>
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="tv-btn tv-btn-secondary"
              onClick={onRefreshLogs}
            >
              <RefreshCw size={15} /> Refresh Logs
            </button>
            <button
              type="button"
              className="tv-btn tv-btn-primary"
              onClick={onVerifyChain}
              disabled={isVerifying}
            >
              <ShieldCheck size={15} />
              {isVerifying ? "Verifying Chain..." : "Verify Hash Chain"}
            </button>
          </div>
        </div>
      </section>

      {/* Filters */}
      <div className="tv-toolbar">
        <div className="tv-toolbar-controls">
          <SearchBar
            value={localSearch}
            onChange={setLocalSearch}
            placeholder="Search events, files, actors..."
          />

          <select
            className="tv-select"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            aria-label="Filter by action"
          >
            <option value="ALL">All Actions</option>
            <option value="LOGIN">LOGIN</option>
            <option value="UPLOAD">UPLOAD</option>
            <option value="SHARE">SHARE</option>
            <option value="VIEW">VIEW</option>
            <option value="DOWNLOAD">DOWNLOAD</option>
            <option value="REVOKE">REVOKE</option>
            <option value="DELETE">DELETE</option>
          </select>

          <select
            className="tv-select"
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            aria-label="Filter by user"
          >
            <option value="ALL">All Users</option>
            {distinctUsers.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>

          <input
            type="date"
            className="tv-input"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Filter from date"
            title="From date"
          />
          <input
            type="date"
            className="tv-input"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Filter to date"
            title="To date"
          />
        </div>
      </div>

      {/* Audit Table */}
      <div className="tv-table-wrap tv-card-animate">
        <table className="tv-table">
          <thead>
            <tr>
              <th>Event ID</th>
              <th>User</th>
              <th>Action</th>
              <th>Document</th>
              <th>Timestamp</th>
              <th>Integrity</th>
            </tr>
          </thead>
          <tbody>
            {filteredLogs.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "32px", color: "#8491A5" }}>
                  No audit events match your current filters.
                </td>
              </tr>
            ) : (
              filteredLogs.map((log) => {
                const badgeClass =
                  log.action === "REVOKE" || log.action === "DELETE"
                    ? "red"
                    : log.action === "SHARE"
                      ? "amber"
                      : log.action === "UPLOAD"
                        ? "green"
                        : "blue";

                const invalidMatch =
                  Array.isArray(verification?.invalid_records) &&
                  verification.invalid_records.some((r) => r.id === log.id);

                return (
                  <tr key={log.id}>
                    <td>
                      <strong>#{log.id}</strong>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {log.actor_name || `User #${log.actor_user_id}`}
                      </div>
                      <div style={{ fontSize: "11px", color: "#8491A5" }}>
                        {log.actor_email || `ID ${log.actor_user_id}`}
                      </div>
                    </td>
                    <td>
                      <span className={`tv-badge ${badgeClass}`}>
                        {log.action}
                      </span>
                    </td>
                    <td>
                      {log.document_filename
                        ? `${log.document_filename} (#${log.document_id})`
                        : log.document_id
                          ? `Document #${log.document_id}`
                          : "—"}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td>
                      {invalidMatch ? (
                        <span className="tv-badge red">Tampered</span>
                      ) : verification?.valid ? (
                        <span className="tv-badge green">Chained</span>
                      ) : (
                        <span className="tv-badge slate">Append-Only</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default AuditTrail;
