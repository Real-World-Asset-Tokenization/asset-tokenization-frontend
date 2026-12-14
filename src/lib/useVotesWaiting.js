import { useCallback, useEffect, useState } from "react";
import { governanceAPI, salesAPI } from "./api";

export const VOTES_CHANGED = "votes-changed";
const REFRESH_MS = 60_000;

/** Tell the sidebar badges to recount (call after a vote, proposal or offer changes). */
export const notifyVotesChanged = () => window.dispatchEvent(new Event(VOTES_CHANGED));

/**
 * Counts what is waiting for this wallet: payouts it can claim, and the votes it can still cast right now: open holder proposals and whole-property
 * sale votes where it held tokens when voting opened and has not voted (on-chain or signed) yet.
 * Returns real chain data only; with no wallet or on any error the counts are 0.
 */
export function useVotesWaiting(wallet, enabled = true) {
  const [counts, setCounts] = useState({ sales: 0, proposals: 0, claims: 0, claimTotal: 0 });

  const refresh = useCallback(async () => {
    if (!enabled || !wallet) { setCounts({ sales: 0, proposals: 0, claims: 0, claimTotal: 0 }); return; }
    const now = Date.now() / 1000;
    const canVote = (viewer) => viewer && viewer.votingWeight > 0 && !viewer.hasVotedOnChain && !viewer.signedVote;
    try {
      const [sales, proposals] = await Promise.all([
        salesAPI.list().then((r) => r.data.data).catch(() => []),
        governanceAPI.list().then((r) => r.data.data).catch(() => []),
      ]);
      const openSales = sales.filter((o) => o.statusLabel === "Voting" && o.votingEndsAt > now);
      const openProposals = proposals.filter((p) => p.open && !p.finalized);
      // Settled sales whose payout this wallet has not claimed yet: money waiting for the holder.
      const settledSales = sales.filter((o) => o.statusLabel === "Settled");
      const [claimViewers, saleViewers, proposalViewers] = await Promise.all([
        Promise.all(settledSales.map((o) => salesAPI.get(o.offerId, wallet).then((r) => r.data.viewer).catch(() => null))),
        Promise.all(openSales.map((o) => salesAPI.get(o.offerId, wallet).then((r) => r.data.viewer).catch(() => null))),
        Promise.all(openProposals.map((p) => governanceAPI.get(p.proposalId, wallet).then((r) => r.data.viewer).catch(() => null))),
      ]);
      const claimable = claimViewers.filter((v) => v?.payout && !v.payout.claimed);
      setCounts({
        sales: saleViewers.filter(canVote).length,
        proposals: proposalViewers.filter(canVote).length,
        claims: claimable.length,
        claimTotal: claimable.reduce((sum, v) => sum + v.payout.amount, 0),
      });
    } catch {
      setCounts({ sales: 0, proposals: 0, claims: 0, claimTotal: 0 });
    }
  }, [wallet, enabled]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener(VOTES_CHANGED, refresh);
    return () => { clearInterval(timer); window.removeEventListener(VOTES_CHANGED, refresh); };
  }, [refresh]);

  return counts;
}
