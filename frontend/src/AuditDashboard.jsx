import { useCallback, useEffect, useState } from "react";
import AuditTrail from "./pages/AuditTrail.jsx";

const API_URL = (
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

function AuditDashboard({ userRole = "user" }) {
  const [logs, setLogs] = useState([]);
  const [verification, setVerification] = useState(null);
  const [auditForbidden, setAuditForbidden] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);

  const fetchLogs = useCallback(async () => {
    const token = localStorage.getItem("access_token");
    if (!token) return;
    const response = await fetch(`${API_URL}/audit/logs`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 403) {
      setAuditForbidden(true);
      setLogs([]);
      return;
    }
    if (response.ok) {
      setAuditForbidden(false);
      setLogs(await response.json());
    }
  }, []);

  const verifyChain = useCallback(async () => {
    const token = localStorage.getItem("access_token");
    if (!token) return;
    setIsVerifying(true);
    try {
      const endpoint = userRole === "admin" ? "/audit/verify" : "/audit/status";
      const response = await fetch(`${API_URL}${endpoint}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        setVerification(await response.json());
      }
    } finally {
      setIsVerifying(false);
    }
  }, [userRole]);

  useEffect(() => {
    let active = true;
    const token = localStorage.getItem("access_token");
    if (!token) return undefined;

    const load = async () => {
      const logsRes = await fetch(`${API_URL}/audit/logs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!active) return;
      if (logsRes.status === 403) {
        setAuditForbidden(true);
        setLogs([]);
      } else if (logsRes.ok) {
        setAuditForbidden(false);
        setLogs(await logsRes.json());
      }

      const verifyRes = await fetch(
        `${API_URL}${userRole === "admin" ? "/audit/verify" : "/audit/status"}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!active) return;
      if (verifyRes.ok) {
        setVerification(await verifyRes.json());
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [userRole]);

  return (
    <AuditTrail
      auditLogs={logs}
      auditForbidden={auditForbidden}
      verification={verification}
      isVerifying={isVerifying}
      onRefreshLogs={() => void fetchLogs()}
      onVerifyChain={() => void verifyChain()}
    />
  );
}

export default AuditDashboard;
