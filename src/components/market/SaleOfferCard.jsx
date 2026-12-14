import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Building2, Check, CheckCircle2, Gavel, MapPin, ShieldCheck, Vote } from "lucide-react";
import { salesAPI } from "../../lib/api";
import { notifyVotesChanged } from "../../lib/useVotesWaiting";
import { getContracts, trackTxGas } from "../../services/contractService";
import { Badge, fmtDate } from "../ui/dash";

const TONE = { Pending: "warn", Voting: "info", Approved: "good", Rejected: "bad", Settled: "good", Cancelled: "muted" };
const btn = "px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer";
const primaryBtn = `${btn} bg-indigo-600 hover:bg-indigo-500 text-white`;
const ghostBtn = `${btn} border border-[#2c2d31] bg-[#1b1c1f] hover:bg-[#2c2d31] text-white`;
const dangerBtn = `${btn} border border-rose-500/40 text-rose-300 hover:bg-rose-500/10`;

const messageOf = (err) => err?.response?.data?.message || err.reason || err.shortMessage || err.message || "Something went wrong";
const shortAddr = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const pct = (part, whole) => (whole ? (part / whole) * 100 : 0);

// The five stages of a whole-property sale, in plain words.
const STEPS = ["Offer sent", "Holders vote", "Vote passed", "Platform confirms", "Tokens to buyer"];

function stepIndex(offer) {
  if (offer.tokensDelivered) return STEPS.length; // everything done
  switch (offer.statusLabel) {
    case "Pending": return 0;
    case "Voting": return 1;
    case "Approved": return 3; // vote is done; the platform's legal confirmation is the open step
    case "Settled": return 4;
    default: return -1; // Rejected / Cancelled: the sale stopped
  }
}

