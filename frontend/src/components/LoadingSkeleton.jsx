function LoadingSkeleton({ rows = 4, variant = "cards" }) {
  if (variant === "table") {
    return (
      <div className="tv-panel">
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="tv-skeleton"
            style={{ height: "42px", marginBottom: idx === rows - 1 ? 0 : "12px" }}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="tv-doc-grid">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="tv-doc-card">
          <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
            <div className="tv-skeleton" style={{ width: "44px", height: "44px" }} />
            <div style={{ flex: 1 }}>
              <div
                className="tv-skeleton"
                style={{ height: "14px", width: "75%", marginBottom: "8px" }}
              />
              <div className="tv-skeleton" style={{ height: "11px", width: "50%" }} />
            </div>
          </div>
          <div className="tv-skeleton" style={{ height: "34px", width: "100%" }} />
        </div>
      ))}
    </div>
  );
}

export default LoadingSkeleton;
