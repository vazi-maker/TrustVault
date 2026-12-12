import { Search, X } from "lucide-react";

function SearchBar({
  value,
  onChange,
  placeholder = "Search documents...",
  className = "",
}) {
  return (
    <div className={`tv-search-box ${className}`}>
      <Search size={15} className="tv-search-icon" />
      <input
        type="text"
        className="tv-search-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {value && (
        <button
          type="button"
          className="tv-search-clear"
          onClick={() => onChange("")}
          aria-label="Clear search"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

export default SearchBar;