function Stepper({ offer }) {
  const current = stepIndex(offer);
  if (current === -1) return null;
  return (
    <ol className="grid grid-cols-5 gap-1" aria-label="Sale progress">
      {STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="flex flex-col items-center text-center gap-1.5 min-w-0" aria-current={active ? "step" : undefined}>
            <span
              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border ${
                done ? "bg-[#1fe06f] border-[#1fe06f] text-[#06130b]"
                : active ? "border-[#1fe06f] text-[#1fe06f] bg-[#1fe06f]/10"
                : "border-[#2c2d31] text-[#8e8f98]"}`}
            >
              {done ? <Check className="w-4 h-4" aria-hidden /> : i + 1}
            </span>
            <span className={`text-[11px] leading-tight ${active ? "text-white font-semibold" : done ? "text-[#d4d4d8]" : "text-[#8e8f98]"}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Fact({ label, value, note, tone }) {
  return (
    <div className="rounded-xl bg-[#1b1c1f] px-4 py-3 min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#a1a1aa]">{label}</p>
      <p className={`mt-1 text-lg font-bold tabular-nums truncate ${tone === "good" ? "text-[#22e07a]" : "text-white"}`}>{value}</p>
      {note && <p className="text-xs text-[#8e8f98] mt-0.5">{note}</p>}
    </div>
  );
}

/**
 * One whole-property sale offer. It always names the property first, says who you are in this sale
 * (the buyer, a token holder, or neither) and tells you in plain words what happens next.
 */
export default function SaleOfferCard({ offer, wallet, isAdmin, formatMUSD, onChanged }) {
  const [viewer, setViewer] = useState(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState({ type: "", text: "" });

  const loadViewer = useCallback(async () => {
    if (!wallet) { setViewer(null); return; }
    try { setViewer((await salesAPI.get(offer.offerId, wallet)).data.viewer); } catch { setViewer(null); }
  }, [offer.offerId, wallet, offer.status, offer.yesVotes, offer.noVotes]);
  useEffect(() => { loadViewer(); }, [loadViewer]);

  // Settlement deadline, read from the contract: approval time + SETTLEMENT_DEADLINE. After it,
  // the buyer can take the escrow back if the platform never confirmed the legal transfer.
  const [settleBy, setSettleBy] = useState(0);
  useEffect(() => {
    if (offer.statusLabel !== "Approved") { setSettleBy(0); return; }
    let live = true;
    (async () => {
      try {
        const { saleContract } = await getContracts(false);
        if (!saleContract) return;
        const [approvedAt, allowed] = await Promise.all([saleContract.approvedAt(offer.offerId), saleContract.SETTLEMENT_DEADLINE()]);
        if (live) setSettleBy(Number(approvedAt) + Number(allowed));
      } catch { if (live) setSettleBy(0); }
    })();
    return () => { live = false; };
  }, [offer.offerId, offer.statusLabel]);

  const run = async (label, fn, okText) => {
    setBusy(label); setMsg({ type: "", text: "" });
    try {
      const result = await fn();
      setMsg({ type: "ok", text: typeof okText === "function" ? okText(result) : okText });
      await onChanged();
      await loadViewer();
      notifyVotesChanged();
    } catch (err) {
      setMsg({ type: "err", text: messageOf(err) });
    } finally {
      setBusy("");
    }
  };

  const signVote = (support) => run("vote", async () => {
    const { saleContract, addrs, runner } = await getContracts(true);
    if (!saleContract) throw new Error("PropertySale is not deployed. Redeploy the contracts.");
    const chainId = (await runner.provider.getNetwork()).chainId;
    const signature = await runner.signTypedData(
      { name: "PropertySale", version: "1", chainId, verifyingContract: addrs.propertySaleAddress },
      { Vote: [{ name: "offerId", type: "uint256" }, { name: "support", type: "uint8" }] },
      { offerId: offer.offerId, support },
    );
    return salesAPI.vote(offer.offerId, support, signature);
  }, "Vote signed. The platform submits it for you, so it costs you no gas.");

  const voteOnChain = (support) => run("vote", async () => {
    const { saleContract, runner } = await getContracts(true);
    const receipt = await (await saleContract.castVote(offer.offerId, support)).wait();
    trackTxGas(receipt.hash, "SaleVote", await runner.getAddress(), "Investor", offer.assetId).catch(() => {});
  }, "Vote recorded on the blockchain.");

  const withdraw = () => run("withdraw", async () => {
    const { saleContract } = await getContracts(true);
    await (await saleContract.withdrawOffer(offer.offerId)).wait();
  }, "Your escrowed price was returned.");

  const claim = () => run("claim", async () => {
    const { saleContract, runner } = await getContracts(true);
    const signer = await runner.getAddress();
    const { data } = await salesAPI.payout(offer.offerId, signer);
    const receipt = await (await saleContract.claim(offer.offerId, data.data.amount, data.data.proof)).wait();
    trackTxGas(receipt.hash, "SaleClaim", signer, "Investor", offer.assetId).catch(() => {});
  }, "Your share of the sale was paid to your wallet.");

  const reclaim = () => run("reclaim", async () => {
    const { saleContract } = await getContracts(true);
    await (await saleContract.reclaimStaleApproval(offer.offerId)).wait();
  }, "The platform did not confirm in time. Your escrowed price was returned.");

  const admin = (label, call, text) => run(label, () => call(offer.offerId), text);

  // ---- who is looking at this offer
  const now = Date.now() / 1000;
  // At least 75% of ALL tokens must vote yes (Companies Act No. 7 of 2007, Section 143). Matches PropertySale.sol.
  const needed = (offer.totalShares * 75) / 100;
  const passed = offer.yesVotes >= needed;
  const cannotPass = offer.noVotes > offer.totalShares - needed;
  const votingOpen = offer.statusLabel === "Voting" && offer.votingEndsAt > now;
  const isBuyer = !!wallet && offer.buyer.toLowerCase() === wallet.toLowerCase();
  const heldTokens = viewer ? (viewer.votingWeight > 0 ? viewer.votingWeight : viewer.currentBalance) : 0;
  const isHolder = !isBuyer && heldTokens > 0;
  const sharePct = pct(heldTokens, offer.totalShares);
  const yourShare = (offer.price * heldTokens) / (offer.totalShares || 1);
  const canVote = votingOpen && viewer && viewer.votingWeight > 0 && !viewer.hasVotedOnChain && !viewer.signedVote;
  const finalizable = offer.statusLabel === "Voting" && (passed || cannotPass || offer.votingEndsAt <= now);
  const yesPct = pct(offer.yesVotes, offer.totalShares);
  const noPct = pct(offer.noVotes, offer.totalShares);
  const claimedPct = pct(offer.claimedAmount, offer.price);
  const afterSale = offer.statusLabel === "Settled" || offer.tokensDelivered;
  const settleOverdue = settleBy > 0 && now > settleBy;
  const daysLeft = settleBy > 0 ? Math.max(0, Math.ceil((settleBy - now) / 86400)) : 0;
  const buyerLabel = isBuyer ? "You" : offer.buyerName || shortAddr(offer.buyer);

  const role = isBuyer
    ? { label: "You are the buyer", cls: "border-[#1fe06f]/50 bg-[#1fe06f]/10 text-[#22e07a]", icon: ShieldCheck }
    : isHolder
      ? { label: `You ${afterSale ? "held" : "hold"} ${heldTokens.toLocaleString()} of ${offer.totalShares.toLocaleString()} tokens (${sharePct.toFixed(2)}%)`, cls: "border-[#38bdf8]/50 bg-[#38bdf8]/10 text-[#7dd3fc]", icon: Vote }
      : isAdmin
        ? { label: "You are the platform admin", cls: "border-amber-400/40 bg-amber-400/10 text-amber-300", icon: Gavel }
        : { label: "You do not hold tokens of this property", cls: "border-[#2c2d31] bg-[#1b1c1f] text-[#a1a1aa]", icon: Building2 };
  const RoleIcon = role.icon;

  // ---- plain-language "what happens now"
  const ends = offer.votingEndsAt > 0 ? fmtDate(offer.votingEndsAt * 1000) : "";
  let headline = "";
  let body = "";
  const who = isBuyer ? "buyer" : isHolder ? "holder" : "other";
  const table = {
    Pending: {
      buyer: ["Your offer is waiting for the platform", `Your ${formatMUSD(offer.price)} is held safely in escrow. The platform reviews the offer and then opens voting for the holders of ${offer.assetName}. You can take your money back until voting opens.`],
      holder: ["A buyer wants the whole property", `If the sale goes ahead you would receive about ${formatMUSD(yourShare)} for your ${heldTokens.toLocaleString()} tokens. Voting has not started. Your voting power is fixed from your token count when the platform opens voting.`],
      other: ["A buyer wants the whole property", "Voting has not started. Only holders of this property's tokens can vote."],
    },
    Voting: {
      buyer: ["Holders are voting on your offer", `It passes if at least ${needed.toLocaleString()} of ${offer.totalShares.toLocaleString()} tokens (75%) vote yes (${offer.yesVotes.toLocaleString()} so far). Voting ends ${ends}.`],
      holder: ["Your vote is needed", `Vote yes to sell the whole property for ${formatMUSD(offer.price)} (about ${formatMUSD(yourShare)} to you), or no to keep it. Voting ends ${ends}.`],
      other: ["Holders are voting", `Voting ends ${ends}. Only holders of this property's tokens can vote.`],
    },
    Approved: {
      buyer: ["Vote passed. Waiting for the platform", `${offer.yesVotes.toLocaleString()} of ${offer.totalShares.toLocaleString()} tokens voted yes, so the holders have approved. Nothing more is needed from the holders or from you. The platform must now confirm the legal transfer. After that the holders collect their money and the tokens move to you.`],
      holder: ["The sale was approved", `Once the platform confirms the legal transfer you can claim about ${formatMUSD(yourShare)}.`],
      other: ["The sale was approved", "The platform is confirming the legal transfer."],
    },
    Settled: {
      buyer: ["The sale is confirmed", `The platform is moving all ${offer.totalShares.toLocaleString()} tokens of ${offer.assetName} to your wallet. You do not wait for the holders: they collect their profit separately, whenever they like.`],
      holder: ["The sale is confirmed", "The property is moving to the buyer. Your profit is ready below, and you can claim it whenever you like."],
      other: ["The sale is confirmed", "The property is moving to the buyer. Holders collect their profit separately."],
    },
    Rejected: {
      buyer: ["Holders said no", "Your escrowed money can be taken back."],
      holder: ["The sale was rejected", "Nothing changes: you keep your tokens and trading is open again."],
      other: ["The sale was rejected", "Holders did not approve this offer."],
    },
    Cancelled: {
      buyer: ["This offer was cancelled", "Your escrowed money was returned."],
      holder: ["This offer was cancelled", "Nothing changes for your tokens."],
      other: ["This offer was cancelled", ""],
    },
  };
  if (offer.tokensDelivered) {
    headline = isBuyer ? "The property is yours" : "The sale is complete";
    body = isBuyer ? `All ${offer.totalShares.toLocaleString()} tokens of ${offer.assetName} are now in your wallet.` : "All tokens have moved to the buyer. Holders collect their profit separately.";
  } else {
    [headline, body] = table[offer.statusLabel]?.[who] || ["", ""];
  }

  const third = isBuyer
    ? { label: "You receive", value: "100% of tokens", note: `All ${offer.totalShares.toLocaleString()} tokens, after holders are paid` }
    : isHolder
      ? { label: "Your share if sold", value: formatMUSD(yourShare), note: `${sharePct.toFixed(2)}% of the price`, tone: "good" }
      : { label: "Tokens in this property", value: offer.totalShares.toLocaleString(), note: "One token = one vote" };

  return (
    <article className="rounded-2xl border border-[#2c2d31] bg-[#232427] overflow-hidden">
      {/* Which property: always first */}
      <header className="flex items-start gap-4 p-5 sm:p-6 border-b border-[#2c2d31]">
        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-[#1b1c1f] border border-[#2c2d31] overflow-hidden shrink-0 flex items-center justify-center">
          {offer.imageUrl
            ? <img src={offer.imageUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
            : <Building2 className="w-7 h-7 text-[#8e8f98]" aria-hidden />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#a1a1aa]">Offer to buy the whole property</p>
          <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-white truncate">{offer.assetName}</h3>
          <p className="mt-0.5 text-sm text-[#a1a1aa] flex items-center gap-1.5 min-w-0">
            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden />
            <span className="truncate">{offer.location || `Property #${offer.assetId}`}</span>
            <span className="text-[#8e8f98] shrink-0">· Offer #{offer.offerId}</span>
          </p>
        </div>
        <Badge tone={offer.tokensDelivered ? "good" : TONE[offer.statusLabel] || "muted"}>{offer.tokensDelivered ? "Complete" : offer.statusLabel}</Badge>
      </header>

      <div className="p-5 sm:p-6 space-y-5">
        {/* Who you are in this sale */}
        <p className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold ${role.cls}`}>
          <RoleIcon className="w-4 h-4 shrink-0" aria-hidden />{role.label}
        </p>

        <div className="grid gap-3 sm:grid-cols-3">
          <Fact label="Offer price" value={formatMUSD(offer.price)} note="for the whole property" />
          <Fact label="Buyer" value={buyerLabel} note={isBuyer ? shortAddr(offer.buyer) : offer.buyerName ? shortAddr(offer.buyer) : "wallet address"} />
          <Fact {...third} />
        </div>

        <Stepper offer={offer} />

        {/* What happens now */}
        {headline && (
          <div role="status" className="rounded-xl border border-[#2c2d31] bg-[#1b1c1f] p-4">
            <p className="font-semibold text-white">{headline}</p>
            {body && <p className="mt-1 text-sm leading-relaxed text-[#d4d4d8]">{body}</p>}
            {isBuyer && offer.statusLabel === "Approved" && settleBy > 0 && (
              <p className={`mt-2 text-sm ${settleOverdue ? "text-amber-300" : "text-[#a1a1aa]"}`}>
                {settleOverdue
                  ? "The platform did not confirm in time. You can now take your escrowed money back."
                  : `The platform must confirm by ${fmtDate(settleBy * 1000)} (${daysLeft} day${daysLeft === 1 ? "" : "s"} left). If it does not, you can take your escrowed money back.`}
              </p>
            )}
          </div>
        )}

        {/* Vote tally */}
        {["Voting", "Approved", "Settled", "Rejected"].includes(offer.statusLabel) && (
          <div>
            <div className="flex flex-wrap justify-between gap-x-4 text-xs text-[#a1a1aa] mb-1.5">
              <span>Yes {offer.yesVotes.toLocaleString()} · No {offer.noVotes.toLocaleString()} of {offer.totalShares.toLocaleString()} tokens</span>
              <span className={passed ? "text-[#22e07a] font-semibold" : ""}>
                {passed ? "Passed: at least 75% said yes" : `Needs at least ${needed.toLocaleString()} yes (75%)`}
              </span>
            </div>
            <div className="relative h-3 rounded-full bg-[#1b1c1f] overflow-hidden" role="img" aria-label={`${yesPct.toFixed(2)}% yes, ${noPct.toFixed(2)}% no of all tokens`}>
              <div className="absolute inset-y-0 left-0 bg-emerald-400" style={{ width: `${yesPct}%` }} />
              <div className="absolute inset-y-0 bg-rose-400" style={{ left: `${yesPct}%`, width: `${noPct}%` }} />
              <div className="absolute inset-y-0 w-0.5 bg-white" style={{ left: "75%" }} />
            </div>
            {offer.pendingSignedVotes > 0 && (
              <p className="text-xs text-[#a1a1aa] mt-1.5">{offer.pendingSignedVotes} signed vote{offer.pendingSignedVotes === 1 ? "" : "s"} waiting for the platform to count.</p>
            )}
          </div>
        )}

        {viewer && votingOpen && viewer.votingWeight > 0 && (viewer.signedVote || viewer.hasVotedOnChain) && (
          <p className="text-sm text-emerald-300 flex gap-2"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            {viewer.signedVote ? `You voted ${viewer.signedVote.support === 1 ? "yes" : "no"}${viewer.signedVote.relayed ? " and it was counted." : ". It is counted when the platform submits it."}` : "You have voted."}
          </p>
        )}

        {/* Each holder's profit: claimed separately, any time after the sale is confirmed */}
        {afterSale && viewer?.payout && (
          <div className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${viewer.payout.claimed ? "border-[#2c2d31] bg-[#1b1c1f]" : "border-[#1fe06f]/50 bg-[#1fe06f]/10"}`}>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#a1a1aa]">Your profit from this sale</p>
              <p className="text-2xl font-bold tabular-nums text-[#22e07a]">{formatMUSD(viewer.payout.amount)}</p>
              <p className="text-xs text-[#d4d4d8] mt-0.5">{viewer.payout.claimed ? "Claimed. It is in your wallet." : "Available now. Claim it whenever you like."}</p>
            </div>
            {!viewer.payout.claimed && (
              <button disabled={!!busy} onClick={claim} className={primaryBtn}>{busy === "claim" ? "Claiming…" : `Claim ${formatMUSD(viewer.payout.amount)}`}</button>
            )}
          </div>
        )}
        {afterSale && (
          <p className="text-xs text-[#a1a1aa]">Profit claimed by holders so far: {formatMUSD(offer.claimedAmount)} of {formatMUSD(offer.price)} ({claimedPct.toFixed(0)}%)</p>
        )}

        {/* Things you can do */}
        <div className="flex flex-wrap gap-2">
          {canVote && (
            <>
              <button disabled={!!busy} onClick={() => signVote(1)} className={primaryBtn}><Vote className="inline w-4 h-4 mr-1.5" />Vote yes (free)</button>
              <button disabled={!!busy} onClick={() => signVote(2)} className={ghostBtn}>Vote no (free)</button>
              <details className="w-full text-xs text-[#a1a1aa]">
                <summary className="cursor-pointer select-none">Prefer to vote on-chain yourself? (you pay a small network fee)</summary>
                <div className="flex flex-wrap gap-2 mt-2">
                  <button disabled={!!busy} onClick={() => voteOnChain(1)} className={ghostBtn}>Vote yes on-chain (pays gas)</button>
                  <button disabled={!!busy} onClick={() => voteOnChain(2)} className={ghostBtn}>Vote no on-chain (pays gas)</button>
                </div>
              </details>
            </>
          )}
          {isBuyer && settleOverdue && offer.statusLabel === "Approved" && (
            <button disabled={!!busy} onClick={reclaim} className={primaryBtn}>{busy === "reclaim" ? "Returning…" : "Take my money back"}</button>
          )}
          {isBuyer && ["Pending", "Rejected"].includes(offer.statusLabel) && (
            <button disabled={!!busy} onClick={withdraw} className={ghostBtn}>{busy === "withdraw" ? "Withdrawing…" : "Take my money back"}</button>
          )}
        </div>

        {isAdmin && (
          <div className="rounded-xl border border-[#2c2d31] bg-[#1b1c1f] p-4 space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#a1a1aa] flex items-center gap-1.5"><Gavel className="w-3.5 h-3.5" aria-hidden />Platform actions</p>
            <div className="flex flex-wrap gap-2">
              {offer.statusLabel === "Pending" && <button disabled={!!busy} onClick={() => admin("open", salesAPI.open, "Voting is open and transfers are paused.")} className={primaryBtn}>{busy === "open" ? "Opening…" : "Open voting"}</button>}
              {offer.statusLabel === "Voting" && (
                <>
                  <button disabled={!!busy || offer.pendingSignedVotes === 0} onClick={() => admin("relay", salesAPI.relayVotes, (r) => `Submitted ${r.data.relayed} signed votes in one transaction (${r.data.counted} counted).`)} className={primaryBtn}>
                    {busy === "relay" ? "Submitting…" : `Submit ${offer.pendingSignedVotes} signed vote${offer.pendingSignedVotes === 1 ? "" : "s"}`}
                  </button>
                  <button disabled={!!busy || !finalizable} onClick={() => admin("finalize", salesAPI.finalize, (r) => `Result: ${r.data.status}.`)} className={ghostBtn}>{busy === "finalize" ? "Finalizing…" : "Finalize vote"}</button>
                </>
              )}
              {offer.statusLabel === "Approved" && (
                <button disabled={!!busy} onClick={() => admin("confirm", salesAPI.confirm, (r) => r.data.delivery?.delivered ? `Sale confirmed. Tokens moved to the buyer; ${r.data.holders} holders can now claim their profit.` : `Sale confirmed. Payouts published for ${r.data.holders} holders.${r.data.deliveryError ? " Tokens not moved yet: " + r.data.deliveryError : ""}`)} className={primaryBtn}>{busy === "confirm" ? "Confirming…" : "Confirm legal transfer & publish payouts"}</button>
              )}
              {offer.statusLabel === "Settled" && !offer.tokensDelivered && (
                <button disabled={!!busy} onClick={() => admin("deliver", salesAPI.deliver, (r) => r.data.delivered ? "All tokens now belong to the buyer and trading is open again." : "Some tokens were delivered; run it again to finish.")} className={primaryBtn}>{busy === "deliver" ? "Transferring…" : "Transfer all tokens to the buyer"}</button>
              )}
              {["Pending", "Voting", "Approved"].includes(offer.statusLabel) && (
                <button disabled={!!busy} onClick={() => admin("cancel", salesAPI.cancel, "Offer cancelled and the escrow returned to the buyer.")} className={dangerBtn}>{busy === "cancel" ? "Cancelling…" : "Cancel offer & refund buyer"}</button>
              )}
            </div>
            {offer.statusLabel === "Voting" && !finalizable && <p className="text-xs text-[#a1a1aa]">Finalizing is possible once yes reaches 75% of all tokens, no makes approval impossible, or the voting time ends.</p>}
            {offer.statusLabel === "Settled" && !offer.tokensDelivered && <p className="text-xs text-[#a1a1aa]">Confirming the sale moves the tokens to the buyer automatically. Use this button only if that step did not finish. Holders claim their profit separately.</p>}
          </div>
        )}

        {msg.text && (
          <p role={msg.type === "err" ? "alert" : "status"} className={`text-sm flex gap-2 ${msg.type === "err" ? "text-rose-300" : "text-emerald-300"}`}>
            {msg.type === "err" ? <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> : <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}{msg.text}
          </p>
        )}
      </div>
    </article>
  );
}
