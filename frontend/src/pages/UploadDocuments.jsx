import { useRef, useState } from "react";
import axios from "axios";
import { CheckCircle2, ShieldCheck, UploadCloud, X, XCircle } from "lucide-react";
import FileTypeIcon from "../components/FileTypeIcon.jsx";
import { formatFileSize } from "../utils/fileTypes.js";

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXT_LABEL =
  "PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, CSV, PNG, JPG, JPEG, GIF, WEBP";

function UploadDocuments({ apiUrl, onUploadSuccess, onUnauthorized }) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState(null); // { type: 'success' | 'error', text }
  const inputRef = useRef(null);

  const handleFileSelection = (file) => {
    setStatus(null);
    setProgress(0);
    if (!file) return;

    if (file.size === 0) {
      setStatus({ type: "error", text: "Selected file is empty." });
      setSelectedFile(null);
      return;
    }

    if (file.size > MAX_BYTES) {
      setStatus({
        type: "error",
        text: "File size exceeds the 10 MB backend upload limit.",
      });
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile || isUploading) return;

    const token = localStorage.getItem("access_token");
    if (!token) {
      if (onUnauthorized) onUnauthorized();
      return;
    }

    const formData = new FormData();
    formData.append("file", selectedFile);

    setIsUploading(true);
    setProgress(0);
    setStatus(null);

    try {
      const response = await axios.post(`${apiUrl}/documents/upload`, formData, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        onUploadProgress: (evt) => {
          if (evt.total) {
            setProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        },
      });

      const data = response.data;
      setProgress(100);
      setStatus({
        type: "success",
        text: `Successfully uploaded "${data.filename}" (${formatFileSize(
          data.file_size
        )}).`,
      });
      setSelectedFile(null);
      if (inputRef.current) inputRef.current.value = "";
      if (onUploadSuccess) await onUploadSuccess(data);
    } catch (err) {
      if (err?.response?.status === 401 && onUnauthorized) {
        onUnauthorized();
        return;
      }
      const detail =
        err?.response?.data?.detail ||
        (err?.code === "ERR_NETWORK"
          ? "Cannot reach backend server for upload."
          : "Document upload failed.");
      setStatus({ type: "error", text: detail });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="tv-page-enter" style={{ maxWidth: "780px", margin: "0 auto" }}>
      <section className="tv-panel">
        <div className="tv-panel-header">
          <div>
            <h2 className="tv-panel-title">
              <UploadCloud size={20} color="#2563EB" />
              Upload Secure Document
            </h2>
            <p style={{ fontSize: "13px", color: "#8491A5", marginTop: "4px" }}>
              Files are validated by extension & magic bytes, assigned a UUID
              storage key, and logged to the SHA-256 audit chain.
            </p>
          </div>
          <span className="tv-badge blue">Max 10 MB</span>
        </div>

        <form onSubmit={handleUpload}>
          <div
            className={`tv-dropzone ${isDragOver ? "drag-over" : ""}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              const file = e.dataTransfer.files?.[0];
              handleFileSelection(file);
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
          >
            <input
              ref={inputRef}
              type="file"
              style={{ display: "none" }}
              onChange={(e) => handleFileSelection(e.target.files?.[0])}
            />
            <UploadCloud
              size={40}
              color="#2563EB"
              style={{ marginBottom: "10px" }}
            />
            <div style={{ fontSize: "15px", fontWeight: 700, color: "#172033" }}>
              Drag & drop your document here, or click to browse
            </div>
            <p style={{ fontSize: "12px", color: "#8491A5", marginTop: "8px" }}>
              Supported types: {ALLOWED_EXT_LABEL}
            </p>
            <button
              type="button"
              className="tv-btn tv-btn-secondary"
              style={{ marginTop: "14px" }}
              onClick={(e) => {
                e.stopPropagation();
                inputRef.current?.click();
              }}
            >
              Browse Files
            </button>
          </div>

          {selectedFile && (
            <div
              style={{
                marginTop: "18px",
                padding: "16px",
                borderRadius: "14px",
                background: "#F8FAFC",
                border: "1px solid #E2E8F0",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                  <FileTypeIcon filename={selectedFile.name} />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "14px",
                        fontWeight: 700,
                        wordBreak: "break-word",
                      }}
                    >
                      {selectedFile.name}
                    </div>
                    <div style={{ fontSize: "12px", color: "#8491A5" }}>
                      {formatFileSize(selectedFile.size)} •{" "}
                      {selectedFile.type || "Validated on upload"}
                    </div>
                  </div>
                </div>

                {!isUploading && (
                  <button
                    type="button"
                    className="tv-icon-btn"
                    style={{ width: "32px", height: "32px" }}
                    onClick={() => {
                      setSelectedFile(null);
                      if (inputRef.current) inputRef.current.value = "";
                    }}
                    aria-label="Remove selected file"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              {(isUploading || progress > 0) && (
                <div>
                  <div className="tv-progress-track">
                    <div
                      className="tv-progress-fill"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <div style={{ fontSize: "12px", color: "#475569", textAlign: "right" }}>
                    {progress}%
                  </div>
                </div>
              )}

              <div style={{ marginTop: "14px", display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="submit"
                  className="tv-btn tv-btn-primary"
                  disabled={isUploading}
                >
                  <ShieldCheck size={16} />
                  {isUploading ? "Uploading & Auditing..." : "Confirm Upload"}
                </button>
              </div>
            </div>
          )}
        </form>

        {status && (
          <div
            style={{
              marginTop: "18px",
              padding: "13px 16px",
              borderRadius: "12px",
              display: "flex",
              alignItems: "center",
              gap: "10px",
              fontSize: "13px",
              fontWeight: 600,
              background:
                status.type === "success"
                  ? "rgba(16, 185, 129, 0.12)"
                  : "rgba(239, 68, 68, 0.12)",
              color: status.type === "success" ? "#047857" : "#B91C1C",
            }}
            role="status"
          >
            {status.type === "success" ? (
              <CheckCircle2 size={18} />
            ) : (
              <XCircle size={18} />
            )}
            <span>{status.text}</span>
          </div>
        )}
      </section>
    </div>
  );
}

export default UploadDocuments;
