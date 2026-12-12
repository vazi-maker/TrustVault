import { useState } from "react";
import AnimatedNumber from "./AnimatedNumber.jsx";

function DocumentTypesDonut({ rows = [], totalCount = 0 }) {
  const [hoveredKey, setHoveredKey] = useState(null);

  const size = 96;
  const strokeWidth = 12;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const activeRows = rows.filter((r) => r.count > 0);
  const segments = activeRows.reduce((acc, row) => {
    const prevOffset =
      acc.length > 0 ? acc[acc.length - 1].endFraction : 0;
    const fraction = totalCount > 0 ? row.count / totalCount : 0;
    acc.push({
      ...row,
      fraction,
      startFraction: prevOffset,
      endFraction: prevOffset + fraction,
    });
    return acc;
  }, []);

  const hoveredItem = segments.find((s) => s.key === hoveredKey) || null;

  return (
    <div className="tv-donut-wrap">
      <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="tv-donut-svg"
          aria-label="Document types distribution"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth={strokeWidth}
          />
          {segments.map((seg) => {
            const dashLength = seg.fraction * circumference;
            const dashOffset = -seg.startFraction * circumference;
            return (
              <circle
                key={seg.key}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${dashLength} ${circumference}`}
                strokeDashoffset={dashOffset}
                className="tv-donut-segment"
                onMouseEnter={() => setHoveredKey(seg.key)}
                onMouseLeave={() => setHoveredKey(null)}
              >
                <title>
                  {seg.label}: {seg.count} ({seg.pct}%)
                </title>
              </circle>
            );
          })}
        </svg>

        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
            textAlign: "center",
          }}
        >
          <strong style={{ fontSize: "16px", color: "#172033", lineHeight: 1.1 }}>
            <AnimatedNumber
              value={hoveredItem ? hoveredItem.count : totalCount}
            />
          </strong>
          <span style={{ fontSize: "10px", color: "#8491A5", fontWeight: 600 }}>
            {hoveredItem ? `${hoveredItem.pct}%` : "Total"}
          </span>
        </div>
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: "12px", fontWeight: 700, color: "#172033", marginBottom: "4px" }}>
          {hoveredItem ? hoveredItem.label : "Category Breakdown"}
        </div>
        <p style={{ fontSize: "11px", color: "#8491A5", lineHeight: 1.4 }}>
          {hoveredItem
            ? `${hoveredItem.count} file(s) • ${hoveredItem.pct}% of accessible vault`
            : totalCount > 0
              ? "Hover a ring segment to inspect exact category share."
              : "Upload documents to populate distribution."}
        </p>
      </div>
    </div>
  );
}

export default DocumentTypesDonut;
