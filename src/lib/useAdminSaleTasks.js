import { useCallback, useEffect, useState } from "react";
import { salesAPI } from "./api";
import { VOTES_CHANGED } from "./useVotesWaiting";

const REFRESH_MS = 60_000;
const EMPTY = { open: 0, relay: 0, finalize: 0, confirm: 0, deliver: 0, total: 0 };

/** Pure count of the property-sale steps only the platform admin can do, from the offers list. */
export function countAdminSaleTasks(offers, now = Date.now() / 1000) {
  const c = { ...EMPTY };
  for (const o of offers) {
    const half = o.totalShares / 2;
    if (o.statusLabel === "Pending") c.open++;
    if (o.statusLabel === "Voting") {
      if (o.pendingSignedVotes > 0) c.relay++;
      if (o.yesVotes > half || o.noVotes >= half || o.votingEndsAt <= now) c.finalize++;
    }
    if (o.statusLabel === "Approved") c.confirm++;
    if (o.statusLabel === "Settled" && !o.tokensDelivered) c.deliver++;
  }
  c.total = c.open + c.relay + c.finalize + c.confirm + c.deliver;
  return c;
}

/**
 * What is waiting for the admin in whole-property sales (real offers from the API):
 * offers to open, signed votes to submit, votes to finalize, approved sales to confirm and
 * confirmed sales whose tokens are not delivered yet. With `enabled` false it stays at zero.
 */
export function useAdminSaleTasks(enabled) {
  const [tasks, setTasks] = useState(EMPTY);

  const refresh = useCallback(async () => {
    if (!enabled) { setTasks(EMPTY); return; }
    try {
      const offers = (await salesAPI.list()).data.data;
      setTasks(countAdminSaleTasks(offers));
    } catch {
      setTasks(EMPTY);
    }
  }, [enabled]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener(VOTES_CHANGED, refresh);
    return () => { clearInterval(timer); window.removeEventListener(VOTES_CHANGED, refresh); };
  }, [refresh]);

  return tasks;
}
