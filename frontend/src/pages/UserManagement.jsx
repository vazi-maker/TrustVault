import { useMemo, useState } from "react";
import { Eye, Info, Users } from "lucide-react";
import SearchBar from "../components/SearchBar.jsx";

function UserManagement({
  currentUser,
  outgoingShares = [],
  sharedDocuments = [],
  auditLogs = [],
  searchQuery = "",
}) {
  const [localSearch, setLocalSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [selectedUser, setSelectedUser] = useState(null);

  const effectiveQuery = (localSearch || searchQuery).trim().toLowerCase();

  // Build real user/collaborator list strictly from authorized backend responses
  const usersList = useMemo(() => {
    const map = new Map();

    if (currentUser) {
      map.set(currentUser.email.toLowerCase(), {
        key: currentUser.email.toLowerCase(),
        id: currentUser.id,
        name: currentUser.name,
        email: currentUser.email,
        role: currentUser.role || "user",
        relationship: "Current Account",
        status: "Active Session",
        sharedCount: outgoingShares.length,
        incomingCount: sharedDocuments.length,
      });
    }

    outgoingShares.forEach((share) => {
      const email = (share.recipient_email || "").toLowerCase();
      if (!email) return;
      const existing = map.get(email);
      if (existing) {
        existing.sharedCount = (existing.sharedCount || 0) + 1;
        if (existing.relationship !== "Current Account") {
          existing.relationship = "Share Recipient";
        }
      } else {
        map.set(email, {
          key: email,
          id: share.shared_with_user_id,
          name: share.recipient_name,
          email: share.recipient_email,
          role: "user",
          relationship: "Share Recipient",
          status: "Active Share",
          sharedCount: 1,
          incomingCount: 0,
        });
      }
    });

    sharedDocuments.forEach((doc) => {
      const email = (doc.shared_by_email || "").toLowerCase();
      if (!email) return;
      const existing = map.get(email);
      if (existing) {
        existing.incomingCount = (existing.incomingCount || 0) + 1;
      } else {
        map.set(email, {
          key: email,
          id: null,
          name: doc.shared_by || "Document Owner",
          email: doc.shared_by_email,
          role: "user",
          relationship: "Document Owner",
          status: "Active Collaborator",
          sharedCount: 0,
          incomingCount: 1,
        });
      }
    });

    auditLogs.forEach((log) => {
      if (log.actor_email) {
        const email = log.actor_email.toLowerCase();
        if (!map.has(email)) {
          map.set(email, {
            key: email,
            id: log.actor_user_id,
            name: log.actor_name || log.actor_email,
            email: log.actor_email,
            role: "user",
            relationship: "Audit Actor",
            status: "Observed in Audit",
            sharedCount: 0,
            incomingCount: 0,
          });
        }
      }
      if (log.target_user_email) {
        const email = log.target_user_email.toLowerCase();
        if (!map.has(email)) {
          map.set(email, {
            key: email,
            id: log.target_user_id,
            name: log.target_user_email,
            email: log.target_user_email,
            role: "user",
            relationship: "Audit Target",
            status: "Observed in Audit",
            sharedCount: 0,
            incomingCount: 0,
          });
        }
      }
    });

    return Array.from(map.values());
  }, [currentUser, outgoingShares, sharedDocuments, auditLogs]);

  const filtered = usersList.filter((u) => {
    if (roleFilter === "admin" && u.role !== "admin") return false;
    if (roleFilter === "recipient" && u.relationship !== "Share Recipient") {
      return false;
    }
    if (roleFilter === "owner" && u.relationship !== "Document Owner") {
      return false;
    }
    if (!effectiveQuery) return true;
    return (
      (u.name || "").toLowerCase().includes(effectiveQuery) ||
      (u.email || "").toLowerCase().includes(effectiveQuery) ||
      (u.relationship || "").toLowerCase().includes(effectiveQuery)
    );
  });

  return (
    <div className="tv-page-enter">
      <div
        className="tv-panel"
        style={{
          marginBottom: "18px",
          padding: "14px 18px",
          display: "flex",
          alignItems: "center",
          gap: "10px",
          background: "#EFF6FF",
          borderColor: "#BFDBFE",
        }}
      >
        <Info size={18} color="#2563EB" style={{ flexShrink: 0 }} />
        <p style={{ fontSize: "13px", color: "#1E3A8A" }}>
          Showing your account and collaborators authorized within your shares
          and audit scope. Global user directory mutation endpoints are
          intentionally restricted on the backend.
        </p>
      </div>

      <div className="tv-toolbar">
        <div className="tv-toolbar-controls">
          <SearchBar
            value={localSearch}
            onChange={setLocalSearch}
            placeholder="Search users by name or email..."
          />

          <select
            className="tv-select"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter users"
          >
            <option value="all">All Visible Users</option>
            <option value="admin">Administrators</option>
            <option value="recipient">Share Recipients</option>
            <option value="owner">Document Owners</option>
          </select>
        </div>

        <span className="tv-badge blue">
          <Users size={13} /> {filtered.length} visible
        </span>
      </div>

      <div className="tv-table-wrap tv-card-animate">
        <table className="tv-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Email</th>
              <th>Role</th>
              <th>Relationship</th>
              <th>Status</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "28px", color: "#8491A5" }}>
                  No users match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((user) => (
                <tr key={user.key}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{user.name}</div>
                    {user.id && (
                      <div style={{ fontSize: "11px", color: "#8491A5" }}>
                        User #{user.id}
                      </div>
                    )}
                  </td>
                  <td>{user.email}</td>
                  <td>
                    <span
                      className={`tv-badge ${
                        user.role === "admin" ? "amber" : "blue"
                      }`}
                    >
                      {user.role.toUpperCase()}
                    </span>
                  </td>
                  <td>{user.relationship}</td>
                  <td>
                    <span className="tv-badge green">{user.status}</span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="tv-btn tv-btn-secondary tv-btn-sm"
                      onClick={() => setSelectedUser(user)}
                    >
                      <Eye size={13} /> View
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedUser && (
        <div className="tv-modal-overlay" role="dialog" aria-modal="true">
          <div className="tv-modal">
            <div className="tv-modal-header">
              <h3 style={{ fontSize: "17px" }}>User Details</h3>
              <button
                type="button"
                className="tv-btn tv-btn-secondary tv-btn-sm"
                onClick={() => setSelectedUser(null)}
              >
                Close
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "13px" }}>
              <div><strong>Name:</strong> {selectedUser.name}</div>
              <div><strong>Email:</strong> {selectedUser.email}</div>
              <div><strong>User ID:</strong> {selectedUser.id ?? "Not exposed"}</div>
              <div><strong>Role:</strong> {selectedUser.role.toUpperCase()}</div>
              <div><strong>Relationship:</strong> {selectedUser.relationship}</div>
              <div><strong>Account / Share Status:</strong> {selectedUser.status}</div>
              <div><strong>Active Outgoing Shares:</strong> {selectedUser.sharedCount}</div>
              <div><strong>Active Incoming Shares:</strong> {selectedUser.incomingCount}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default UserManagement;
