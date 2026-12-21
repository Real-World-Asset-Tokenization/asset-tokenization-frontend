import { useCallback, useEffect, useState } from "react";
import { notificationsAPI } from "./api";
import { VOTES_CHANGED } from "./useVotesWaiting";

const REFRESH_MS = 60_000;

/**
 * Alerts for investors and asset owners when a property-sale offer they are part of (as the buyer
 * or as a token holder) reaches a new stage: approved, confirmed by the platform, complete,
 * rejected or cancelled. The server writes and stores each message once, so it follows the user
 * across browsers and devices and stays until they dismiss it.
 * Returns { alerts, dismiss, dismissAll }; each alert is { key, offerId, text: { title, body } }.
 */
export function useSaleAlerts(enabled) {
  const [alerts, setAlerts] = useState([]);

  const refresh = useCallback(async () => {
    if (!enabled) { setAlerts([]); return; }
    try {
      const rows = (await notificationsAPI.list()).data.data;
      setAlerts(rows.map((n) => ({ key: n._id, offerId: n.offerId, link: n.link, text: { title: n.title, body: n.body } })));
    } catch {
      // Keep what is on screen; the next refresh tries again.
    }
  }, [enabled]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener(VOTES_CHANGED, refresh);
    return () => { clearInterval(timer); window.removeEventListener(VOTES_CHANGED, refresh); };
  }, [refresh]);

  const dismiss = (key) => {
    setAlerts((list) => list.filter((a) => a.key !== key));
    notificationsAPI.read(key).catch(() => refresh());
  };
  const dismissAll = () => {
    setAlerts([]);
    notificationsAPI.readAll().catch(() => refresh());
  };

  return { alerts, dismiss, dismissAll };
}
