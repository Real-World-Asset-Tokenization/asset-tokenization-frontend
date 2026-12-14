import { useCallback, useEffect, useState } from "react";
import { ethers } from "ethers";
import { Building2, CheckCircle2, AlertTriangle, RefreshCw, Gavel, Vote, Wallet } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useCurrency } from "../../context/CurrencyContext";
import { resolveUserWallet } from "../../lib/walletResolver";
import { salesAPI } from "../../lib/api";
import { notifyVotesChanged } from "../../lib/useVotesWaiting";
import { getContracts, trackTxGas } from "../../services/contractService";
import { useMarketplaceData } from "../../lib/marketplaceData";
import { Card, Badge, Skeleton, ActionButton, Stat, fmtDate } from "../ui/dash";
import SaleOfferCard from "./SaleOfferCard";

const TONE = { Pending: "warn", Voting: "info", Approved: "good", Rejected: "bad", Settled: "good", Cancelled: "muted" };
// Platform rules for selling a whole property (Companies Act No. 7 of 2007, Section 143): at least 75% of
// ALL tokens must vote yes within a fixed 7-day voting period. Must match PropertySale.sol.
export const VOTING_DAYS = 7;
export const APPROVAL_PERCENT = 75;
const inputCls = "w-full px-4 py-3 rounded-xl border border-[#2c2d31] bg-[#1b1c1f] text-white font-semibold tabular-nums outline-none focus:border-[#1fe06f]";
const btn = "px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed";
const primaryBtn = `${btn} bg-indigo-600 hover:bg-indigo-500 text-white`;
const ghostBtn = `${btn} border border-[#2c2d31] bg-[#1b1c1f] hover:bg-[#2c2d31] text-white`;

const messageOf = (err) => err?.response?.data?.message || err.reason || err.shortMessage || err.message || "Something went wrong";

/**
 * Whole-property sale & buyout voting panel.
 * Can be rendered standalone on /sales or embedded in Marketplace / AssetDetail.
 */
