import { useState } from "react";
import { Eye, Send, ShieldOff, SlidersHorizontal } from "lucide-react";
import ConfirmationModal from "../components/ConfirmationModal.jsx";
import FileTypeIcon from "../components/FileTypeIcon.jsx";
import LoadingSkeleton from "../components/LoadingSkeleton.jsx";

function SharedByMe({
  outgoingShares = [],
  ownedDocuments = [],
  searchQuery = "",
  isLoading = false,
  onOpenShareModal,
  onManagePermission,
  onRevokeShare,
}) {
  const [shareToRevoke, setShareToRevoke] = useState(null);
  const [shareDetails, setShareDetails] = useState(null);
  const [isRevoking, setIsRevoking] = useState(false);

  const query = searchQuery.trim().toLowerCase();

  const filtered = outgoingShares.filter((share) => {
    if (!query) return true;
    return (
      (share.document_filename || "").toLowerCase().includes(query) ||
      (share.recipient_name || "").toLowerCase().includes(query) ||
      (share.recipient_email || "").toLowerCase().includes(query)
    );
  });

  const confirmRevoke = async () => {
    if (!shareToRevoke) return;
    setIsRevoking(true);
    try {
      await onRevokeShare(
        shareToRevoke.document_id,
        shareToRevoke.shared_with_user_id
      );
      setShareToRevoke(null);
    } finally {
      setIsRevoking(false);
    }
  };

  return (
    <div className="tv-page-enter">
      <div className="tv-toolbar">
        <div>
          <h2 style={{ fontSize: "17px", fontWeight: 700 }}>
            Documents Shared By You
          </h2>
          <p style={{ fontSize: "13px", color: "#8491A5" }}>
            Manage active outgoing shares and revoke recipient access in real
            time.
          </p>
        </div>

        <button
          type="button"
          className="tv-btn tv-btn-primary"
          disabled={ownedDocuments.length === 0}
          onClick={() => onOpenShareModal("")}
        >
          <Send size={15} /> Share Document
        </button>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={4} variant="table" />
      ) : filtered.length === 0 ? (
        <div className="tv-empty-state">
          <Send size={38} color="#2563EB" />
          <h3 style={{ color: "#172033", fontSize: "16px" }}>
            No outgoing active shares
          </h3>
          <p style={{ fontSize: "13px" }}>
            {ownedDocuments.length === 0
              ? "Upload a document first before sharing it with recipients."
              : "Share any of your uploaded documents with a registered user email."}
          </p>
          {ownedDocuments.length > 0 && (
            <button
              type="button"
              className="tv-btn tv-btn-primary"
              onClick={() => onOpenShareModal("")}
            >
              <Send size={14} /> Share Document
            </button>
          )}
        </div>
      ) : (
        <div className="tv-table-wrap tv-card-animate">
          <table className="tv-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Recipient</th>
                <th>Shared Date</th>
                <th>Permission Type</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((share) => (
                <tr key={share.share_id}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <FileTypeIcon filename={share.document_filename} size={18} />
                      <span style={{ fontWeight: 700 }}>
                        {share.document_filename}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{share.recipient_name}</div>
                    <div style={{ fontSize: "12px", color: "#8491A5" }}>
                      {share.recipient_email}
                    </div>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {new Date(share.created_at).toLocaleString()}
                  </td>
                  <td>
                    <span
                      className={`tv-badge ${
                        share.permission === "download" ? "green" : "blue"
                      }`}
                    >
                      {share.permission === "download"
                        ? "DOWNLOAD"
                        : "VIEW ONLY"}
                    </span>
                  </td>
                  <td>
                    <span className="tv-badge green">Active</span>
                  </td>
                  <td>
                    <div className="tv-doc-actions">
                      <button
                        type="button"
                        className="tv-btn tv-btn-secondary tv-btn-sm"
                        onClick={() => setShareDetails(share)}
                      >
                        <Eye size={13} /> Details
                      </button>
                      <button
                        type="button"
                        className="tv-btn tv-btn-secondary tv-btn-sm"
                        onClick={() => onManagePermission(share)}
                      >
                        <SlidersHorizontal size={13} /> Manage
                      </button>
                      <button
                        type="button"
                        className="tv-btn tv-btn-danger tv-btn-sm"
                        onClick={() => setShareToRevoke(share)}
                      >
                        <ShieldOff size={13} /> Revoke
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmationModal
        isOpen={Boolean(shareToRevoke)}
        title="Revoke Document Access"
        message={`Immediately revoke ${shareToRevoke?.recipient_email}'s access to "${shareToRevoke?.document_filename}"? Any open viewer will lock immediately.`}
        confirmLabel="Revoke Access"
        isBusy={isRevoking}
        onConfirm={confirmRevoke}
        onCancel={() => setShareToRevoke(null)}
      />

      {shareDetails && (
        <div className="tv-modal-overlay" role="dialog" aria-modal="true">
          <div className="tv-modal">
            <div className="tv-modal-header">
              <h3 style={{ fontSize: "17px" }}>Share Details</h3>
              <button
                type="button"
                className="tv-btn tv-btn-secondary tv-btn-sm"
                onClick={() => setShareDetails(null)}
              >
                Close
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "13px" }}>
              <div><strong>Share ID:</strong> #{shareDetails.share_id}</div>
              <div><strong>Document:</strong> {shareDetails.document_filename} (#{shareDetails.document_id})</div>
              <div><strong>Recipient:</strong> {shareDetails.recipient_name} ({shareDetails.recipient_email})</div>
              <div><strong>Permission:</strong> {shareDetails.permission.toUpperCase()}</div>
              <div><strong>Granted At:</strong> {new Date(shareDetails.created_at).toLocaleString()}</div>
              <div><strong>Status:</strong> Active (`revoked_at IS NULL`)</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SharedByMe;
