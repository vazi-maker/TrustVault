export function getFileExtension(filename = "") {
  if (!filename.includes(".")) return "";
  return filename.split(".").pop().toLowerCase();
}

export function getFileCategory(filename = "") {
  const ext = getFileExtension(filename);
  if (ext === "pdf") return "pdf";
  if (ext === "doc" || ext === "docx" || ext === "txt") return "doc";
  if (ext === "xls" || ext === "xlsx" || ext === "csv") return "xls";
  if (ext === "ppt" || ext === "pptx") return "ppt";
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return "img";
  return "other";
}

export function getFileTypeLabel(filename = "") {
  const ext = getFileExtension(filename);
  return ext ? ext.toUpperCase() : "FILE";
}

export function formatFileSize(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(Number(bytes))) {
    return "—";
  }
  const size = Number(bytes);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}
