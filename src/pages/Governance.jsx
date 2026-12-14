import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Vote, Wallet } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { resolveUserWallet } from "../lib/walletResolver";
import { governanceAPI } from "../lib/api";
import { useMarketplaceData } from "../lib/marketplaceData";
import { getContracts, trackTxGas } from "../services/contractService";
import { OpenSaleVotes } from "../components/market/WholeAssetSalesSection";
import { notifyVotesChanged } from "../lib/useVotesWaiting";
import { Card, Badge, Skeleton, ActionButton, PageHeader, pageClass, fmtDate } from "../components/ui/dash";

const BLOCKS_PER_DAY = 7200; // Sepolia makes about one block every 12 seconds
const BLOCK_SECONDS = 12;
const QUORUM = 0.2;
const MAX_TEXT = 200;
const DURATIONS = [1, 3, 7, 14, 30];
const CHOICES = [
  { support: 1, label: "Yes" },
  { support: 2, label: "No" },
  { support: 3, label: "Abstain" },
];
const TONE = { Active: "info", Passed: "good", Rejected: "bad", Executed: "good" };
const VOTE_TYPES = { Vote: [{ name: "proposalId", type: "uint256" }, { name: "support", type: "uint8" }] };

const inputCls = "w-full px-4 py-3 rounded-xl border border-[#2c2d31] bg-[#1b1c1f] text-white font-semibold outline-none focus:border-[#1fe06f]";
const btn = "px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer";
const primaryBtn = `${btn} bg-indigo-600 hover:bg-indigo-500 text-white`;
const ghostBtn = `${btn} border border-[#2c2d31] bg-[#1b1c1f] hover:bg-[#2c2d31] text-white`;

const messageOf = (err) => err?.response?.data?.message || err.reason || err.shortMessage || err.message || "Something went wrong";
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const choiceName = (support) => CHOICES.find((c) => c.support === support)?.label.toLowerCase() || "";

function Message({ msg }) {
  if (!msg.text) return null;
  const bad = msg.type === "err";
  return (
    <p role={bad ? "alert" : "status"} className={`mt-3 text-sm flex gap-2 break-words ${bad ? "text-rose-300" : "text-emerald-300"}`}>
      {bad ? <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> : <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}{msg.text}
    </p>
  );
}

