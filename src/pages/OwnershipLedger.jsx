import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CheckCircle2, XCircle, Search, RefreshCw, Link2, Users, ArrowRightLeft, Hash } from "lucide-react";
import { Badge, Card, Empty, PageHeader, Skeleton, Stat, fmtDate, pageClass } from "../components/ui/dash";
import { fetchAssets } from "../services/apiService";
import { ledgerAPI } from "../lib/api";

const short = (v, head = 6, tail = 4) => (v && v.length > head + tail + 2 ? `${v.slice(0, head)}…${v.slice(-tail)}` : v);
const ZERO = "0x0000000000000000000000000000000000000000";
const who = (addr) => (addr === ZERO ? "Platform (new tokens)" : short(addr));
const errText = (e) => e?.response?.data?.message || e?.message || "Request failed";
const when = (ts) => `${fmtDate(ts * 1000)} ${new Date(ts * 1000).toLocaleTimeString()}`;

const CHECKS = [
  ["balancesMatchChain", "Every holder's balance matches the token contract"],
  ["supplyConserved", "Balances add up to the total shares"],
  ["noOverspend", "No transfer moved more than the sender owned"],
  ["hashChainValid", "Every record is linked to the one before it"],
];

function Verdict({ ok, yes = "Verified", no = "Not verified" }) {
  return ok ? <Badge tone="good">{yes}</Badge> : <Badge tone="bad">{no}</Badge>;
}

function Failure({ message, onRetry }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
      <span>{message}</span>
      {onRetry && <button onClick={onRetry} className="font-semibold underline">Retry</button>}
    </div>
  );
}

