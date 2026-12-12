function StatCard({
  label,
  value,
  description,
  icon: Icon,
  accent = "blue",
  delayMs = 0,
}) {
  return (
    <div
      className="tv-stat-card tv-card-animate"
      style={{ animationDelay: `${delayMs}ms` }}
    >
      <div>
        <div className="tv-stat-label">{label}</div>
        <div className="tv-stat-value">{value}</div>
        {description && <div className="tv-stat-desc">{description}</div>}
      </div>
      {Icon && (
        <div className={`tv-stat-icon ${accent}`}>
          <Icon size={22} />
        </div>
      )}
    </div>
  );
}

export default StatCard;