export default function WholeAssetSalesSection({ fixedTokenId = null, assets: passedAssets = null, compact = false }) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const wallet = resolveUserWallet(user);
  const { formatMUSD } = useCurrency();
  const marketData = useMarketplaceData({ wallet });
  const assets = passedAssets ?? marketData.assets;
  const [offers, setOffers] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setError("");
      setOffers((await salesAPI.list()).data.data);
    } catch (err) {
      setOffers([]);
      setError(messageOf(err));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const visibleOffers = offers == null
    ? null
    : fixedTokenId != null
      ? offers.filter((o) => Number(o.assetId) === Number(fixedTokenId))
      : offers;

  return (
    <div className="space-y-5">
      {!compact && (
        <div className="rounded-2xl border border-[#2c2d31] bg-[#232427] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Gavel className="w-5 h-5 text-[#1fe06f]" />
              How whole-property sales work
            </h2>
            <p className="text-sm text-[#a1a1aa] max-w-3xl">
              Instead of buying tokens one by one, a buyer can place an escrow offer for the entire property. Token holders vote yes or no with a free signature: no gas, the platform submits the votes for them. Voting stays open for 7 days. If at least 75% of all tokens vote yes (Companies Act No. 7 of 2007, Section 143), the property transfers and every holder is paid proportionally. Tokens that do not vote never count as yes.
            </p>
          </div>
          <ActionButton onClick={load} icon={RefreshCw}>Refresh offers</ActionButton>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-amber-300 flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          {error}
        </p>
      )}

      {!isAdmin && <MakeOffer assets={assets} wallet={wallet} fixedTokenId={fixedTokenId} onDone={load} />}

      {visibleOffers === null ? (
        <div className="space-y-4">
          <Skeleton className="h-48 rounded-2xl" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      ) : visibleOffers.length === 0 ? (
        <Card
          title="No whole-property sale offers yet"
          subtitle={fixedTokenId != null
            ? "No one has offered to buy this entire property yet. You can submit an offer above."
            : "When a buyer offers to buy a whole property it will appear here for token holders to vote on."}
        />
      ) : (
        <div className="space-y-4">
          <OffersBoard offers={visibleOffers} wallet={wallet} isAdmin={isAdmin} formatMUSD={formatMUSD} onChanged={load} grouped={fixedTokenId == null} />
        </div>
      )}
    </div>
  );
}

/**
 * Whole-property sale offers that are open for voting right now, with the same vote buttons as the
 * Property Sales page. Shown on the Property Votes page so every open vote is in one place.
 */
export function OpenSaleVotes() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const wallet = resolveUserWallet(user);
  const { formatMUSD } = useCurrency();
  const [offers, setOffers] = useState(null);

  const load = useCallback(async () => {
    try { setOffers((await salesAPI.list()).data.data.filter((o) => o.statusLabel === "Voting")); }
    catch { setOffers([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!offers?.length) return null;
  return (
    <section aria-label="Property sale votes" className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-white">Property sale votes</h2>
        <p className="text-sm text-[#a1a1aa]">A buyer has offered to buy a whole property. The sale goes ahead only if at least 75% of ALL tokens vote yes within 7 days (Companies Act No. 7 of 2007, Section 143).</p>
      </div>
      {offers.map((offer) => (
        <SaleOfferCard key={offer.offerId} offer={offer} wallet={wallet} isAdmin={isAdmin} formatMUSD={formatMUSD} onChanged={load} />
      ))}
    </section>
  );
}

const TABS = [
  { key: "all", label: "All offers" },
  { key: "mine", label: "Sent by me" },
  { key: "voting", label: "Open for voting" },
];

/** The offers, grouped by property so it is always clear which land each one is about. */
function OffersBoard({ offers, wallet, isAdmin, formatMUSD, onChanged, grouped }) {
  const [tab, setTab] = useState("all");
  const mine = (o) => !!wallet && o.buyer.toLowerCase() === wallet.toLowerCase();
  const now = Date.now() / 1000;
  const isVoting = (o) => o.statusLabel === "Voting" && o.votingEndsAt > now;
  const counts = { all: offers.length, mine: offers.filter(mine).length, voting: offers.filter(isVoting).length };
  const shown = offers.filter((o) => (tab === "mine" ? mine(o) : tab === "voting" ? isVoting(o) : true));

  const groups = [];
  for (const o of shown) {
    let g = groups.find((x) => x.assetId === o.assetId);
    if (!g) { g = { assetId: o.assetId, name: o.assetName, location: o.location, offers: [] }; groups.push(g); }
    g.offers.push(o);
  }

  return (
    <div className="space-y-5">
      {grouped && (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          <Stat label="Properties with offers" value={new Set(offers.map((o) => o.assetId)).size.toLocaleString()} icon={Building2} />
          <Stat label="Offers" value={counts.all.toLocaleString()} />
          <Stat label="Sent by me" value={counts.mine.toLocaleString()} />
          <Stat label="Open for voting" value={counts.voting.toLocaleString()} tone={counts.voting ? "up" : undefined} />
        </div>
      )}

      {grouped && (
        <div role="tablist" aria-label="Filter offers" className="inline-flex flex-wrap gap-1 rounded-full bg-[#1b1c1f] p-1">
          {TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
              className={`px-4 py-1.5 rounded-full text-sm font-semibold cursor-pointer ${tab === t.key ? "bg-[#1fe06f] text-[#06130b]" : "text-[#d4d4d8] hover:text-white"}`}>
              {t.label} <span className="opacity-70">({counts[t.key]})</span>
            </button>
          ))}
        </div>
      )}

      {groups.length === 0 ? (
        <Card title="Nothing here" subtitle={tab === "mine" ? "You have not sent an offer yet. Use the form above to offer to buy a whole property." : "No offers are open for voting right now."} />
      ) : (
        groups.map((g) => (
          <section key={g.assetId} aria-label={g.name} className="space-y-3">
            {grouped && (
              <h2 className="flex flex-wrap items-baseline gap-x-3 text-lg font-bold text-white">
                <span>{g.name}</span>
                {g.location && <span className="text-sm font-normal text-[#a1a1aa]">{g.location}</span>}
                <span className="text-sm font-normal text-[#8e8f98]">{g.offers.length} offer{g.offers.length === 1 ? "" : "s"}</span>
              </h2>
            )}
            {g.offers.map((offer) => (
              <SaleOfferCard key={offer.offerId} offer={offer} wallet={wallet} isAdmin={isAdmin} formatMUSD={formatMUSD} onChanged={onChanged} />
            ))}
          </section>
        ))
      )}
    </div>
  );
}

function MakeOffer({ assets, wallet, fixedTokenId, onDone }) {
  const { formatMUSD } = useCurrency();
  const [assetId, setAssetId] = useState(fixedTokenId != null ? String(fixedTokenId) : "");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState({ type: "", text: "" });

  useEffect(() => {
    if (fixedTokenId != null) setAssetId(String(fixedTokenId));
    else if (!assetId && assets.length) setAssetId(String(assets[0].tokenId));
  }, [assets, assetId, fixedTokenId]);

  const amount = Number(price);
  const valid = assetId && amount > 0 && wallet;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid) return;
    setMsg({ type: "", text: "" });
    try {
      setBusy("approve");
      const { saleContract, paymentTokenContract, addrs, runner } = await getContracts(true);
      if (!saleContract) throw new Error("PropertySale is not deployed. Redeploy the contracts.");
      const signer = await runner.getAddress();
      const base = ethers.parseUnits(amount.toFixed(6), 6);
      if ((await paymentTokenContract.balanceOf(signer)) < base) throw new Error("Your wallet does not hold enough mUSD to escrow this offer.");
      if ((await paymentTokenContract.allowance(signer, addrs.propertySaleAddress)) < base) {
        await (await paymentTokenContract.approve(addrs.propertySaleAddress, base)).wait();
      }
      setBusy("offer");
      const receipt = await (await saleContract.createOffer(assetId, addrs.paymentTokenAddress, base, VOTING_DAYS * 86400)).wait();
      trackTxGas(receipt.hash, "SaleOffer", signer, "Investor", assetId).catch(() => {});
      setMsg({ type: "ok", text: `Offer sent. ${formatMUSD(amount)} is held in escrow until the platform opens voting.` });
      setPrice("");
      onDone();
    } catch (err) {
      setMsg({ type: "err", text: messageOf(err) });
    } finally {
      setBusy("");
    }
  };

  return (
    <Card title="Offer to buy a whole property" subtitle="Your offer price is held in escrow. If the vote fails or is cancelled, you can withdraw your mUSD.">
      {!wallet ? (
        <p className="text-sm text-[#a1a1aa] flex items-center gap-2"><Wallet className="w-4 h-4" /> Link your wallet first (Connect wallet in the top bar).</p>
      ) : !assets.length ? (
        <p className="text-sm text-[#a1a1aa]">No tokenized properties are available yet.</p>
      ) : (
        <form onSubmit={submit} className={`grid gap-3 items-end ${fixedTokenId != null ? "md:grid-cols-[1fr_160px_auto]" : "md:grid-cols-[1fr_220px_160px_auto]"}`}>
          {fixedTokenId == null && (
            <label className="text-xs text-[#a1a1aa]">Property
              <select value={assetId} onChange={(e) => setAssetId(e.target.value)} disabled={!!busy} className={`${inputCls} mt-1`}>
                {assets.map((a) => <option key={a.tokenId} value={a.tokenId}>{a.name}</option>)}
              </select>
            </label>
          )}
          <label className="text-xs text-[#a1a1aa]">Offer price for whole property (mUSD)
            <input type="number" min="0.01" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. 50000" disabled={!!busy} required className={`${inputCls} mt-1`} />
          </label>
          <div className="text-xs text-[#a1a1aa]">Voting period
            <p className={`${inputCls} mt-1`}>{VOTING_DAYS} days (fixed)</p>
          </div>
          <button type="submit" disabled={!valid || !!busy} className={`${primaryBtn} py-3`}>
            {busy === "approve" ? "Approve in MetaMask…" : busy === "offer" ? "Confirm in MetaMask…" : "Submit buyout offer"}
          </button>
        </form>
      )}
      {msg.text && (
        <p role={msg.type === "err" ? "alert" : "status"} className={`mt-3 text-sm flex gap-2 ${msg.type === "err" ? "text-rose-300" : "text-emerald-300"}`}>
          {msg.type === "err" ? <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> : <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}{msg.text}
        </p>
      )}
    </Card>
  );
}
