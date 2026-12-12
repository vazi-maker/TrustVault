function MiniSparkline({ points = [], color = "#2563EB", height = 28 }) {
  const safePoints = points.length >= 2 ? points : [0, 0];
  const width = 92;
  const pad = 3;
  const maxVal = Math.max(1, ...safePoints);
  const minVal = Math.min(0, ...safePoints);
  const span = maxVal - minVal || 1;

  const coords = safePoints.map((val, idx) => {
    const x = pad + (idx / (safePoints.length - 1)) * (width - pad * 2);
    const y = height - pad - ((val - minVal) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const polylinePoints = coords.join(" ");
  const areaPoints = `${pad},${height - pad} ${polylinePoints} ${width - pad},${height - pad}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="tv-sparkline"
      aria-hidden="true"
    >
      <polygon points={areaPoints} fill={color} fillOpacity="0.12" />
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polylinePoints}
        className="tv-sparkline-path"
      />
    </svg>
  );
}

export default MiniSparkline;
