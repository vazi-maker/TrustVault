import { useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Clock,
  Download,
  Eye,
  FileCheck2,
  FileText,
  FolderLock,
  Lock,
  Share2,
  Shield,
  ShieldCheck,
  ShieldOff,
  UploadCloud,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import AnimatedNumber from "../components/AnimatedNumber.jsx";
import DocumentTypesDonut from "../components/DocumentTypesDonut.jsx";
import FileTypeIcon from "../components/FileTypeIcon.jsx";
import LoadingSkeleton from "../components/LoadingSkeleton.jsx";
import MiniSparkline from "../components/MiniSparkline.jsx";
import { getFileCategory } from "../utils/fileTypes.js";

function computePeriodStats(items, getDate, startMs, endMs, prevStartMs) {
  let current = 0;
  let previous = 0;
  items.forEach((item) => {
    const raw = getDate(item);
    if (!raw) return;
    const t = new Date(raw).getTime();
    if (t >= startMs && t <= endMs) current += 1;
    else if (t >= prevStartMs && t < startMs) previous += 1;
  });
  const pct =
    previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
  return { current, previous, pct };
}

function buildDailySeries(items, getDate, startMs, endMs, buckets = 7) {
  const span = Math.max(1, endMs - startMs);
  const series = new Array(buckets).fill(0);
  items.forEach((item) => {
    const raw = getDate(item);
    if (!raw) return;
    const t = new Date(raw).getTime();
    if (t < startMs || t > endMs) return;
    const idx = Math.min(
      buckets - 1,
      Math.max(0, Math.floor(((t - startMs) / span) * buckets))
    );
    series[idx] += 1;
  });
  return series;
}

function getGreetingPrefix() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good Morning";
  if (hour < 17) return "Good Afternoon";
  return "Good Evening";
}

function formatActionLabel(action) {
  if (action === "UPLOAD") return "Document Uploaded";
  if (action === "VIEW") return "Document Viewed";
  if (action === "SHARE") return "Document Shared";
  if (action === "REVOKE") return "Access Revoked";
  if (action === "DOWNLOAD") return "Document Downloaded";
  if (action === "DELETE") return "Document Deleted";
  if (action === "LOGIN") return "Session Authenticated";
  return action;
}

function getActionBadgeStyle(action) {
  if (action === "UPLOAD" || action === "LOGIN") {
    return { cls: "green", label: "Success" };
  }
  if (action === "VIEW" || action === "SHARE" || action === "DOWNLOAD") {
    return { cls: "blue", label: action === "VIEW" ? "Viewed" : action === "SHARE" ? "Shared" : "Downloaded" };
  }
  if (action === "REVOKE" || action === "DELETE") {
    return { cls: "red", label: "Revoked" };
  }
  return { cls: "amber", label: "Pending" };
}

