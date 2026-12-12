import { useState } from "react";
import { Share2, X } from "lucide-react";

function ShareModal({
  isOpen,
  documents = [],
  initialDocumentId = "",
  initialRecipientEmail = "",
  initialPermission = "view",
  isSubmitting = false,
  onSubmit,
  onClose,
}) {
  const [documentId, setDocumentId] = useState(
    initialDocumentId ? String(initialDocumentId) : ""
  );
  const [recipientEmail, setRecipientEmail] = useState(initialRecipientEmail);
  const [permission, setPermission] = useState(initialPermission);
  const [localError, setLocalError] = useState("");

  if (!isOpen) return null;

  const activeDocId = documentId || (initialDocumentId ? String(initialDocumentId) : "");

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setLocalError("");

    if (!activeDocId || !recipientEmail.trim()) {
      setLocalError("Please select a document and enter a recipient email.");
      return;
    }

    const ok = await onSubmit({
      documentId: Number(activeDocId),
      recipientEmail: recipientEmail.trim(),
      permission,
    });

    if (ok) {
      setRecipientEmail("");
      onClose();
    }
  };

  return (
    <div className="tv-modal-overlay" role="dialog" aria-modal="true">
      <div className="tv-modal">
        <div className="tv-modal-header">
          <h3 style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "17px" }}>
            <Share2 size={18} color="#2563EB" />
            Share Document Securely
          </h3>
          <button
            type="button"
            className="tv-icon-btn"
            style={{ width: "32px", height: "32px" }}
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close share dialog"
          >
            <X size={16} />
          </button>
        </div>

        <form
          onSubmit={handleFormSubmit}
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          <div>
            <label
              style={{
                display: "block",
                fontSize: "12px",
                fontWeight: 700,
                marginBottom: "6px",
              }}
            >
              Document
            </label>
            <select
              className="tv-select"
              style={{ width: "100%" }}
              value={activeDocId}
              onChange={(e) => setDocumentId(e.target.value)}
              required
            >
              <option value="">Choose a document</option>
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.filename}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              style={{
                display: "block",
                fontSize: "12px",
                fontWeight: 700,
                marginBottom: "6px",
              }}
            >
              Recipient Email
            </label>
            <input
              type="email"
              className="tv-input"
              style={{ width: "100%" }}
              placeholder="recipient@example.com"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              required
            />
          </div>

          <div>
            <label
              style={{
                display: "block",
                fontSize: "12px",
                fontWeight: 700,
                marginBottom: "6px",
              }}
            >
              Permission Level
            </label>
            <select
              className="tv-select"
              style={{ width: "100%" }}
              value={permission}
              onChange={(e) => setPermission(e.target.value)}
            >
              <option value="view">VIEW (View Only — No Download)</option>
              <option value="download">DOWNLOAD (View & Download)</option>
            </select>
          </div>

          {localError && (
            <p style={{ color: "#EF4444", fontSize: "13px" }}>{localError}</p>
          )}

          <div className="tv-modal-actions">
            <button
              type="button"
              className="tv-btn tv-btn-secondary"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="tv-btn tv-btn-primary"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Sharing..." : "Grant Access"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default ShareModal;
