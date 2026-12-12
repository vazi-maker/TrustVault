import { Download, Eye, Share2, Trash2 } from "lucide-react";
import { formatFileSize, getFileTypeLabel } from "../utils/fileTypes.js";
import FileTypeIcon from "./FileTypeIcon.jsx";

function DocumentCard({
  doc,
  ownerLabel,
  permissionBadge,
  onView,
  onDownload,
  onShare,
  onDelete,
  canView = true,
  canDownload = true,
}) {
  const filename = doc.filename || doc.original_filename || `Document #${doc.id}`;
  const dateRaw = doc.uploaded_at || doc.shared_at;

  return (
    <article className="tv-doc-card tv-card-animate">
      <div>
        <div className="tv-doc-card-top">
          <FileTypeIcon filename={filename} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="tv-doc-title">{filename}</div>
            <div className="tv-doc-sub">
              {getFileTypeLabel(filename)} • {formatFileSize(doc.file_size)}
            </div>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "6px",
            marginTop: "12px",
            alignItems: "center",
          }}
        >
          {permissionBadge}
          {typeof doc.active_share_count === "number" && (
            <span className="tv-badge slate">
              {doc.active_share_count} active{" "}
              {doc.active_share_count === 1 ? "share" : "shares"}
            </span>
          )}
        </div>

        <div className="tv-doc-sub" style={{ marginTop: "10px" }}>
          {ownerLabel && <div>Owner: {ownerLabel}</div>}
          {dateRaw && <div>Date: {new Date(dateRaw).toLocaleDateString()}</div>}
        </div>
      </div>

      <div className="tv-doc-actions">
        {canView && onView && (
          <button
            type="button"
            className="tv-btn tv-btn-primary tv-btn-sm"
            onClick={() => onView(doc)}
          >
            <Eye size={14} /> View
          </button>
        )}
        {canDownload && onDownload && (
          <button
            type="button"
            className="tv-btn tv-btn-secondary tv-btn-sm"
            onClick={() => onDownload(doc)}
          >
            <Download size={14} /> Download
          </button>
        )}
        {onShare && (
          <button
            type="button"
            className="tv-btn tv-btn-secondary tv-btn-sm"
            onClick={() => onShare(doc)}
          >
            <Share2 size={14} /> Share
          </button>
        )}
        {onDelete && (
          <button
            type="button"
            className="tv-btn tv-btn-danger tv-btn-sm"
            onClick={() => onDelete(doc)}
          >
            <Trash2 size={14} /> Delete
          </button>
        )}
      </div>
    </article>
  );
}

export default DocumentCard;
