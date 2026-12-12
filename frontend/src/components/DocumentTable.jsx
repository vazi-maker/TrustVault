import { Download, Eye, Share2, Trash2 } from "lucide-react";
import { formatFileSize, getFileTypeLabel } from "../utils/fileTypes.js";
import FileTypeIcon from "./FileTypeIcon.jsx";

function DocumentTable({
  documents = [],
  ownerResolver,
  showSharesColumn = true,
  showPermissionColumn = false,
  onView,
  onDownload,
  onShare,
  onDelete,
}) {
  return (
    <div className="tv-table-wrap tv-card-animate">
      <table className="tv-table">
        <thead>
          <tr>
            <th>Document</th>
            <th>Type</th>
            <th>Size</th>
            <th>Owner</th>
            {showSharesColumn && <th>Sharing</th>}
            {showPermissionColumn && <th>Permission</th>}
            <th>Date</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {documents.map((doc) => {
            const filename = doc.filename || doc.original_filename || `Document #${doc.id}`;
            const dateRaw = doc.uploaded_at || doc.shared_at;
            const perm = doc.permission || "owner";
            const allowDownload = perm === "owner" || perm === "download";

            return (
              <tr key={doc.id}>
                <td>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <FileTypeIcon filename={filename} size={18} />
                    <span style={{ fontWeight: 600, wordBreak: "break-word" }}>
                      {filename}
                    </span>
                  </div>
                </td>
                <td>
                  <span className="tv-badge slate">{getFileTypeLabel(filename)}</span>
                </td>
                <td>{formatFileSize(doc.file_size)}</td>
                <td>{ownerResolver ? ownerResolver(doc) : "You"}</td>
                {showSharesColumn && (
                  <td>
                    <span
                      className={`tv-badge ${
                        doc.active_share_count > 0 ? "blue" : "slate"
                      }`}
                    >
                      {doc.active_share_count ?? 0} active
                    </span>
                  </td>
                )}
                {showPermissionColumn && (
                  <td>
                    <span
                      className={`tv-badge ${
                        perm === "download" ? "green" : "blue"
                      }`}
                    >
                      {perm === "download" ? "Download Allowed" : "View Only"}
                    </span>
                  </td>
                )}
                <td style={{ whiteSpace: "nowrap" }}>
                  {dateRaw ? new Date(dateRaw).toLocaleDateString() : "—"}
                </td>
                <td>
                  <div className="tv-doc-actions">
                    {onView && (
                      <button
                        type="button"
                        className="tv-btn tv-btn-primary tv-btn-sm"
                        onClick={() => onView(doc)}
                      >
                        <Eye size={13} /> View
                      </button>
                    )}
                    {allowDownload && onDownload && (
                      <button
                        type="button"
                        className="tv-btn tv-btn-secondary tv-btn-sm"
                        onClick={() => onDownload(doc)}
                      >
                        <Download size={13} />
                      </button>
                    )}
                    {onShare && (
                      <button
                        type="button"
                        className="tv-btn tv-btn-secondary tv-btn-sm"
                        onClick={() => onShare(doc)}
                        title="Share document"
                      >
                        <Share2 size={13} />
                      </button>
                    )}
                    {onDelete && (
                      <button
                        type="button"
                        className="tv-btn tv-btn-danger tv-btn-sm"
                        onClick={() => onDelete(doc)}
                        title="Delete document"
                      >
                        <Trash2 size={13} />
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
  );
}

export default DocumentTable;
