import { useState } from "react";
import { ArrowLeftRight, Eye, FileCheck2, ShieldOff } from "lucide-react";
import ConfirmationModal from "../components/ConfirmationModal.jsx";
import FileTypeIcon from "../components/FileTypeIcon.jsx";
import SearchBar from "../components/SearchBar.jsx";
import StatCard from "../components/StatCard.jsx";

function PermissionsAccess({
  outgoingShares = [],
  ownedDocuments = [],
  searchQuery = "",
  onUpdatePermission,
  onRevokeShare,
  onOpenShareModal,
}) {
  const [localSearch, setLocalSearch] = useState("");
  const [permFilter, setPermFilter] = useState("all");
  const [pendingAction, setPendingAction] = useState(null); // { type: 'revoke' | 'toggle', share, nextPermission }
  const [detailShare, setDetailShare] = useState(null);
  const [isBusy, setIsBusy] = useState(false);

  const effectiveQuery = (localSearch || searchQuery).trim().toLowerCase();

  const viewCount = outgoingShares.filter((s) => s.permission === "view").length;
  const downloadCount = outgoingShares.filter(
    (s) => s.permission === "download"
  ).length;

  const filtered = outgoingShares.filter((share) => {
    if (permFilter !== "all" && share.permission !== permFilter) return false;
    if (!effectiveQuery) return true;
    return (
      (share.document_filename || "").toLowerCase().includes(effectiveQuery) ||
      (share.recipient_name || "").toLowerCase().includes(effectiveQuery) ||
      (share.recipient_email || "").toLowerCase().includes(effectiveQuery)
    );
  });

  const handleConfirm = async () => {
    if (!pendingAction) return;
    setIsBusy(true);
    try {
      if (pendingAction.type === "revoke") {
        await onRevokeShare(
          pendingAction.share.document_id,
          pendingAction.share.shared_with_user_id
        );
      } else if (pendingAction.type === "toggle") {
        await onUpdatePermission({
          documentId: pendingAction.share.document_id,
          recipientEmail: pendingAction.share.recipient_email,
          permission: pendingAction.nextPermission,
        });
      }
      setPendingAction(null);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="tv-page-enter">
      <div className="tv-stats-grid" style={{ marginBottom: "20px" }}>
        <StatCard
          label="Active Grants"
          value={outgoingShares.length}
          description="Currently active document shares"
          icon={FileCheck2}
          accent="blue"
        />
        <StatCard
          label="VIEW Only"
          value={viewCount}
          description="Inline view, downloads blocked"
          icon={Eye}
          accent="amber"
        />
        <StatCard
          label="DOWNLOAD Allowed"
          value={downloadCount}
          description="View & local download enabled"
          icon={ArrowLeftRight}
          accent="green"
        />
      </div>

      <div className="tv-toolbar">
        <div className="tv-toolbar-controls">
          <SearchBar
            value={localSearch}
            onChange={setLocalSearch}
            placeholder="Filter by recipient or document..."
          />
          <select
            className="tv-select"
            value={permFilter}
            onChange={(e) => setPermFilter(e.target.value)}
            aria-label="Filter by permission"
          >
            <option value="all">All Permissions</option>
            <option value="view">VIEW Only</option>
            <option value="download">DOWNLOAD Allowed</option>
          </select>
        </div>

        <button
          type="button"
          className="tv-btn tv-btn-primary"
          disabled={ownedDocuments.length === 0}
          onClick={() => onOpenShareModal("")}
        >
          Grant New Permission
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="tv-empty-state">
          <FileCheck2 size={38} color="#2563EB" />
          <h3 style={{ color: "#172033", fontSize: "16px" }}>
            No active permissions match your filter
          </h3>
          <p style={{ fontSize: "13px" }}>
            Grant access to a document to manage VIEW and DOWNLOAD permissions.
          </p>
        </div>
      ) : (
        <div className="tv-table-wrap tv-card-animate">
          <table className="tv-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Recipient</th>
                <th>Permission</th>
                <th>Access Status</th>
                <th>Share Date</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((share) => {
                const nextPerm =
                  share.permission === "view" ? "download" : "view";
                return (
                  <tr key={share.share_id}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <FileTypeIcon filename={share.document_filename} size={18} />
                        <div>
                          <div style={{ fontWeight: 700 }}>
                            {share.document_filename}
                          </div>
                          <div style={{ fontSize: "11px", color: "#8491A5" }}>
                            Document #{share.document_id}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{share.recipient_name}</div>
                      <div style={{ fontSize: "12px", color: "#8491A5" }}>
                        {share.recipient_email}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`tv-badge ${
                          share.permission === "download" ? "green" : "blue"
                        }`}
                      >
                        {share.permission.toUpperCase()}
                      </span>
                    </td>
                    <td>
                      <span className="tv-badge green">Active</span>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {new Date(share.created_at).toLocaleString()}
                    </td>
                    <td>
                      <div className="tv-doc-actions">
                        <button
                          type="button"
                          className="tv-btn tv-btn-secondary tv-btn-sm"
                          onClick={() =>
                            setPendingAction({
                              type: "toggle",
                              share,
                              nextPermission: nextPerm,
                            })
                          }
                        >
                          <ArrowLeftRight size={13} /> Switch to{" "}
                          {nextPerm.toUpperCase()}
                        </button>
                        <button
                          type="button"
                          className="tv-btn tv-btn-secondary tv-btn-sm"
                          onClick={() => setDetailShare(share)}
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          className="tv-btn tv-btn-danger tv-btn-sm"
                          onClick={() =>
                            setPendingAction({ type: "revoke", share })
                          }
                        >
                          <ShieldOff size={13} /> Revoke
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmationModal
        isOpen={Boolean(pendingAction)}
        title={
          pendingAction?.type === "revoke"
            ? "Confirm Access Revocation"
            : "Confirm Permission Change"
        }
        message={
          pendingAction?.type === "revoke"
            ? `Revoke ${pendingAction.share.recipient_email}'s access to "${pendingAction.share.document_filename}" immediately?`
            : `Change ${pendingAction?.share?.recipient_email}'s permission on "${pendingAction?.share?.document_filename}" to ${pendingAction?.nextPermission?.toUpperCase()}?`
        }
        confirmLabel={
          pendingAction?.type === "revoke" ? "Revoke Access" : "Update Permission"
        }
        variant={pendingAction?.type === "revoke" ? "danger" : "warning"}
        isBusy={isBusy}
        onConfirm={handleConfirm}
        onCancel={() => setPendingAction(null)}
      />

      {detailShare && (
        <div className="tv-modal-overlay" role="dialog" aria-modal="true">
          <div className="tv-modal">
            <div className="tv-modal-header">
              <h3 style={{ fontSize: "17px" }}>Permission Record</h3>
              <button
                type="button"
                className="tv-btn tv-btn-secondary tv-btn-sm"
                onClick={() => setDetailShare(null)}
              >
                Close
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "13px" }}>
              <div><strong>Share ID:</strong> #{detailShare.share_id}</div>
              <div><strong>Document:</strong> {detailShare.document_filename}</div>
              <div><strong>Recipient:</strong> {detailShare.recipient_name} ({detailShare.recipient_email})</div>
              <div><strong>Permission:</strong> {detailShare.permission.toUpperCase()}</div>
              <div><strong>Granted At:</strong> {new Date(detailShare.created_at).toLocaleString()}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default PermissionsAccess;
