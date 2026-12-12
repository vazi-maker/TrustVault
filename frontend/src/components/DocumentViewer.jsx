import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Download, FileWarning, Lock, ShieldAlert } from "lucide-react";
import FileTypeIcon from "./FileTypeIcon.jsx";

const MIME_BY_EXT = {
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
};

function DocumentViewer({
  doc,
  apiUrl,
  revokedReason = null,
  wsConnected = false,
  onBack,
  onDownload,
  onAccessRevoked,
  onUnauthorized,
}) {
  const docId = doc.id;
  const docFilename =
    doc.filename || doc.original_filename || `Document #${docId}`;

  const [blobUrl, setBlobUrl] = useState(null);
  const [textContent, setTextContent] = useState(null);
  const [viewerMode, setViewerMode] = useState("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [polledPermission, setPolledPermission] = useState(null);

  const blobUrlRef = useRef(null);
  const abortControllerRef = useRef(null);
  const prevWsConnectedRef = useRef(wsConnected);

  const isRevoked = Boolean(revokedReason) || viewerMode === "revoked";
  const displayMode = isRevoked ? "revoked" : viewerMode;
  const displayError = revokedReason || errorMessage;
  const effectivePermission = polledPermission || doc.permission || "view";

  const releaseExternalResources = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (revokedReason) {
      releaseExternalResources();
    }
  }, [revokedReason, releaseExternalResources]);

  useEffect(() => {
    if (!docId || revokedReason) return undefined;

    let active = true;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const loadDocument = async () => {
      const token = localStorage.getItem("access_token");
      if (!token) {
        if (onUnauthorized) onUnauthorized();
        return;
      }

      try {
        const response = await fetch(`${apiUrl}/documents/view/${docId}`, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!active) return;

        if (response.status === 401) {
          releaseExternalResources();
          setBlobUrl(null);
          setTextContent(null);
          if (onUnauthorized) onUnauthorized();
          return;
        }

        if (response.status === 403 || response.status === 404) {
          let detail =
            response.status === 403
              ? "Access revoked by the document owner."
              : "Document is no longer available.";
          try {
            const errJson = await response.json();
            if (errJson?.detail && response.status !== 403) {
              detail = errJson.detail;
            }
          } catch {
            // Keep clear default message
          }
          releaseExternalResources();
          setBlobUrl(null);
          setTextContent(null);
          setViewerMode("revoked");
          setErrorMessage(detail);
          if (onAccessRevoked) onAccessRevoked(docId, detail);
          return;
        }

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: Unable to load document.`);
        }

        const rawBlob = await response.blob();
        if (!active) return;

        const ext = docFilename.includes(".")
          ? docFilename.split(".").pop().toLowerCase()
          : "";

        const resolvedType =
          rawBlob.type && rawBlob.type !== "application/octet-stream"
            ? rawBlob.type
            : MIME_BY_EXT[ext] || "application/octet-stream";

        if (resolvedType.startsWith("text/")) {
          const text = await rawBlob.text();
          if (!active) return;
          setTextContent(text);
          setViewerMode("text");
          setErrorMessage("");
          return;
        }

        if (resolvedType === "application/pdf") {
          const pdfBlob = new Blob([rawBlob], { type: "application/pdf" });
          const nextUrl = URL.createObjectURL(pdfBlob);
          if (!active) {
            URL.revokeObjectURL(nextUrl);
            return;
          }
          if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
          blobUrlRef.current = nextUrl;
          setBlobUrl(nextUrl);
          setViewerMode("pdf");
          setErrorMessage("");
          return;
        }

        if (resolvedType.startsWith("image/")) {
          const imgBlob = new Blob([rawBlob], { type: resolvedType });
          const nextUrl = URL.createObjectURL(imgBlob);
          if (!active) {
            URL.revokeObjectURL(nextUrl);
            return;
          }
          if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
          blobUrlRef.current = nextUrl;
          setBlobUrl(nextUrl);
          setViewerMode("image");
          setErrorMessage("");
          return;
        }

        setViewerMode("unsupported");
        setErrorMessage("");
      } catch (err) {
        if (!active || err?.name === "AbortError") return;
        releaseExternalResources();
        setBlobUrl(null);
        setTextContent(null);
        setViewerMode("error");
        setErrorMessage(
          err instanceof TypeError
            ? "Unable to reach the backend server to load this document."
            : err.message || "Unable to display document."
        );
      }
    };

    void loadDocument();

    return () => {
      active = false;
      releaseExternalResources();
    };
  }, [
    docId,
    docFilename,
    apiUrl,
    revokedReason,
    releaseExternalResources,
    onAccessRevoked,
    onUnauthorized,
  ]);

  const verifyActiveAccess = useCallback(async () => {
    if (!docId || isRevoked) return;
    const token = localStorage.getItem("access_token");
    if (!token) return;

    try {
      const response = await fetch(
        `${apiUrl}/documents/access-check/${docId}`,
        {
          method: "GET",
          cache: "no-store",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (response.status === 401) {
        releaseExternalResources();
        setBlobUrl(null);
        setTextContent(null);
        if (onUnauthorized) onUnauthorized();
        return;
      }

      if (response.status === 403 || response.status === 404) {
        const msg = "Access revoked by the document owner.";
        releaseExternalResources();
        setBlobUrl(null);
        setTextContent(null);
        setViewerMode("revoked");
        setErrorMessage(msg);
        if (onAccessRevoked) onAccessRevoked(docId, msg);
        return;
      }

      if (response.ok) {
        const data = await response.json();
        if (data?.permission) {
          setPolledPermission(data.permission);
        }
      }
    } catch {
      // Transient network issues handled on next poll or WS reconnect
    }
  }, [
    docId,
    apiUrl,
    isRevoked,
    releaseExternalResources,
    onAccessRevoked,
    onUnauthorized,
  ]);

  useEffect(() => {
    if (!docId || isRevoked) return undefined;

    const intervalMs = wsConnected ? 15000 : 4000;
    const timer = setInterval(() => {
      void verifyActiveAccess();
    }, intervalMs);

    return () => clearInterval(timer);
  }, [docId, isRevoked, wsConnected, verifyActiveAccess]);

  useEffect(() => {
    const wasConnected = prevWsConnectedRef.current;
    prevWsConnectedRef.current = wsConnected;
    if (!wasConnected && wsConnected && docId) {
      void verifyActiveAccess();
    }
  }, [wsConnected, docId, verifyActiveAccess]);

  const handleBackClick = () => {
    releaseExternalResources();
    setBlobUrl(null);
    setTextContent(null);
    onBack();
  };

  const canDownload =
    effectivePermission === "download" || effectivePermission === "owner";

  return (
    <section
      className="tv-viewer-card tv-page-enter"
      aria-label="Document Viewer"
    >
      <div className="tv-viewer-header">
        <button
          type="button"
          className="tv-btn tv-btn-secondary"
          onClick={handleBackClick}
        >
          <ArrowLeft size={16} /> Back to Documents
        </button>

        <div style={{ flex: "1 1 260px", display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
          <FileTypeIcon filename={docFilename} />
          <div style={{ minWidth: 0 }}>
            <h2
              style={{
                fontSize: "17px",
                fontWeight: 700,
                color: "#172033",
                wordBreak: "break-word",
              }}
            >
              {docFilename}
            </h2>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", marginTop: "4px", fontSize: "12px", color: "#8491A5" }}>
              <span
                className={`tv-badge ${
                  effectivePermission === "download" || effectivePermission === "owner"
                    ? "green"
                    : "blue"
                }`}
              >
                {effectivePermission === "owner"
                  ? "Owner"
                  : effectivePermission === "download"
                    ? "Download Allowed"
                    : "View Only"}
              </span>
              {doc.shared_by && <span>Owner: {doc.shared_by}</span>}
              <span
                className={`tv-badge ${wsConnected ? "green" : "amber"}`}
              >
                {wsConnected ? "Live Protection Active" : "Fallback Sync Active"}
              </span>
            </div>
          </div>
        </div>

        {canDownload && displayMode !== "revoked" && onDownload && (
          <button
            type="button"
            className="tv-btn tv-btn-primary"
            onClick={() => onDownload(doc)}
          >
            <Download size={16} /> Download
          </button>
        )}
      </div>

      {displayMode === "loading" && (
        <div style={{ padding: "48px 24px", textAlign: "center", color: "#8491A5" }}>
          <div className="tv-skeleton" style={{ height: "16px", width: "220px", margin: "0 auto 12px" }} />
          <p style={{ fontSize: "14px" }}>Loading encrypted session stream...</p>
        </div>
      )}

      {displayMode === "revoked" && (
        <div className="tv-viewer-revoked" role="alert">
          <ShieldAlert size={42} color="#EF4444" />
          <h3 style={{ fontSize: "19px", fontWeight: 700 }}>Access Revoked</h3>
          <p style={{ fontSize: "14px" }}>
            {displayError || "Access revoked by the document owner."}
          </p>
          <button
            type="button"
            className="tv-btn tv-btn-primary"
            onClick={handleBackClick}
          >
            Return to Shared With Me
          </button>
        </div>
      )}

      {displayMode === "error" && (
        <div className="tv-viewer-error" role="alert">
          <FileWarning size={38} color="#F59E0B" />
          <h3 style={{ fontSize: "18px", fontWeight: 700 }}>Unable to Open Document</h3>
          <p style={{ fontSize: "14px" }}>{displayError}</p>
          <button
            type="button"
            className="tv-btn tv-btn-secondary"
            onClick={handleBackClick}
          >
            Back
          </button>
        </div>
      )}

      {displayMode === "unsupported" && (
        <div className="tv-empty-state">
          <Lock size={34} color="#2563EB" />
          <p style={{ fontSize: "14px", color: "#172033", fontWeight: 600 }}>
            Inline browser preview is not supported for this document format.
          </p>
          <p style={{ fontSize: "13px" }}>
            {canDownload
              ? "Use the Download button above to save and open it locally."
              : "You currently have VIEW-only permission."}
          </p>
        </div>
      )}

      {displayMode === "pdf" && blobUrl && (
        <iframe
          src={
            effectivePermission === "view"
              ? `${blobUrl}#toolbar=0&navpanes=0`
              : blobUrl
          }
          title={docFilename}
          className="tv-viewer-frame"
        />
      )}

      {displayMode === "image" && blobUrl && (
        <div className="tv-viewer-image-wrap">
          <img
            src={blobUrl}
            alt={docFilename}
            className="tv-viewer-image"
          />
        </div>
      )}

      {displayMode === "text" && textContent !== null && (
        <pre className="tv-viewer-text">{textContent}</pre>
      )}
    </section>
  );
}

export default DocumentViewer;
