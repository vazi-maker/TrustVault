import {
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Presentation,
} from "lucide-react";
import { getFileCategory } from "../utils/fileTypes.js";

function FileTypeIcon({ filename = "", size = 20 }) {
  const category = getFileCategory(filename);

  const renderIcon = () => {
    if (category === "pdf" || category === "doc") return <FileText size={size} />;
    if (category === "xls") return <FileSpreadsheet size={size} />;
    if (category === "ppt") return <Presentation size={size} />;
    if (category === "img") return <FileImage size={size} />;
    return <File size={size} />;
  };

  return <span className={`tv-file-icon-box ${category}`}>{renderIcon()}</span>;
}

export default FileTypeIcon;