// Token holders vote on decisions about a property, for example a renovation. Voting power is the number
// of tokens held when the proposal was made.
export default function Governance() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const wallet = resolveUserWallet(user);
  const [list, setList] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setError("");
      const { data } = await governanceAPI.list();
      setList({ proposals: data.data, currentBlock: data.currentBlock, signedVoting: data.signedVoting, loadedAt: Date.now() });
    } catch (err) {
      setList(null);
      setError(messageOf(err));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className={pageClass}>
      <PageHeader
        title="Property votes"
        subtitle="Token holders decide together about their property. One token is one vote, counted by the tokens you held when the proposal was made. It passes if at least 20% of all tokens vote and Yes beats No."
        actions={<ActionButton onClick={load} icon={RefreshCw}>Refresh</ActionButton>}
      />

      {error && (
        <p role="alert" className="text-sm text-amber-300 flex flex-wrap items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />{error}
          <button onClick={load} className="underline cursor-pointer">Retry</button>
        </p>
      )}

      <OpenSaleVotes />

      {!isAdmin && <NewProposal wallet={wallet} onDone={load} />}

      {list === null ? (
        !error && <div className="space-y-4"><Skeleton className="h-48 rounded-2xl" /><Skeleton className="h-48 rounded-2xl" /></div>
      ) : (
        <>
          {!list.signedVoting && (
            <p className="text-sm text-amber-300">Free voting is not available yet: the new voting contract has not been deployed. Votes cost a small network fee.</p>
          )}
          {list.proposals.length === 0 ? (
            <Card title="No proposals yet" subtitle="When a token holder proposes a decision about a property, it appears here for everyone who holds its tokens to vote on." />
          ) : (
            <div className="space-y-4">
              {list.proposals.map((p) => (
                <ProposalCard key={p.proposalId} proposal={p} list={list} wallet={wallet} isAdmin={isAdmin} onChanged={load} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function NewProposal({ wallet, onDone }) {
  const { assets, assetsLoading, assetsError, reload } = useMarketplaceData({ wallet });
  const held = assets.filter((a) => a.ownership.viewerBalance > 0);
  const [assetId, setAssetId] = useState("");
  const [text, setText] = useState("");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ type: "", text: "" });
  const chosen = assetId || (held[0] ? String(held[0].tokenId) : "");

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ type: "", text: "" });
    try {
      const { governanceContract, runner } = await getContracts(true);
      const receipt = await (await governanceContract.createProposal(chosen, text.trim(), days * BLOCKS_PER_DAY)).wait();
      trackTxGas(receipt.hash, "GovernanceProposal", await runner.getAddress(), "Investor", chosen).catch(() => {});
      setText("");
      setMsg({ type: "ok", text: "Proposal created. Token holders can vote on it now." });
      await onDone();
    } catch (err) {
      setMsg({ type: "err", text: messageOf(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Propose a decision" subtitle="Anyone who holds tokens of a property can ask the other holders to vote. MetaMask asks you to confirm and pay a small network fee.">
      {!wallet ? (
        <p className="text-sm text-[#a1a1aa] flex items-center gap-2"><Wallet className="w-4 h-4" /> Link your wallet first (Connect wallet in the top bar).</p>
      ) : assetsLoading ? (
        <p className="text-sm text-[#a1a1aa]">Loading your properties…</p>
      ) : assetsError ? (
        <p role="alert" className="text-sm text-amber-300">{assetsError} <button onClick={reload} className="underline cursor-pointer">Retry</button></p>
      ) : !held.length ? (
        <p className="text-sm text-[#a1a1aa]">You do not hold tokens of any property yet. Buy tokens in the Marketplace to propose or vote.</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-xs text-[#a1a1aa]">What should the holders decide? ({text.length}/{MAX_TEXT})
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_TEXT} rows={2} required disabled={busy} placeholder="Describe the decision, for example a repair or a new tenant" className={`${inputCls} mt-1 font-normal`} />
          </label>
          <div className="grid gap-3 items-end md:grid-cols-[1fr_180px_auto]">
            <label className="text-xs text-[#a1a1aa]">Property
              <select value={chosen} onChange={(e) => setAssetId(e.target.value)} disabled={busy} className={`${inputCls} mt-1`}>
                {held.map((a) => <option key={a.tokenId} value={a.tokenId}>{a.name} (you hold {a.ownership.viewerBalance.toLocaleString()})</option>)}
              </select>
            </label>
            <label className="text-xs text-[#a1a1aa]">Voting time
              <select value={days} onChange={(e) => setDays(Number(e.target.value))} disabled={busy} className={`${inputCls} mt-1`}>
                {DURATIONS.map((d) => <option key={d} value={d}>{d} day{d === 1 ? "" : "s"}</option>)}
              </select>
            </label>
            <button type="submit" disabled={!text.trim() || busy} className={`${primaryBtn} py-3`}>{busy ? "Confirm in MetaMask…" : "Create proposal"}</button>
          </div>
        </form>
      )}
      <Message msg={msg} />
    </Card>
  );
}

function ProposalCard({ proposal: p, list, wallet, isAdmin, onChanged }) {
  const [viewer, setViewer] = useState(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState({ type: "", text: "" });

  const loadViewer = useCallback(async () => {
    if (!wallet) { setViewer(null); return; }
    try { setViewer((await governanceAPI.get(p.proposalId, wallet)).data.viewer); } catch { setViewer(null); }
  }, [p.proposalId, wallet, list.loadedAt]);
  useEffect(() => { loadViewer(); }, [loadViewer]);

  const run = async (label, fn, okText) => {
    setBusy(label);
    setMsg({ type: "", text: "" });
    try {
      const result = await fn();
      setMsg({ type: "ok", text: typeof okText === "function" ? okText(result) : okText });
      await onChanged();
      notifyVotesChanged();
    } catch (err) {
      setMsg({ type: "err", text: messageOf(err) });
    } finally {
      setBusy("");
    }
  };

  const signVote = (support) => run("vote", async () => {
    const { governanceContract, runner } = await getContracts(true);
    const { chainId } = await runner.provider.getNetwork();
    const signature = await runner.signTypedData(
      { name: "AssetGovernance", version: "1", chainId, verifyingContract: await governanceContract.getAddress() },
      VOTE_TYPES,
      { proposalId: p.proposalId, support },
    );
    return governanceAPI.vote(p.proposalId, support, signature);
  }, "Vote signed. The platform submits it for you, so it costs you nothing.");

  const voteOnChain = (support) => run("vote", async () => {
    const { governanceContract, runner } = await getContracts(true);
    const receipt = await (await governanceContract.castVote(p.proposalId, support)).wait();
    trackTxGas(receipt.hash, "GovernanceVote", await runner.getAddress(), "Investor", p.assetId).catch(() => {});
  }, "Vote recorded on the blockchain.");

  const closeVote = () => run("close", async () => {
    const { governanceContract, runner } = await getContracts(true);
    const receipt = await (await governanceContract.finalizeProposal(p.proposalId)).wait();
    trackTxGas(receipt.hash, "GovernanceFinalize", await runner.getAddress(), "Investor", p.assetId).catch(() => {});
  }, "The result is now recorded on the blockchain.");

  const share = (votes) => (p.totalShares ? (votes / p.totalShares) * 100 : 0);
  const voted = p.yesVotes + p.noVotes + p.abstainVotes;
  const endsAt = list.loadedAt + (p.endBlock - list.currentBlock) * BLOCK_SECONDS * 1000;
  const eligible = p.open && viewer && viewer.votingWeight > 0 && !viewer.hasVotedOnChain;
  const waiting = viewer?.signedVote && !viewer.hasVotedOnChain;
  const bars = [
    { key: "Yes", votes: p.yesVotes, color: "bg-emerald-400" },
    { key: "No", votes: p.noVotes, color: "bg-rose-400" },
    { key: "Abstain", votes: p.abstainVotes, color: "bg-zinc-500" },
  ];

  return (
    <Card
      title={p.description}
      subtitle={`${p.assetName} · proposal #${p.proposalId} by ${short(p.proposer)}${wallet && p.proposer.toLowerCase() === wallet.toLowerCase() ? " (you)" : ""}`}
      action={<Badge tone={TONE[p.statusLabel] || "muted"}>{p.finalized ? p.statusLabel : p.open ? "Voting" : "Voting ended"}</Badge>}
    >
      <div className="space-y-4">
        <div>
          <div className="flex flex-wrap justify-between gap-2 text-xs text-[#a1a1aa] mb-1.5">
            <span>{bars.map((b) => `${b.key} ${b.votes.toLocaleString()}`).join(" · ")} of {p.totalShares.toLocaleString()} tokens</span>
            <span>{share(voted).toFixed(2)}% voted, {QUORUM * 100}% needed</span>
          </div>
          <div className="relative h-3 rounded-full bg-[#1b1c1f] overflow-hidden flex" role="img" aria-label={`${bars.map((b) => `${share(b.votes).toFixed(1)}% ${b.key.toLowerCase()}`).join(", ")} of all tokens`}>
            {bars.map((b) => <div key={b.key} className={`h-full ${b.color}`} style={{ width: `${share(b.votes)}%` }} />)}
            <div className="absolute inset-y-0 w-0.5 bg-white" style={{ left: `${QUORUM * 100}%` }} />
          </div>
          <p className="text-xs text-[#a1a1aa] mt-1.5">
            {p.finalized ? "The result is final." : p.open ? `Voting ends about ${fmtDate(endsAt)}` : "Voting has ended. The result still needs to be recorded."}
            {!p.finalized && p.pendingSignedVotes > 0 ? ` · ${p.pendingSignedVotes} signed vote${p.pendingSignedVotes === 1 ? "" : "s"} waiting for the platform to submit` : ""}
          </p>
        </div>

        {viewer && p.open && (
          <p className="text-sm text-[#d4d4d8]">
            {viewer.votingWeight > 0
              ? `Your voting power: ${viewer.votingWeight.toLocaleString()} tokens (${share(viewer.votingWeight).toFixed(2)}%). `
              : "Your wallet held no tokens when this was proposed, so you cannot vote. "}
            {viewer.hasVotedOnChain ? `You voted ${choiceName(viewer.choice)}.` : ""}
            {waiting ? `You signed a ${choiceName(viewer.signedVote.support)} vote. It counts once the platform submits it. You can also vote on-chain yourself.` : ""}
          </p>
        )}

        {eligible && (
          <div className="space-y-2">
            {p.signingOpen && !viewer.signedVote && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#a1a1aa] w-32">Vote for free</span>
                {CHOICES.map((c) => (
                  <button key={c.support} disabled={!!busy} onClick={() => signVote(c.support)} className={c.support === 1 ? primaryBtn : ghostBtn}>
                    {c.support === 1 && <Vote className="inline w-4 h-4 mr-1.5" />}{c.label}
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#a1a1aa] w-32">Vote on-chain (small fee)</span>
              {CHOICES.map((c) => (
                <button key={c.support} disabled={!!busy} onClick={() => voteOnChain(c.support)} className={ghostBtn}>{c.label}</button>
              ))}
            </div>
          </div>
        )}

        {!isAdmin && wallet && p.finalizable && (
          <button disabled={!!busy} onClick={closeVote} className={primaryBtn}>{busy === "close" ? "Recording…" : "Record the result (small fee)"}</button>
        )}

        {isAdmin && !p.finalized && (
          <div className="rounded-xl border border-[#2c2d31] bg-[#1b1c1f] p-3.5 space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#a1a1aa]">Platform actions</p>
            <div className="flex flex-wrap gap-2">
              {p.open && list.signedVoting && (
                <button disabled={!!busy || p.pendingSignedVotes === 0} onClick={() => run("relay", () => governanceAPI.relayVotes(p.proposalId), (r) => `Submitted ${r.data.relayed} signed votes (${r.data.counted} counted).`)} className={primaryBtn}>
                  {busy === "relay" ? "Submitting…" : `Submit ${p.pendingSignedVotes} signed vote${p.pendingSignedVotes === 1 ? "" : "s"}`}
                </button>
              )}
              <button disabled={!!busy || !(p.finalizable || p.pendingSignedVotes > 0)} onClick={() => run("finalize", () => governanceAPI.finalize(p.proposalId), (r) => `Result: ${r.data.status}.`)} className={ghostBtn}>
                {busy === "finalize" ? "Finalizing…" : "Finalize vote"}
              </button>
            </div>
            {!p.finalizable && <p className="text-xs text-[#a1a1aa]">The platform cannot end a vote early. Finalizing works once voting time ends, or the result can no longer change.</p>}
          </div>
        )}

        <Message msg={msg} />
      </div>
    </Card>
  );
}
