import { Download, Eye, RefreshCw, Share2, ShieldOff } from "lucide-react";
import FileTypeIcon from "../components/FileTypeIcon.jsx";
import LoadingSkeleton from "../components/LoadingSkeleton.jsx";
import { formatFileSize } from "../utils/fileTypes.js";

function SharedWithMe({
  sharedDocuments = [],
  revokedSessionDocs = [],
  searchQuery = "",
  isLoading = false,
  onRefresh,
  onViewDocument,
  onDownloadDocument,
  onDismissRevokedItem,
}) {
  const query = searchQuery.trim().toLowerCase();

  const filteredActive = sharedDocuments.filter((doc) => {
    if (!query) return true;
    return (
      (doc.filename || "").toLowerCase().includes(query) ||
      (doc.shared_by || "").toLowerCase().includes(query) ||
      (doc.shared_by_email || "").toLowerCase().includes(query)
    );
  });

  const filteredRevoked = revokedSessionDocs.filter((doc) => {
    if (!query) return true;
    return (doc.filename || "").toLowerCase().includes(query);
  });

  return (
    <div className="tv-page-enter">
      <div className="tv-toolbar">
        <div>
          <h2 style={{ fontSize: "17px", fontWeight: 700 }}>
            Documents Shared With You
          </h2>
          <p style={{ fontSize: "13px", color: "#8491A5" }}>
            Access is verified on the backend for every view and download.
          </p>
        </div>

        <button
          type="button"
          className="tv-btn tv-btn-secondary"
          onClick={onRefresh}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {filteredRevoked.length > 0 && (
        <section
          className="tv-panel"
          style={{
            marginBottom: "20px",
            borderColor: "rgba(239, 68, 68, 0.35)",
            background: "rgba(239, 68, 68, 0.04)",
          }}
        >
          <div className="tv-panel-header">
            <h3 className="tv-panel-title" style={{ color: "#B91C1C" }}>
              <ShieldOff size={18} />
              Recently Revoked in This Session
            </h3>
          </div>
          <div className="tv-activity-list">
            {filteredRevoked.map((item) => (
              <div key={item.id} className="tv-activity-item">
                <div>
                  <div style={{ fontWeight: 700, fontSize: "13px" }}>
                    {item.filename || `Document #${item.id}`}
                  </div>
                  <div className="tv-activity-meta">
                    {item.reason || "Access revoked by the document owner."}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span className="tv-badge red">Revoked</span>
                  {onDismissRevokedItem && (
                    <button
                      type="button"
                      className="tv-btn tv-btn-secondary tv-btn-sm"
                      onClick={() => onDismissRevokedItem(item.id)}
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {isLoading ? (
        <LoadingSkeleton rows={4} variant="table" />
      ) : filteredActive.length === 0 ? (
        <div className="tv-empty-state">
          <Share2 size={38} color="#2563EB" />
          <h3 style={{ color: "#172033", fontSize: "16px" }}>
            No active shared documents
          </h3>
          <p style={{ fontSize: "13px" }}>
            Documents shared with your account will appear here in real time.
          </p>
        </div>
      ) : (
        <div className="tv-table-wrap tv-card-animate">
          <table className="tv-table">
            <thead>
              <tr>
                <th>Document Name</th>
                <th>Shared By</th>
                <th>Shared Date</th>
                <th>Permission Type</th>
                <th>Access Status</th>
                <th>Available Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredActive.map((doc) => {
                const isDownloadable = doc.permission === "download";
                return (
                  <tr key={doc.id}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <FileTypeIcon filename={doc.filename} size={18} />
                        <div>
                          <div style={{ fontWeight: 700 }}>{doc.filename}</div>
                          <div style={{ fontSize: "11px", color: "#8491A5" }}>
                            {formatFileSize(doc.file_size)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{doc.shared_by}</div>
                      {doc.shared_by_email && (
                        <div style={{ fontSize: "11px", color: "#8491A5" }}>
                          {doc.shared_by_email}
                        </div>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {doc.shared_at
                        ? new Date(doc.shared_at).toLocaleString()
                        : "—"}
                    </td>
                    <td>
                      <span
                        className={`tv-badge ${isDownloadable ? "green" : "blue"}`}
                      >
                        {isDownloadable ? "Download Allowed" : "View Only"}
                      </span>
                    </td>
                    <td>
                      <span className="tv-badge green">Active</span>
                    </td>
                    <td>
                      <div className="tv-doc-actions">
                        <button
                          type="button"
                          className="tv-btn tv-btn-primary tv-btn-sm"
                          onClick={() => onViewDocument(doc, doc.permission)}
                        >
                          <Eye size={13} /> View Document
                        </button>
                        {isDownloadable && (
                          <button
                            type="button"
                            className="tv-btn tv-btn-secondary tv-btn-sm"
                            onClick={() => onDownloadDocument(doc)}
                          >
                            <Download size={13} /> Download
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default SharedWithMe;