export default function OwnershipLedger() {
  const { assetId } = useParams();
  const navigate = useNavigate();

  const [assets, setAssets] = useState([]);
  const [assetsError, setAssetsError] = useState("");
  const [ledger, setLedger] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [wallet, setWallet] = useState("");

  const [txHash, setTxHash] = useState("");
  const [txResult, setTxResult] = useState(null);
  const [txLoading, setTxLoading] = useState(false);
  const [txError, setTxError] = useState("");

  useEffect(() => {
    fetchAssets()
      .then((list) => setAssets(list.filter((a) => a.blockchainAssetId)))
      .catch((e) => setAssetsError(errText(e)));
  }, []);

  const load = useCallback(async () => {
    if (!assetId) { setLedger(null); return; }
    setLoading(true); setError(""); setWallet("");
    try {
      setLedger((await ledgerAPI.getAsset(assetId)).data.data);
    } catch (e) {
      setLedger(null); setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [assetId]);

  useEffect(() => { load(); }, [load]);

  const verify = async (e) => {
    e.preventDefault();
    setTxLoading(true); setTxError(""); setTxResult(null);
    try {
      setTxResult((await ledgerAPI.verifyTx(txHash.trim())).data.data);
    } catch (err) {
      setTxError(errText(err));
    } finally {
      setTxLoading(false);
    }
  };

  const entries = ledger ? ledger.entries.filter((en) => !wallet || en.from === wallet || en.to === wallet).slice().reverse() : [];
  const assetName = assets.find((a) => String(a.blockchainAssetId) === String(assetId))?.name;

  return (
    <div className={pageClass}>
      <PageHeader
        title="Ownership Ledger"
        subtitle="Who owns each property's tokens, and proof of every transfer. This is rebuilt from the blockchain itself, not from our database, so you can check it independently."
        actions={assetId && (
          <button onClick={load} disabled={loading} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#1b2440] bg-[#0e1426] hover:bg-[#141c33] text-white font-semibold text-sm disabled:opacity-50">
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />Refresh
          </button>
        )}
      />

      <Card title="Property" subtitle="Choose a property to see its owners and transfer history.">
        {assetsError && <Failure message={assetsError} />}
        <label htmlFor="ledger-asset" className="sr-only">Property</label>
        <select
          id="ledger-asset"
          value={assetId || ""}
          onChange={(e) => navigate(e.target.value ? `/ledger/${e.target.value}` : "/ledger")}
          className="w-full sm:w-96 rounded-xl border border-[#1b2440] bg-[#0e1426] px-3 py-2.5 text-sm text-white"
        >
          <option value="">Select a property…</option>
          {assets.map((a) => <option key={a.blockchainAssetId} value={a.blockchainAssetId}>{a.name} (on-chain #{a.blockchainAssetId})</option>)}
        </select>
        {!assetsError && assets.length === 0 && <Empty>No property has been registered on the blockchain yet.</Empty>}
      </Card>

      {assetId && error && <Failure message={error} onRetry={load} />}

      {assetId && loading && !ledger && (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}
        </div>
      )}

      {ledger && (
        <>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
            <Stat label="Integrity" icon={ledger.verified ? CheckCircle2 : XCircle} tone={!ledger.isTokenized ? undefined : ledger.verified ? "up" : "down"}
              value={!ledger.isTokenized ? "Not tokenized" : ledger.verified ? "Verified" : "Mismatch"} note={assetName ? `${assetName} · on-chain #${ledger.assetId}` : `Property #${ledger.assetId}`} />
            <Stat label="Owners" icon={Users} value={ledger.holderCount.toLocaleString()} note="Wallets holding tokens" />
            <Stat label="Transactions" icon={ArrowRightLeft} value={ledger.transactionCount.toLocaleString()} note="Recorded on-chain" />
            <Stat label="Total shares" icon={Hash} value={Number(ledger.totalShares).toLocaleString()} note={ledger.isTokenized ? "Fixed at tokenization" : "Not tokenized yet"} />
          </div>

          {!ledger.isTokenized && (
            <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              This property has not been tokenized on the blockchain yet, so there are no owners or transfers to show.
            </p>
          )}

          <Card title="How this was checked" subtitle="Each check is recomputed from the chain every time you open this page.">
            <ul className="grid sm:grid-cols-2 gap-2.5">
              {CHECKS.map(([key, label]) => (
                <li key={key} className="flex items-start gap-2.5 text-sm text-[#c3cae2]">
                  {ledger.checks[key]
                    ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-300" aria-label="Passed" />
                    : <XCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-300" aria-label="Failed" />}
                  {label}
                </li>
              ))}
            </ul>
            {ledger.problems.length > 0 && <div className="mt-3"><Failure message={ledger.problems.join(" · ")} /></div>}
            <p className="mt-4 text-xs text-[#6b7599] break-all">
              Ledger fingerprint: <span className="font-mono">{ledger.headHash}</span>. It changes if any past record is altered.
            </p>
          </Card>

          <Card title="Current owners" subtitle="Click a wallet to see only its transfers.">
            {ledger.holders.length === 0 ? <Empty>No one holds tokens for this property yet.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-[0.08em] text-[#98a2c3]">
                      <th className="py-2 pr-3 font-semibold">Wallet</th>
                      <th className="py-2 pr-3 font-semibold text-right">Tokens</th>
                      <th className="py-2 pr-3 font-semibold text-right">Share</th>
                      <th className="py-2 font-semibold">On-chain check</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.holders.map((h) => (
                      <tr key={h.address} className="border-t border-[#1b2440]">
                        <td className="py-2.5 pr-3">
                          <button onClick={() => setWallet(wallet === h.address ? "" : h.address)} title={h.address}
                            className={`font-mono hover:underline ${wallet === h.address ? "text-emerald-300" : "text-white"}`}>{short(h.address, 8, 6)}</button>
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-white">{Number(h.balance).toLocaleString()}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-[#c3cae2]">{h.percent.toFixed(2)}%</td>
                        <td className="py-2.5"><Verdict ok={h.verified} yes="Matches contract" no={`Contract says ${Number(h.onChainBalance).toLocaleString()}`} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card
            title="Transaction history"
            subtitle={wallet ? `Showing transfers involving ${short(wallet, 8, 6)}.` : "Newest first. Every entry is linked to the previous one."}
            action={wallet && <button onClick={() => setWallet("")} className="text-sm font-semibold text-[#c3cae2] hover:text-white">Show all</button>}
          >
            {entries.length === 0 ? <Empty>No transfers recorded{wallet ? " for this wallet" : " yet"}.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-[0.08em] text-[#98a2c3]">
                      <th className="py-2 pr-3 font-semibold">#</th>
                      <th className="py-2 pr-3 font-semibold">Type</th>
                      <th className="py-2 pr-3 font-semibold">From → To</th>
                      <th className="py-2 pr-3 font-semibold text-right">Tokens</th>
                      <th className="py-2 pr-3 font-semibold">When</th>
                      <th className="py-2 font-semibold">Transaction</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((en) => (
                      <tr key={en.hash} className="border-t border-[#1b2440]">
                        <td className="py-2.5 pr-3 tabular-nums text-[#98a2c3]">{en.seq}</td>
                        <td className="py-2.5 pr-3"><Badge tone={en.type === "Transfer" ? "info" : en.type === "Mint" ? "good" : "warn"}>{en.type}</Badge></td>
                        <td className="py-2.5 pr-3 font-mono text-[#c3cae2]" title={`${en.from} → ${en.to}`}>{who(en.from)} → {who(en.to)}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-white">{Number(en.amount).toLocaleString()}</td>
                        <td className="py-2.5 pr-3 text-[#c3cae2] whitespace-nowrap">{when(en.timestamp)}</td>
                        <td className="py-2.5">
                          <button onClick={() => { setTxHash(en.txHash); document.getElementById("verify-tx")?.scrollIntoView({ behavior: "smooth" }); }}
                            title="Use this hash in the checker below" className="font-mono text-white hover:underline">{short(en.txHash, 8, 6)}</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      <section id="verify-tx">
        <Card title="Verify a transaction" subtitle="Paste any transaction hash. We read it from the blockchain and check it against the ownership ledger.">
          <form onSubmit={verify} className="flex flex-col sm:flex-row gap-2.5">
            <label htmlFor="tx-hash" className="sr-only">Transaction hash</label>
            <input id="tx-hash" value={txHash} onChange={(e) => setTxHash(e.target.value)} placeholder="0x…" spellCheck={false}
              className="flex-1 min-w-0 rounded-xl border border-[#1b2440] bg-[#0e1426] px-3 py-2.5 text-sm font-mono text-white placeholder:text-[#6b7599]" />
            <button type="submit" disabled={txLoading || !txHash.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm disabled:opacity-50">
              <Search className="w-4 h-4" />{txLoading ? "Checking…" : "Verify"}
            </button>
          </form>

          {txError && <div className="mt-3"><Failure message={txError} /></div>}
          {txResult && !txResult.found && <p className="mt-3 text-sm text-amber-300">This transaction was not found on the chain this platform uses.</p>}
          {txResult?.found && (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Verdict ok={txResult.verified} yes="Verified and recorded" no="Not verified" />
                <Badge tone={txResult.success ? "good" : "bad"}>{txResult.success ? "Succeeded on-chain" : "Failed on-chain"}</Badge>
                <span className="text-sm text-[#98a2c3]">Block {txResult.blockNumber.toLocaleString()} · {txResult.confirmations.toLocaleString()} confirmation{txResult.confirmations === 1 ? "" : "s"} · {when(txResult.timestamp)}</span>
              </div>
              {!txResult.touchesAssetToken ? (
                <Empty>This transaction exists but did not move any property tokens, so it is not part of an ownership ledger.</Empty>
              ) : (
                <ul className="space-y-2">
                  {txResult.transfers.map((t, i) => (
                    <li key={i} className="rounded-xl border border-[#1b2440] bg-[#0e1426] px-4 py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2 text-white">
                        <Badge tone={t.type === "Transfer" ? "info" : t.type === "Mint" ? "good" : "warn"}>{t.type}</Badge>
                        <span className="tabular-nums font-semibold">{Number(t.amount).toLocaleString()} tokens</span>
                        <span className="text-[#98a2c3]">of property #{t.assetId}</span>
                      </div>
                      <p className="mt-1.5 font-mono text-[#c3cae2] break-all">{who(t.from)} → {who(t.to)}</p>
                      <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[#98a2c3]">
                        <Link2 className="w-3.5 h-3.5" />
                        {t.recorded ? `Ledger entry #${t.ledgerSeq}` : "Not found in the ledger"}
                        {t.recorded && !t.ledgerVerified && <span className="text-rose-300">· that ledger has a mismatch</span>}
                        {t.entryHash && <span className="font-mono">· {short(t.entryHash, 10, 6)}</span>}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}
