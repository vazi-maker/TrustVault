import { useMemo, useState } from "react";
import { FolderLock, LayoutGrid, List, UploadCloud } from "lucide-react";
import ConfirmationModal from "../components/ConfirmationModal.jsx";
import DocumentCard from "../components/DocumentCard.jsx";
import DocumentTable from "../components/DocumentTable.jsx";
import LoadingSkeleton from "../components/LoadingSkeleton.jsx";
import SearchBar from "../components/SearchBar.jsx";
import { getFileCategory } from "../utils/fileTypes.js";

function MyDocuments({
  documents = [],
  currentUser,
  isLoading = false,
  searchQuery = "",
  defaultViewMode = "grid",
  onViewDocument,
  onDownloadDocument,
  onOpenShareModal,
  onDeleteDocument,
  onGoUpload,
}) {
  const [viewMode, setViewMode] = useState(defaultViewMode);
  const [localSearch, setLocalSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [sortBy, setSortBy] = useState("date-desc");
  const [docToDelete, setDocToDelete] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const effectiveQuery = (localSearch || searchQuery).trim().toLowerCase();

  const filteredDocs = useMemo(() => {
    return documents
      .filter((doc) => {
        const name = (doc.filename || "").toLowerCase();
        if (effectiveQuery && !name.includes(effectiveQuery)) return false;
        if (typeFilter !== "all" && getFileCategory(doc.filename) !== typeFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "name-asc") {
          return (a.filename || "").localeCompare(b.filename || "");
        }
        if (sortBy === "name-desc") {
          return (b.filename || "").localeCompare(a.filename || "");
        }
        if (sortBy === "size-desc") {
          return Number(b.file_size || 0) - Number(a.file_size || 0);
        }
        if (sortBy === "size-asc") {
          return Number(a.file_size || 0) - Number(b.file_size || 0);
        }
        if (sortBy === "date-asc") {
          return new Date(a.uploaded_at || 0) - new Date(b.uploaded_at || 0);
        }
        return new Date(b.uploaded_at || 0) - new Date(a.uploaded_at || 0);
      });
  }, [documents, effectiveQuery, typeFilter, sortBy]);

  const confirmDelete = async () => {
    if (!docToDelete) return;
    setIsDeleting(true);
    try {
      await onDeleteDocument(docToDelete);
      setDocToDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="tv-page-enter">
      <div className="tv-toolbar">
        <div className="tv-toolbar-controls">
          <SearchBar
            value={localSearch}
            onChange={setLocalSearch}
            placeholder="Filter my documents..."
          />

          <select
            className="tv-select"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by file type"
          >
            <option value="all">All File Types</option>
            <option value="pdf">PDF</option>
            <option value="doc">Word / Text</option>
            <option value="xls">Spreadsheets</option>
            <option value="ppt">Presentations</option>
            <option value="img">Images</option>
            <option value="other">Other</option>
          </select>

          <select
            className="tv-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort documents"
          >
            <option value="date-desc">Newest First</option>
            <option value="date-asc">Oldest First</option>
            <option value="name-asc">Name (A–Z)</option>
            <option value="name-desc">Name (Z–A)</option>
            <option value="size-desc">Largest First</option>
            <option value="size-asc">Smallest First</option>
          </select>
        </div>

        <div className="tv-toolbar-controls">
          <div className="tv-view-toggle" role="group" aria-label="View mode">
            <button
              type="button"
              className={viewMode === "grid" ? "active" : ""}
              onClick={() => setViewMode("grid")}
              title="Grid view"
            >
              <LayoutGrid size={16} />
            </button>
            <button
              type="button"
              className={viewMode === "list" ? "active" : ""}
              onClick={() => setViewMode("list")}
              title="List view"
            >
              <List size={16} />
            </button>
          </div>

          <button
            type="button"
            className="tv-btn tv-btn-primary"
            onClick={onGoUpload}
          >
            <UploadCloud size={16} /> Upload Document
          </button>
        </div>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={4} variant={viewMode === "list" ? "table" : "cards"} />
      ) : filteredDocs.length === 0 ? (
        <div className="tv-empty-state">
          <FolderLock size={38} color="#2563EB" />
          <h3 style={{ color: "#172033", fontSize: "16px" }}>
            {documents.length === 0
              ? "No documents uploaded yet"
              : "No matching documents"}
          </h3>
          <p style={{ fontSize: "13px" }}>
            {documents.length === 0
              ? "Upload your first encrypted file to manage and share it securely."
              : "Try clearing your search or file type filter."}
          </p>
          {documents.length === 0 && (
            <button
              type="button"
              className="tv-btn tv-btn-primary"
              onClick={onGoUpload}
            >
              <UploadCloud size={15} /> Upload Document
            </button>
          )}
        </div>
      ) : viewMode === "grid" ? (
        <div key="grid" className="tv-doc-grid tv-page-enter">
          {filteredDocs.map((doc) => (
            <DocumentCard
              key={doc.id}
              doc={doc}
              ownerLabel={currentUser?.name || "You"}
              permissionBadge={<span className="tv-badge green">Owner</span>}
              onView={(d) => onViewDocument(d, "owner")}
              onDownload={onDownloadDocument}
              onShare={(d) => onOpenShareModal(d.id)}
              onDelete={(d) => setDocToDelete(d)}
            />
          ))}
        </div>
      ) : (
        <div key="list" className="tv-page-enter">
          <DocumentTable
            documents={filteredDocs}
            ownerResolver={() => currentUser?.name || "You"}
            showSharesColumn
            onView={(d) => onViewDocument(d, "owner")}
            onDownload={onDownloadDocument}
            onShare={(d) => onOpenShareModal(d.id)}
            onDelete={(d) => setDocToDelete(d)}
          />
        </div>
      )}

      <ConfirmationModal
        isOpen={Boolean(docToDelete)}
        title="Delete Document"
        message={`Delete "${docToDelete?.filename}"? Active shares will be revoked immediately and the stored file will be removed.`}
        confirmLabel="Delete Permanently"
        isBusy={isDeleting}
        onConfirm={confirmDelete}
        onCancel={() => setDocToDelete(null)}
      />
    </div>
  );
}

export default MyDocuments;
