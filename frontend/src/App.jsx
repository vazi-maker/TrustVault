import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Lock, Mail, ShieldCheck, User, X } from "lucide-react";

import "./App.css";
import DocumentViewer from "./components/DocumentViewer.jsx";
import Navbar from "./components/Navbar.jsx";
import ShareModal from "./components/ShareModal.jsx";
import Sidebar from "./components/Sidebar.jsx";
import AuditTrail from "./pages/AuditTrail.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import MyDocuments from "./pages/MyDocuments.jsx";
import PermissionsAccess from "./pages/PermissionsAccess.jsx";
import Settings from "./pages/Settings.jsx";
import SharedByMe from "./pages/SharedByMe.jsx";
import SharedWithMe from "./pages/SharedWithMe.jsx";
import UploadDocuments from "./pages/UploadDocuments.jsx";
import UserManagement from "./pages/UserManagement.jsx";

const PAGE_TITLES = {
  dashboard: "Dashboard",
  "my-documents": "My Documents",
  upload: "Upload Documents",
  "shared-with-me": "Shared With Me",
  "shared-by-me": "Shared By Me",
  permissions: "Permissions & Access",
  audit: "Audit Trail",
  users: "User Management",
  settings: "Settings",
};

function App() {
  // ==========================================
  // AUTHENTICATION STATES
  // ==========================================
  const [isLogin, setIsLogin] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);

  // ==========================================
  // NAVIGATION & UI PREFERENCES
  // ==========================================
  const [activePage, setActivePage] = useState("dashboard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("tv_sidebar_collapsed") === "true",
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [defaultViewMode, setDefaultViewMode] = useState(
    () => localStorage.getItem("tv_default_view") || "grid",
  );
  const [searchQuery, setSearchQuery] = useState("");

  // ==========================================
  // DATA STATES (REAL BACKEND API DATA)
  // ==========================================
  const [uploadedDocuments, setUploadedDocuments] = useState([]);
  const [sharedDocuments, setSharedDocuments] = useState([]);
  const [outgoingShares, setOutgoingShares] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditForbidden, setAuditForbidden] = useState(false);
  const [auditVerification, setAuditVerification] = useState(null);
  const [isVerifyingAudit, setIsVerifyingAudit] = useState(false);
  const [isLoadingDocs, setIsLoadingDocs] = useState(false);
  const [revokedSessionDocs, setRevokedSessionDocs] = useState([]);

  // ==========================================
  // VIEWER, SHARING MODAL & REAL-TIME STATES
  // ==========================================
  const [activeDocument, setActiveDocument] = useState(null);
  const [revokedViewerNotice, setRevokedViewerNotice] = useState(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [shareModalState, setShareModalState] = useState({
    open: false,
    documentId: "",
    recipientEmail: "",
    permission: "view",
  });
  const [isSharing, setIsSharing] = useState(false);

  // ==========================================
  // NOTIFICATIONS & TOASTS
  // ==========================================
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState([]);

  const activeDocumentRef = useRef(null);
  useEffect(() => {
    activeDocumentRef.current = activeDocument;
  }, [activeDocument]);

  const sharedDocumentsRef = useRef([]);
  useEffect(() => {
    sharedDocumentsRef.current = sharedDocuments;
  }, [sharedDocuments]);

  const API_URL = (
    import.meta.env.VITE_API_URL || "https://trustvault-4-opt8.onrender.com"
  ).replace(/\/+$/, "");

  const pushAlert = useCallback((text, type = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const entry = { id, message: text, type, timestamp: Date.now() };
    setNotifications((prev) => [entry, ...prev].slice(0, 20));
    setUnreadCount((prev) => prev + 1);
    setToasts((prev) => [...prev, entry].slice(-3));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const clearDocQueryParam = useCallback(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("doc")) {
      url.searchParams.delete("doc");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  }, []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem("access_token");
    setIsAuthenticated(false);
    setCurrentUser(null);
    setUploadedDocuments([]);
    setSharedDocuments([]);
    setOutgoingShares([]);
    setAuditLogs([]);
    setAuditForbidden(false);
    setAuditVerification(null);
    setRevokedSessionDocs([]);
    setActiveDocument(null);
    setRevokedViewerNotice(null);
    setWsConnected(false);
    setNotifications([]);
    setUnreadCount(0);
    setToasts([]);
    setActivePage("dashboard");
    setSearchQuery("");
    clearDocQueryParam();
    setMessage("Logged out successfully.");
    setEmail("");
    setPassword("");
  }, [clearDocQueryParam]);

  // ==========================================
  // CHECK EXISTING LOGIN ON MOUNT
  // ==========================================
  useEffect(() => {
    const checkLogin = async () => {
      const token = localStorage.getItem("access_token");
      if (!token) return;

      try {
        const response = await fetch(`${API_URL}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (response.ok) {
          const profile = await response.json();
          setCurrentUser(profile);
          setIsAuthenticated(true);
        } else {
          localStorage.removeItem("access_token");
        }
      } catch (error) {
        console.error("Session check failed:", error);
      }
    };

    void checkLogin();
  }, [API_URL]);

  // ==========================================
  // LOGIN AND REGISTRATION
  // ==========================================
  const formatApiError = (data, status, fallback) => {
    if (data && typeof data.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
    if (data && Array.isArray(data.detail) && data.detail.length > 0) {
      return data.detail.map((item) => item?.msg || "Invalid input").join("; ");
    }
    if (status === 401) return "Invalid email or password.";
    if (status === 503) {
      return "Database service is temporarily unavailable. Please try again.";
    }
    if (status >= 500)
      return "Server error occurred while processing your request.";
    return fallback;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password || (!isLogin && !name.trim())) {
      setMessage("Please fill in all required fields.");
      return;
    }

    setMessage("");
    setLoading(true);

    try {
      const endpoint = isLogin ? "/auth/login" : "/auth/register";
      const payload = isLogin
        ? { email: trimmedEmail, password }
        : { name: name.trim(), email: trimmedEmail, password };

      const response = await fetch(`${API_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      if (!response.ok) {
        throw new Error(
          formatApiError(data, response.status, "Authentication failed."),
        );
      }

      if (isLogin) {
        if (!data?.access_token) {
          throw new Error("Authentication token missing from server response.");
        }
        localStorage.setItem("access_token", data.access_token);

        const profileResponse = await fetch(`${API_URL}/auth/me`, {
          headers: { Authorization: `Bearer ${data.access_token}` },
        });
        if (!profileResponse.ok) {
          localStorage.removeItem("access_token");
          throw new Error("Could not retrieve user profile.");
        }

        const profile = await profileResponse.json();
        setCurrentUser(profile);
        setIsAuthenticated(true);
        setMessage("");
      } else {
        setMessage("Account created successfully! Please login.");
        setIsLogin(true);
        setName("");
        setPassword("");
      }
    } catch (error) {
      if (error instanceof TypeError) {
        setMessage(
          `Cannot reach TrustVault backend (${API_URL}). Verify FastAPI is running and CORS allows ${window.location.origin}.`,
        );
      } else {
        setMessage(error.message || "Authentication failed.");
      }
    } finally {
      setLoading(false);
    }
  };

  // ==========================================
  // BACKEND DATA FETCHERS
  // ==========================================
  const fetchOutgoingSharesForDocs = useCallback(
    async (docsList, token) => {
      if (!docsList.length) {
        setOutgoingShares([]);
        return;
      }

      const docsWithShares = docsList.filter(
        (d) => (d.active_share_count ?? 1) > 0,
      );
      if (!docsWithShares.length) {
        setOutgoingShares([]);
        return;
      }

      const results = await Promise.all(
        docsWithShares.map(async (doc) => {
          try {
            const res = await fetch(`${API_URL}/documents/${doc.id}/shares`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (!res.ok) return [];
            const items = await res.json();
            return items.map((s) => ({
              ...s,
              document_filename: doc.filename,
            }));
          } catch {
            return [];
          }
        }),
      );

      setOutgoingShares(results.flat());
    },
    [API_URL],
  );

  const fetchMyDocuments = useCallback(async () => {
    const token = localStorage.getItem("access_token");
    if (!token) return [];

    try {
      const response = await fetch(`${API_URL}/documents/my`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.status === 401) {
        handleLogout();
        return [];
      }
      if (!response.ok) throw new Error("Failed to fetch documents");
      const data = await response.json();
      setUploadedDocuments(data);
      await fetchOutgoingSharesForDocs(data, token);
      return data;
    } catch (error) {
      console.error("Error fetching documents:", error);
      return [];
    }
  }, [API_URL, handleLogout, fetchOutgoingSharesForDocs]);

  const fetchSharedDocuments = useCallback(async () => {
    const token = localStorage.getItem("access_token");
    if (!token) return [];

    try {
      const response = await fetch(`${API_URL}/documents/shared-with-me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.status === 401) {
        handleLogout();
        return [];
      }
      if (!response.ok) throw new Error("Failed to fetch shared documents");
      const data = await response.json();
      setSharedDocuments(data);
      return data;
    } catch (error) {
      console.error("Error fetching shared documents:", error);
      return [];
    }
  }, [API_URL, handleLogout]);

  const fetchAuditLogs = useCallback(async () => {
    const token = localStorage.getItem("access_token");
    if (!token) return;

    try {
      const response = await fetch(`${API_URL}/audit/logs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.status === 401) {
        handleLogout();
        return;
      }
      if (response.status === 403) {
        setAuditForbidden(true);
        setAuditLogs([]);
        return;
      }
      if (response.ok) {
        setAuditForbidden(false);
        setAuditLogs(await response.json());
      }
    } catch (error) {
      console.error("Error fetching audit logs:", error);
    }
  }, [API_URL, handleLogout]);

  const verifyAuditChain = useCallback(async () => {
    const token = localStorage.getItem("access_token");
    if (!token) return;

    setIsVerifyingAudit(true);
    const endpoint =
      currentUser?.role === "admin" ? "/audit/verify" : "/audit/status";

    try {
      const response = await fetch(`${API_URL}${endpoint}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.status === 401) {
        handleLogout();
        return;
      }
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.detail || "Audit verification failed");
      }
      const result = await response.json();
      setAuditVerification(result);
      pushAlert(
        result.valid
          ? `Audit chain verified (${result.total_records} records).`
          : "Audit chain tampering detected!",
        result.valid ? "success" : "danger",
      );
    } catch (error) {
      pushAlert(error.message || "Audit verification failed.", "danger");
    } finally {
      setIsVerifyingAudit(false);
    }
  }, [API_URL, currentUser?.role, handleLogout, pushAlert]);

  const refreshAllData = useCallback(async () => {
    await Promise.all([
      fetchMyDocuments(),
      fetchSharedDocuments(),
      fetchAuditLogs(),
    ]);
  }, [fetchMyDocuments, fetchSharedDocuments, fetchAuditLogs]);

  // Initial load after authentication
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let active = true;
    const token = localStorage.getItem("access_token");
    if (!token) return undefined;

    const loadDashboard = async () => {
      setIsLoadingDocs(true);
      try {
        const [myRes, sharedRes, auditRes] = await Promise.all([
          fetch(`${API_URL}/documents/my`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch(`${API_URL}/documents/shared-with-me`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch(`${API_URL}/audit/logs`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);
        if (!active) return;

        if (myRes.status === 401 || sharedRes.status === 401) {
          handleLogout();
          return;
        }

        const myList = myRes.ok ? await myRes.json() : [];
        const sharedList = sharedRes.ok ? await sharedRes.json() : [];
        setUploadedDocuments(myList);
        setSharedDocuments(sharedList);
        await fetchOutgoingSharesForDocs(myList, token);

        if (auditRes.status === 403) {
          setAuditForbidden(true);
          setAuditLogs([]);
        } else if (auditRes.ok) {
          setAuditForbidden(false);
          setAuditLogs(await auditRes.json());
        }

        const docParam = new URLSearchParams(window.location.search).get("doc");
        if (docParam && !activeDocumentRef.current) {
          const requestedId = Number(docParam);
          if (Number.isInteger(requestedId) && requestedId > 0) {
            const ownedMatch = myList.find((d) => Number(d.id) === requestedId);
            const sharedMatch = sharedList.find(
              (d) => Number(d.id) === requestedId,
            );
            if (ownedMatch) {
              setActiveDocument({ ...ownedMatch, permission: "owner" });
            } else if (sharedMatch) {
              setActiveDocument(sharedMatch);
            } else {
              setActiveDocument({
                id: requestedId,
                filename: `Document #${requestedId}`,
                permission: "view",
              });
            }
          }
        }
      } catch (error) {
        console.error("Error loading dashboard:", error);
      } finally {
        if (active) setIsLoadingDocs(false);
      }
    };

    void loadDashboard();
    return () => {
      active = false;
    };
  }, [API_URL, isAuthenticated, handleLogout, fetchOutgoingSharesForDocs]);

  // ==========================================
  // AUTHENTICATED WEBSOCKET (/ws) FOR REAL-TIME REVOCATION
  // ==========================================
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const token = localStorage.getItem("access_token");
    if (!token) return undefined;

    let cancelled = false;
    let socket = null;
    let reconnectTimer = null;
    let pingTimer = null;
    let reconnectDelay = 1000;

    const getWebSocketUrl = () => {
      if (API_URL.startsWith("https://")) {
        return `${API_URL.replace(/^https:\/\//, "wss://")}/ws`;
      }
      if (API_URL.startsWith("http://")) {
        return `${API_URL.replace(/^http:\/\//, "ws://")}/ws`;
      }
      const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
      return `${wsProto}//${window.location.host}${API_URL}/ws`;
    };

    const scheduleReconnect = () => {
      if (cancelled || reconnectTimer) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        reconnectDelay = Math.min(reconnectDelay * 2, 5000);
        connect();
      }, reconnectDelay);
    };

    const connect = () => {
      if (cancelled) return;
      try {
        socket = new WebSocket(getWebSocketUrl());
      } catch {
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        if (cancelled) {
          socket.close();
          return;
        }
        const latestToken = localStorage.getItem("access_token");
        if (!latestToken) {
          socket.close();
          return;
        }
        socket.send(JSON.stringify({ type: "AUTH", token: latestToken }));
        pingTimer = setInterval(() => {
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "PING" }));
          }
        }, 25000);
      };

      socket.onmessage = (event) => {
        if (cancelled) return;
        let payload = null;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }

        if (payload?.type === "AUTH_OK") {
          setWsConnected(true);
          reconnectDelay = 1000;
          void fetchSharedDocuments();
          return;
        }

        if (payload?.type === "DOCUMENT_ACCESS_REVOKED") {
          const revokedId = Number(payload.document_id);
          const reason =
            payload.reason || "Access revoked by the document owner.";
          const knownDoc = sharedDocumentsRef.current.find(
            (d) => Number(d.id) === revokedId,
          );

          setSharedDocuments((prev) =>
            prev.filter((item) => Number(item.id) !== revokedId),
          );
          setRevokedSessionDocs((prev) => {
            const filtered = prev.filter(
              (item) => Number(item.id) !== revokedId,
            );
            return [
              {
                id: revokedId,
                filename: knownDoc?.filename || `Document #${revokedId}`,
                reason,
              },
              ...filtered,
            ];
          });

          pushAlert(
            `Access revoked for "${knownDoc?.filename || `Document #${revokedId}`}".`,
            "danger",
          );

          if (
            activeDocumentRef.current &&
            Number(activeDocumentRef.current.id) === revokedId
          ) {
            setRevokedViewerNotice({ documentId: revokedId, reason });
          }

          void fetchSharedDocuments();
          return;
        }

        if (payload?.type === "DOCUMENT_SHARE_UPDATED") {
          const updatedId = Number(payload.document_id);
          void fetchSharedDocuments();
          setRevokedSessionDocs((prev) =>
            prev.filter((item) => Number(item.id) !== updatedId),
          );
          if (
            activeDocumentRef.current &&
            Number(activeDocumentRef.current.id) === updatedId &&
            payload.permission
          ) {
            setActiveDocument((prev) =>
              prev && Number(prev.id) === updatedId
                ? { ...prev, permission: payload.permission }
                : prev,
            );
          }
          pushAlert(
            `Document #${updatedId} shared with ${String(
              payload.permission || "view",
            ).toUpperCase()} permission.`,
            "info",
          );
        }
      };

      socket.onclose = () => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (cancelled) return;
        setWsConnected(false);
        scheduleReconnect();
      };

      socket.onerror = () => {};
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (socket && socket.readyState !== WebSocket.CLOSED) {
        socket.close();
      }
      setWsConnected(false);
    };
  }, [API_URL, isAuthenticated, fetchSharedDocuments, pushAlert]);

  // Fallback polling when WebSocket is disconnected
  useEffect(() => {
    if (!isAuthenticated || wsConnected) return undefined;
    const pollTimer = setInterval(() => {
      void fetchSharedDocuments();
    }, 6000);
    return () => clearInterval(pollTimer);
  }, [isAuthenticated, wsConnected, fetchSharedDocuments]);

  // ==========================================
  // DOCUMENT ACTIONS (SHARE, REVOKE, DELETE, VIEW, DOWNLOAD)
  // ==========================================
  const handleShareSubmit = async ({
    documentId,
    recipientEmail,
    permission,
  }) => {
    const token = localStorage.getItem("access_token");
    if (!token) {
      handleLogout();
      return false;
    }

    setIsSharing(true);
    try {
      const response = await fetch(`${API_URL}/documents/share`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          document_id: Number(documentId),
          recipient_email: recipientEmail,
          permission,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        handleLogout();
        return false;
      }
      if (!response.ok) {
        throw new Error(
          formatApiError(data, response.status, "Sharing failed."),
        );
      }

      pushAlert(
        data.message ||
          `Shared with ${recipientEmail} (${permission.toUpperCase()}).`,
        "success",
      );
      await refreshAllData();
      return true;
    } catch (error) {
      pushAlert(error.message || "Document sharing failed.", "danger");
      return false;
    } finally {
      setIsSharing(false);
    }
  };

  const handleRevokeShare = async (docId, sharedWithUserId) => {
    const token = localStorage.getItem("access_token");
    if (!token) {
      handleLogout();
      return;
    }

    try {
      const response = await fetch(`${API_URL}/documents/revoke`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          document_id: Number(docId),
          shared_with_user_id: Number(sharedWithUserId),
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        handleLogout();
        return;
      }
      if (!response.ok) {
        throw new Error(
          formatApiError(data, response.status, "Revoke failed."),
        );
      }

      pushAlert("Access revoked immediately.", "success");
      await refreshAllData();
    } catch (error) {
      pushAlert(error.message || "Revocation failed.", "danger");
    }
  };

  const handleDeleteDocument = async (doc) => {
    const token = localStorage.getItem("access_token");
    if (!token) {
      handleLogout();
      return;
    }

    try {
      const response = await fetch(`${API_URL}/documents/${doc.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        handleLogout();
        return;
      }
      if (!response.ok) {
        throw new Error(
          formatApiError(data, response.status, "Delete failed."),
        );
      }

      pushAlert(`Deleted "${doc.filename}".`, "success");
      await refreshAllData();
    } catch (error) {
      pushAlert(error.message || "Delete failed.", "danger");
    }
  };

  const openDocumentInSameTab = useCallback((doc, permissionOverride) => {
    if (!doc?.id) return;
    setRevokedViewerNotice(null);
    setActiveDocument({
      ...doc,
      permission: permissionOverride || doc.permission || "view",
    });

    const url = new URL(window.location.href);
    url.searchParams.set("doc", String(doc.id));
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);

  const closeDocumentViewer = useCallback(() => {
    setActiveDocument(null);
    setRevokedViewerNotice(null);
    clearDocQueryParam();
    void refreshAllData();
  }, [clearDocQueryParam, refreshAllData]);

  const handleViewerAccessRevoked = useCallback(
    (revokedDocId, reason) => {
      setSharedDocuments((prev) =>
        prev.filter((item) => Number(item.id) !== Number(revokedDocId)),
      );
      pushAlert(reason || "Access revoked by the document owner.", "danger");
      void fetchSharedDocuments();
    },
    [fetchSharedDocuments, pushAlert],
  );

  const handleDownloadDocument = async (doc) => {
    const token = localStorage.getItem("access_token");
    if (!token) {
      handleLogout();
      return;
    }
    if (!doc?.id) return;

    try {
      const response = await fetch(`${API_URL}/documents/download/${doc.id}`, {
        method: "GET",
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });

      if (response.status === 401) {
        handleLogout();
        return;
      }

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        if (response.status === 403 || response.status === 404) {
          await fetchSharedDocuments();
          await fetchMyDocuments();
        }
        throw new Error(
          `HTTP ${response.status}: ${errData.detail || "Download rejected."}`,
        );
      }

      const blob = await response.blob();
      const filename = doc.filename || doc.original_filename || "document";
      const fileUrl = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = fileUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();

      setTimeout(() => URL.revokeObjectURL(fileUrl), 60000);
      await fetchAuditLogs();
    } catch (error) {
      pushAlert(error.message || "Download failed.", "danger");
    }
  };

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("tv_sidebar_collapsed", String(next));
      return next;
    });
  };

  const changeDefaultViewMode = (mode) => {
    setDefaultViewMode(mode);
    localStorage.setItem("tv_default_view", mode);
    pushAlert(`Default My Documents view set to ${mode}.`, "info");
  };

  // ==========================================
  // UNAUTHENTICATED LOGIN / REGISTER SCREEN
  // ==========================================
  if (!isAuthenticated) {
    return (
      <main className="tv-auth-page">
        <div className="tv-auth-card">
          <div className="tv-auth-logo">
            <span className="tv-brand-icon">
              <ShieldCheck size={20} />
            </span>
            <span>TrustVault</span>
          </div>

          <h1>{isLogin ? "Welcome Back" : "Create Account"}</h1>
          <p className="tv-auth-subtitle">
            {isLogin
              ? "Sign in to your secure document vault."
              : "Create an account for encrypted sharing and audit trails."}
          </p>

          <form onSubmit={handleSubmit}>
            {!isLogin && (
              <div className="tv-auth-input-group">
                <User size={17} />
                <input
                  type="text"
                  name="name"
                  placeholder="Full Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="tv-auth-input-group">
              <Mail size={17} />
              <input
                type="email"
                name="email"
                placeholder="Email Address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="tv-auth-input-group">
              <Lock size={17} />
              <input
                type="password"
                name="password"
                placeholder="Password (min. 8 characters)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
              />
            </div>

            <button className="tv-auth-submit" type="submit" disabled={loading}>
              {loading
                ? "Please wait..."
                : isLogin
                  ? "Sign In"
                  : "Create Account"}
              <ArrowRight size={17} />
            </button>
          </form>

          {message && <p className="tv-auth-message">{message}</p>}

          <div className="tv-auth-switch">
            {isLogin ? "Don't have an account?" : "Already have an account?"}
            <button
              type="button"
              onClick={() => {
                setIsLogin(!isLogin);
                setMessage("");
                setPassword("");
              }}
            >
              {isLogin ? "Register" : "Login"}
            </button>
          </div>

          <div className="tv-auth-footer">
            <Lock size={14} />
            <span>Zero-trust backend authorization & SHA-256 audit chain</span>
          </div>
        </div>
      </main>
    );
  }

  // ==========================================
  // AUTHENTICATED SAAS DASHBOARD SHELL
  // ==========================================
  const renderPageContent = () => {
    if (activeDocument) {
      return (
        <DocumentViewer
          doc={activeDocument}
          apiUrl={API_URL}
          wsConnected={wsConnected}
          revokedReason={
            revokedViewerNotice &&
            Number(revokedViewerNotice.documentId) === Number(activeDocument.id)
              ? revokedViewerNotice.reason
              : null
          }
          onBack={closeDocumentViewer}
          onDownload={handleDownloadDocument}
          onAccessRevoked={handleViewerAccessRevoked}
          onUnauthorized={handleLogout}
        />
      );
    }

    if (activePage === "my-documents") {
      return (
        <MyDocuments
          documents={uploadedDocuments}
          currentUser={currentUser}
          isLoading={isLoadingDocs}
          searchQuery={searchQuery}
          defaultViewMode={defaultViewMode}
          onViewDocument={openDocumentInSameTab}
          onDownloadDocument={handleDownloadDocument}
          onOpenShareModal={(docId) =>
            setShareModalState({
              open: true,
              documentId: docId ? String(docId) : "",
              recipientEmail: "",
              permission: "view",
            })
          }
          onDeleteDocument={handleDeleteDocument}
          onGoUpload={() => setActivePage("upload")}
        />
      );
    }

    if (activePage === "upload") {
      return (
        <UploadDocuments
          apiUrl={API_URL}
          onUnauthorized={handleLogout}
          onUploadSuccess={async (data) => {
            pushAlert(`Uploaded "${data.filename}".`, "success");
            await refreshAllData();
          }}
        />
      );
    }

    if (activePage === "shared-with-me") {
      return (
        <SharedWithMe
          sharedDocuments={sharedDocuments}
          revokedSessionDocs={revokedSessionDocs}
          searchQuery={searchQuery}
          isLoading={isLoadingDocs}
          onRefresh={() => void fetchSharedDocuments()}
          onViewDocument={openDocumentInSameTab}
          onDownloadDocument={handleDownloadDocument}
          onDismissRevokedItem={(id) =>
            setRevokedSessionDocs((prev) =>
              prev.filter((item) => Number(item.id) !== Number(id)),
            )
          }
        />
      );
    }

    if (activePage === "shared-by-me") {
      return (
        <SharedByMe
          outgoingShares={outgoingShares}
          ownedDocuments={uploadedDocuments}
          searchQuery={searchQuery}
          isLoading={isLoadingDocs}
          onOpenShareModal={(docId) =>
            setShareModalState({
              open: true,
              documentId: docId ? String(docId) : "",
              recipientEmail: "",
              permission: "view",
            })
          }
          onManagePermission={(share) =>
            setShareModalState({
              open: true,
              documentId: String(share.document_id),
              recipientEmail: share.recipient_email,
              permission: share.permission,
            })
          }
          onRevokeShare={handleRevokeShare}
        />
      );
    }

    if (activePage === "permissions") {
      return (
        <PermissionsAccess
          outgoingShares={outgoingShares}
          ownedDocuments={uploadedDocuments}
          searchQuery={searchQuery}
          onUpdatePermission={handleShareSubmit}
          onRevokeShare={handleRevokeShare}
          onOpenShareModal={(docId) =>
            setShareModalState({
              open: true,
              documentId: docId ? String(docId) : "",
              recipientEmail: "",
              permission: "view",
            })
          }
        />
      );
    }

    if (activePage === "audit") {
      return (
        <AuditTrail
          auditLogs={auditLogs}
          auditForbidden={auditForbidden}
          verification={auditVerification}
          isVerifying={isVerifyingAudit}
          searchQuery={searchQuery}
          onRefreshLogs={() => void fetchAuditLogs()}
          onVerifyChain={() => void verifyAuditChain()}
        />
      );
    }

    if (activePage === "users") {
      return (
        <UserManagement
          currentUser={currentUser}
          outgoingShares={outgoingShares}
          sharedDocuments={sharedDocuments}
          auditLogs={auditLogs}
          searchQuery={searchQuery}
        />
      );
    }

    if (activePage === "settings") {
      return (
        <Settings
          currentUser={currentUser}
          wsConnected={wsConnected}
          apiUrl={API_URL}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebarCollapsed={toggleSidebarCollapsed}
          defaultViewMode={defaultViewMode}
          onChangeDefaultViewMode={changeDefaultViewMode}
          onNavigateAudit={() => setActivePage("audit")}
          onLogout={handleLogout}
        />
      );
    }

    return (
      <Dashboard
        currentUser={currentUser}
        uploadedDocuments={uploadedDocuments}
        sharedDocuments={sharedDocuments}
        outgoingShares={outgoingShares}
        auditLogs={auditLogs}
        notifications={notifications}
        isLoading={isLoadingDocs}
        searchQuery={searchQuery}
        onNavigate={(pageId) => setActivePage(pageId)}
      />
    );
  };

  return (
    <div className="tv-shell">
      <Sidebar
        activePage={activeDocument ? "shared-with-me" : activePage}
        onSelectPage={(pageId) => {
          if (activeDocument) {
            setActiveDocument(null);
            setRevokedViewerNotice(null);
            clearDocQueryParam();
          }
          setActivePage(pageId);
        }}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        currentUser={currentUser}
        onLogout={handleLogout}
        badges={{
          "my-documents": uploadedDocuments.length,
          "shared-with-me": sharedDocuments.length,
          "shared-by-me": outgoingShares.length,
        }}
      />

      <div
        className={`tv-main-wrapper ${
          sidebarCollapsed ? "sidebar-collapsed" : ""
        }`}
      >
        <Navbar
          pageTitle={
            activeDocument
              ? `Viewing: ${activeDocument.filename}`
              : PAGE_TITLES[activePage] || "Dashboard"
          }
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          wsConnected={wsConnected}
          currentUser={currentUser}
          notifications={notifications}
          unreadCount={unreadCount}
          onMarkNotificationsRead={() => setUnreadCount(0)}
          onClearNotifications={() => {
            setNotifications([]);
            setUnreadCount(0);
          }}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onNavigate={(pageId) => {
            if (activeDocument) {
              setActiveDocument(null);
              clearDocQueryParam();
            }
            setActivePage(pageId);
          }}
          onLogout={handleLogout}
        />

        <main className="tv-content">
          <div
            key={activeDocument ? `viewer-${activeDocument.id}` : activePage}
            className="tv-page-enter"
          >
            {renderPageContent()}
          </div>
        </main>
      </div>

      <ShareModal
        key={`${shareModalState.documentId}-${shareModalState.recipientEmail}-${shareModalState.open}`}
        isOpen={shareModalState.open}
        documents={uploadedDocuments}
        initialDocumentId={shareModalState.documentId}
        initialRecipientEmail={shareModalState.recipientEmail}
        initialPermission={shareModalState.permission}
        isSubmitting={isSharing}
        onSubmit={handleShareSubmit}
        onClose={() =>
          setShareModalState({
            open: false,
            documentId: "",
            recipientEmail: "",
            permission: "view",
          })
        }
      />

      {toasts.length > 0 && (
        <div className="tv-toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`tv-toast ${t.type}`}>
              <span>{t.message}</span>
              <button
                type="button"
                className="tv-search-clear"
                style={{ position: "static" }}
                onClick={() =>
                  setToasts((prev) => prev.filter((item) => item.id !== t.id))
                }
                aria-label="Dismiss alert"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
