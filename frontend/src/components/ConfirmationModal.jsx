import { AlertTriangle, X } from "lucide-react";

function ConfirmationModal({
  isOpen,
  title = "Confirm Action",
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger",
  isBusy = false,
  onConfirm,
  onCancel,
}) {
  if (!isOpen) return null;

  return (
    <div className="tv-modal-overlay" role="dialog" aria-modal="true">
      <div className="tv-modal">
        <div className="tv-modal-header">
          <h3 style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "17px" }}>
            <AlertTriangle
              size={20}
              color={variant === "danger" ? "#EF4444" : "#F59E0B"}
            />
            {title}
          </h3>
          <button
            type="button"
            className="tv-icon-btn"
            style={{ width: "32px", height: "32px" }}
            onClick={onCancel}
            disabled={isBusy}
            aria-label="Close dialog"
          >
            <X size={16} />
          </button>
        </div>

        <p style={{ fontSize: "14px", color: "#475569", lineHeight: 1.5 }}>
          {message}
        </p>

        <div className="tv-modal-actions">
          <button
            type="button"
            className="tv-btn tv-btn-secondary"
            onClick={onCancel}
            disabled={isBusy}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`tv-btn ${variant === "danger" ? "tv-btn-danger" : "tv-btn-primary"}`}
            style={
              variant === "danger"
                ? { background: "#EF4444", color: "#FFFFFF" }
                : undefined
            }
            onClick={onConfirm}
            disabled={isBusy}
          >
            {isBusy ? "Processing..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmationModal;