function Dashboard({
  currentUser,
  uploadedDocuments = [],
  sharedDocuments = [],
  outgoingShares = [],
  auditLogs = [],
  notifications = [],
  isLoading = false,
  searchQuery = "",
  onNavigate,
}) {
  const [rangeMode, setRangeMode] = useState("7d"); // 7d | 30d | custom
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [dismissedSystemBar, setDismissedSystemBar] = useState(false);

  const query = searchQuery.trim().toLowerCase();

  // Compute exact time window for Overview & General Numbers
  const { startMs, endMs, prevStartMs, rangeLabel } = useMemo(() => {
    const now = new Date();
    const end = now.getTime();
    if (rangeMode === "30d") {
      const span = 30 * 24 * 60 * 60 * 1000;
      return {
        startMs: end - span,
        endMs: end,
        prevStartMs: end - span * 2,
        rangeLabel: "Last 30 Days",
      };
    }
    if (rangeMode === "custom" && customStart && customEnd) {
      const s = new Date(`${customStart}T00:00:00`).getTime();
      const e = new Date(`${customEnd}T23:59:59`).getTime();
      const span = Math.max(24 * 60 * 60 * 1000, e - s);
      return {
        startMs: s,
        endMs: e,
        prevStartMs: s - span,
        rangeLabel: `${customStart} → ${customEnd}`,
      };
    }
    const span = 7 * 24 * 60 * 60 * 1000;
    return {
      startMs: end - span,
      endMs: end,
      prevStartMs: end - span * 2,
      rangeLabel: "Last 7 Days",
    };
  }, [rangeMode, customStart, customEnd]);

  const allAccessibleDocs = useMemo(
    () => [
      ...uploadedDocuments.map((d) => ({
        ...d,
        _date: d.uploaded_at,
      })),
      ...sharedDocuments.map((d) => ({
        ...d,
        _date: d.shared_at,
      })),
    ],
    [uploadedDocuments, sharedDocuments]
  );

  // Real filtered collections for sparklines & historical % comparisons
  const docsInRange = computePeriodStats(
    allAccessibleDocs,
    (d) => d._date,
    startMs,
    endMs,
    prevStartMs
  );
  const sharedEvents = auditLogs.filter((l) => l.action === "SHARE");
  const viewEvents = auditLogs.filter((l) => l.action === "VIEW");
  const revokeEvents = auditLogs.filter((l) => l.action === "REVOKE");
  const downloadEvents = auditLogs.filter((l) => l.action === "DOWNLOAD");

  const sharedStats = computePeriodStats(
    sharedEvents,
    (l) => l.created_at,
    startMs,
    endMs,
    prevStartMs
  );
  const viewStats = computePeriodStats(
    viewEvents,
    (l) => l.created_at,
    startMs,
    endMs,
    prevStartMs
  );
  const revokeStats = computePeriodStats(
    revokeEvents,
    (l) => l.created_at,
    startMs,
    endMs,
    prevStartMs
  );
  const downloadStats = computePeriodStats(
    downloadEvents,
    (l) => l.created_at,
    startMs,
    endMs,
    prevStartMs
  );
  const auditStats = computePeriodStats(
    auditLogs,
    (l) => l.created_at,
    startMs,
    endMs,
    prevStartMs
  );

  // Distinct visible users derived strictly from backend responses
  const { totalUsersCount, activeUsersCount } = useMemo(() => {
    const allEmails = new Set();
    const activeWindowEmails = new Set();

    if (currentUser?.email) {
      allEmails.add(currentUser.email.toLowerCase());
      activeWindowEmails.add(currentUser.email.toLowerCase());
    }
    outgoingShares.forEach((s) => {
      if (s.recipient_email) allEmails.add(s.recipient_email.toLowerCase());
    });
    sharedDocuments.forEach((d) => {
      if (d.shared_by_email) allEmails.add(d.shared_by_email.toLowerCase());
    });
    auditLogs.forEach((l) => {
      if (l.actor_email) {
        const em = l.actor_email.toLowerCase();
        allEmails.add(em);
        const t = new Date(l.created_at).getTime();
        if (t >= startMs && t <= endMs) {
          activeWindowEmails.add(em);
        }
      }
      if (l.target_user_email) allEmails.add(l.target_user_email.toLowerCase());
    });

    return {
      totalUsersCount: allEmails.size,
      activeUsersCount: activeWindowEmails.size,
    };
  }, [
    currentUser,
    outgoingShares,
    sharedDocuments,
    auditLogs,
    startMs,
    endMs,
  ]);

  // Document Types breakdown (PDF, Word, Excel, Image)
  const docTypeRows = useMemo(() => {
    const pdfCount = allAccessibleDocs.filter(
      (d) => getFileCategory(d.filename) === "pdf"
    ).length;
    const wordCount = allAccessibleDocs.filter(
      (d) => getFileCategory(d.filename) === "doc"
    ).length;
    const excelCount = allAccessibleDocs.filter(
      (d) => getFileCategory(d.filename) === "xls"
    ).length;
    const imageCount = allAccessibleDocs.filter(
      (d) => getFileCategory(d.filename) === "img"
    ).length;
    const total = Math.max(1, allAccessibleDocs.length);

    return [
      {
        key: "pdf",
        sampleFile: "doc.pdf",
        label: "PDF Documents",
        count: pdfCount,
        pct: allAccessibleDocs.length
          ? Math.round((pdfCount / total) * 100)
          : 0,
        color: "#EF4444",
      },
      {
        key: "doc",
        sampleFile: "doc.docx",
        label: "Word Documents",
        count: wordCount,
        pct: allAccessibleDocs.length
          ? Math.round((wordCount / total) * 100)
          : 0,
        color: "#2563EB",
      },
      {
        key: "xls",
        sampleFile: "sheet.xlsx",
        label: "Excel Documents",
        count: excelCount,
        pct: allAccessibleDocs.length
          ? Math.round((excelCount / total) * 100)
          : 0,
        color: "#10B981",
      },
      {
        key: "img",
        sampleFile: "image.png",
        label: "Image Documents",
        count: imageCount,
        pct: allAccessibleDocs.length
          ? Math.round((imageCount / total) * 100)
          : 0,
        color: "#60A5FA",
      },
    ];
  }, [allAccessibleDocs]);

  // Recent Actions filtered by navbar search
  const recentActions = useMemo(() => {
    return auditLogs
      .filter((log) => {
        if (!query) return true;
        return (
          (log.action || "").toLowerCase().includes(query) ||
          (log.document_filename || "").toLowerCase().includes(query) ||
          (log.actor_name || "").toLowerCase().includes(query) ||
          (log.actor_email || "").toLowerCase().includes(query)
        );
      })
      .slice(0, 6);
  }, [auditLogs, query]);

  // Real system notification banner text (never fake counts)
  const latestSystemNotice = notifications[0]?.message;
  const systemBannerText = latestSystemNotice
    ? `System Update: ${latestSystemNotice}`
    : sharedDocuments.length > 0
      ? `System Update: ${sharedDocuments.length} ${
          sharedDocuments.length === 1 ? "document has" : "documents have"
        } been shared with you.`
      : null;

  // Overview 5 cards
  const overviewCards = [
    {
      title: "Total Documents",
      value: allAccessibleDocs.length,
      pct: docsInRange.pct,
      series: buildDailySeries(allAccessibleDocs, (d) => d._date, startMs, endMs),
      icon: FileText,
      tone: "blue",
      iconBg: "#2563EB",
      lineColor: "#2563EB",
    },
    {
      title: "Shared Documents",
      value: sharedDocuments.length + new Set(outgoingShares.map((s) => s.document_id)).size,
      pct: sharedStats.pct,
      series: buildDailySeries(sharedEvents, (l) => l.created_at, startMs, endMs),
      icon: Share2,
      tone: "sky",
      iconBg: "#0284C7",
      lineColor: "#0284C7",
    },
    {
      title: "Viewed Documents",
      value: viewStats.current,
      pct: viewStats.pct,
      series: buildDailySeries(viewEvents, (l) => l.created_at, startMs, endMs),
      icon: Eye,
      tone: "green",
      iconBg: "#10B981",
      lineColor: "#10B981",
    },
    {
      title: "Revoked Access",
      value: revokeStats.current,
      pct: revokeStats.pct,
      series: buildDailySeries(revokeEvents, (l) => l.created_at, startMs, endMs),
      icon: ShieldOff,
      tone: "red",
      iconBg: "#EF4444",
      lineColor: "#EF4444",
    },
    {
      // Backend has no pending share request queue; always reflects real value (0)
      title: "Pending Requests",
      value: 0,
      pct: null,
      series: [0, 0, 0, 0, 0, 0, 0],
      icon: Clock,
      tone: "amber",
      iconBg: "#F59E0B",
      lineColor: "#F59E0B",
    },
  ];

  // General Numbers 6 cards (3 col x 2 row)
  const generalCards = [
    {
      title: "Total Users",
      value: totalUsersCount,
      pct: null,
      series: [totalUsersCount, totalUsersCount],
      icon: Users,
      accent: "navy",
      color: "#0B1F46",
    },
    {
      title: "Active Users",
      value: activeUsersCount,
      pct: null,
      series: [activeUsersCount, activeUsersCount],
      icon: UserCheck,
      accent: "blue",
      color: "#2563EB",
    },
    {
      title: "Total Documents",
      value: allAccessibleDocs.length,
      pct: docsInRange.pct,
      series: buildDailySeries(allAccessibleDocs, (d) => d._date, startMs, endMs),
      icon: FolderLock,
      accent: "sky",
      color: "#0284C7",
    },
    {
      title: "Active Shares",
      value: outgoingShares.length,
      pct: sharedStats.pct,
      series: buildDailySeries(outgoingShares, (s) => s.created_at, startMs, endMs),
      icon: FileCheck2,
      accent: "green",
      color: "#10B981",
    },
    {
      title: "Download Events",
      value: downloadEvents.length,
      pct: downloadStats.pct,
      series: buildDailySeries(downloadEvents, (l) => l.created_at, startMs, endMs),
      icon: Download,
      accent: "amber",
      color: "#F59E0B",
    },
    {
      title: "Audit Events",
      value: auditLogs.length,
      pct: auditStats.pct,
      series: buildDailySeries(auditLogs, (l) => l.created_at, startMs, endMs),
      icon: Activity,
      accent: "red",
      color: "#EF4444",
    },
  ];

  if (isLoading && allAccessibleDocs.length === 0) {
    return (
      <div className="tv-page-enter">
        <LoadingSkeleton rows={4} variant="cards" />
      </div>
    );
  }

  return (
    <div className="tv-dash-layout tv-page-enter">
      {/* CENTER / MAIN COLUMN */}
      <div className="tv-dash-main">
        {/* 1. HERO BANNER */}
        <section className="tv-hero-banner tv-hero-animate">
          <div className="tv-hero-copy">
            <div className="tv-hero-greeting">
              {getGreetingPrefix()}, {currentUser?.name || "User"}
            </div>
            <h2 className="tv-hero-title">Your Documents Are Secure</h2>
            <p className="tv-hero-desc">
              TrustVault ensures your files are protected with advanced security
              and access control.
            </p>
            <button
              type="button"
              className="tv-hero-cta"
              onClick={() => onNavigate("upload")}
            >
              <UploadCloud size={16} />
              Upload Document
            </button>
          </div>

          <div className="tv-hero-art" aria-hidden="true">
            <div className="tv-hero-art-doc tv-float-reverse">
              <FileText size={22} />
            </div>
            <div className="tv-hero-art-shield tv-float-slow">
              <ShieldCheck size={42} />
            </div>
            <div className="tv-hero-art-lock tv-float-reverse">
              <Lock size={20} />
            </div>
          </div>
        </section>

        {/* 2. SYSTEM UPDATE NOTIFICATION BAR */}
        {!dismissedSystemBar && systemBannerText && (
          <div className="tv-system-bar" role="status">
            <div className="tv-system-bar-left">
              <Shield size={18} color="#2563EB" style={{ flexShrink: 0 }} />
              <span>{systemBannerText}</span>
            </div>
            <div className="tv-system-bar-actions">
              <button
                type="button"
                className="tv-btn tv-btn-primary tv-btn-sm"
                onClick={() => onNavigate("shared-with-me")}
              >
                View All
              </button>
              <button
                type="button"
                className="tv-btn tv-btn-secondary tv-btn-sm"
                onClick={() => setDismissedSystemBar(true)}
                aria-label="Dismiss notification"
              >
                <X size={14} /> Dismiss
              </button>
            </div>
          </div>
        )}

        {/* 3. OVERVIEW ANALYTICS (5 CARDS + DATE FILTER) */}
        <section className="tv-section-card tv-card-animate">
          <div className="tv-section-header">
            <div>
              <h3 className="tv-section-title">
                <BarChart3 size={18} color="#2563EB" />
                Overview
              </h3>
              <span style={{ fontSize: "12px", color: "#8491A5" }}>
                {rangeLabel}
              </span>
            </div>

            <div className="tv-filter-pills">
              <button
                type="button"
                className={`tv-filter-pill ${rangeMode === "7d" ? "active" : ""}`}
                onClick={() => setRangeMode("7d")}
              >
                7 Days
              </button>
              <button
                type="button"
                className={`tv-filter-pill ${rangeMode === "30d" ? "active" : ""}`}
                onClick={() => setRangeMode("30d")}
              >
                30 Days
              </button>
              <button
                type="button"
                className={`tv-filter-pill ${rangeMode === "custom" ? "active" : ""}`}
                onClick={() => setRangeMode("custom")}
              >
                Custom
              </button>

              {rangeMode === "custom" && (
                <>
                  <input
                    type="date"
                    className="tv-input"
                    style={{ padding: "5px 8px", fontSize: "12px" }}
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    aria-label="Custom start date"
                  />
                  <input
                    type="date"
                    className="tv-input"
                    style={{ padding: "5px 8px", fontSize: "12px" }}
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    aria-label="Custom end date"
                  />
                </>
              )}
            </div>
          </div>

          <div className="tv-overview-grid">
            {overviewCards.map((card, idx) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.title}
                  className={`tv-overview-card ${card.tone} tv-card-animate`}
                  style={{ animationDelay: `${idx * 45}ms` }}
                >
                  <div className="tv-overview-top">
                    <span
                      className="tv-overview-icon"
                      style={{ background: card.iconBg }}
                    >
                      <Icon size={18} />
                    </span>
                    {card.pct !== null && (
                      <span
                        className={`tv-delta-pill ${
                          card.pct >= 0 ? "up" : "down"
                        }`}
                      >
                        {card.pct >= 0 ? `+${card.pct}%` : `${card.pct}%`}
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="tv-overview-value">
                      <AnimatedNumber value={card.value} />
                    </div>
                    <div className="tv-overview-label">{card.title}</div>
                  </div>

                  <MiniSparkline
                    key={`${card.title}-${rangeMode}`}
                    points={card.series}
                    color={card.lineColor}
                    height={26}
                  />
                </div>
              );
            })}
          </div>
        </section>

        {/* 4. GENERAL NUMBERS (3x2 GRID) */}
        <section className="tv-section-card tv-card-animate">
          <div className="tv-section-header">
            <h3 className="tv-section-title">
              <Activity size={18} color="#2563EB" />
              General Numbers
            </h3>
            <span className="tv-badge blue">Live PostgreSQL Metrics</span>
          </div>

          <div className="tv-general-grid">
            {generalCards.map((card, idx) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.title}
                  className="tv-general-card tv-card-animate"
                  style={{ animationDelay: `${idx * 40}ms` }}
                >
                  <div className="tv-general-head">
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <span className={`tv-stat-icon ${card.accent}`} style={{ width: "36px", height: "36px", borderRadius: "10px" }}>
                        <Icon size={18} />
                      </span>
                      <span style={{ fontSize: "13px", fontWeight: 600, color: "#475569" }}>
                        {card.title}
                      </span>
                    </div>
                    {card.pct !== null && (
                      <span
                        className={`tv-delta-pill ${
                          card.pct >= 0 ? "up" : "down"
                        }`}
                      >
                        {card.pct >= 0 ? `+${card.pct}%` : `${card.pct}%`}
                      </span>
                    )}
                  </div>

                  <div className="tv-general-foot">
                    <div className="tv-overview-value" style={{ fontSize: "26px" }}>
                      <AnimatedNumber value={card.value} />
                    </div>
                    <MiniSparkline
                      key={`gen-${card.title}-${rangeMode}`}
                      points={card.series}
                      color={card.color}
                      height={28}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* RIGHT COLUMN: DOCUMENT TYPES & RECENT ACTIONS */}
      <aside className="tv-dash-rail">
        {/* 5. DOCUMENT TYPES */}
        <section className="tv-panel tv-card-animate">
          <div className="tv-panel-header">
            <h3 className="tv-panel-title">Document Types</h3>
            <button
              type="button"
              className="tv-dropdown-link"
              onClick={() => onNavigate("my-documents")}
            >
              View All
            </button>
          </div>

          <DocumentTypesDonut
            rows={docTypeRows}
            totalCount={allAccessibleDocs.length}
          />

          <div className="tv-doc-type-list">
            {docTypeRows.map((row) => (
              <div key={row.key} className="tv-doc-type-item">
                <div className="tv-doc-type-row">
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <FileTypeIcon filename={row.sampleFile} size={18} />
                    <div>
                      <div style={{ fontSize: "13px", fontWeight: 700, color: "#172033" }}>
                        {row.label}
                      </div>
                      <div style={{ fontSize: "11px", color: "#8491A5" }}>
                        {row.count} {row.count === 1 ? "document" : "documents"}
                      </div>
                    </div>
                  </div>
                  <span style={{ fontSize: "13px", fontWeight: 700, color: "#172033" }}>
                    {row.pct}%
                  </span>
                </div>

                <div className="tv-bar-track">
                  <div
                    className="tv-bar-fill"
                    style={{ width: `${row.pct}%`, background: row.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 6. RECENT ACTIONS */}
        <section className="tv-panel tv-card-animate">
          <div className="tv-panel-header">
            <h3 className="tv-panel-title">Recent Actions</h3>
            <button
              type="button"
              className="tv-dropdown-link"
              onClick={() => onNavigate("audit")}
            >
              View All
            </button>
          </div>

          {recentActions.length === 0 ? (
            <div className="tv-empty-state" style={{ padding: "24px 14px" }}>
              <p style={{ fontSize: "12px" }}>
                No recent audit actions available for your account yet.
              </p>
            </div>
          ) : (
            <div className="tv-activity-list">
              {recentActions.map((event, idx) => {
                const actorDisplay =
                  event.actor_name ||
                  event.actor_email ||
                  `User #${event.actor_user_id}`;
                const initials = actorDisplay
                  .split(/[\s@._-]+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p) => p[0].toUpperCase())
                  .join("");
                const status = getActionBadgeStyle(event.action);

                return (
                  <div
                    key={event.id}
                    className="tv-activity-item tv-rail-item-animate"
                    style={{ animationDelay: `${idx * 45}ms` }}
                  >
                    <div style={{ display: "flex", gap: "10px", minWidth: 0 }}>
                      <span className="tv-activity-avatar">{initials || "U"}</span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: "13px", fontWeight: 700, color: "#172033" }}>
                          {actorDisplay}
                        </div>
                        <div style={{ fontSize: "12px", color: "#475569" }}>
                          {formatActionLabel(event.action)}
                          {event.document_filename
                            ? ` • ${event.document_filename}`
                            : ""}
                        </div>
                        <div className="tv-activity-meta">
                          {new Date(event.created_at).toLocaleString()}
                        </div>
                      </div>
                    </div>

                    <span className={`tv-badge ${status.cls}`}>
                      {status.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}

export default Dashboard;
