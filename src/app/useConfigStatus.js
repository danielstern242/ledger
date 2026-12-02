import { useCallback, useEffect, useState } from "react";

// What's set up: Plaid and AI keys (masked), whether setup is finished, and
// whether Ledger is running as the desktop app (with its data folder).
export function useConfigStatus() {
  const [status, setStatus] = useState(null);
  const refresh = useCallback(() => fetch("/api/config/status").then((r) => r.json()).then(setStatus).catch(() => setStatus({ error: true })), []);
  useEffect(() => { refresh(); }, [refresh]);
  return [status, refresh];
}
