import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ethers } from "ethers";
import {
  Tag, Coins, Layers, Store, AlertTriangle, CheckCircle2, X,
  RefreshCw, Gavel, Search,
} from "lucide-react";
import { getContracts, trackTxGas, getPaymentTokenBalance } from "../services/contractService";
import { ordersAPI } from "../lib/api";
import { useRole } from "../context/RoleContext";
import { gapInfo } from "../components/market/InvestorViews";
import { loadMyTrades } from "../services/tokenSales";
import { useAllTrades } from "../lib/useAllTrades";
import { AssetDetail } from "../components/AssetExplorer";
import MarketWatch from "../components/market/MarketWatch";
import MarketOverview from "../components/market/MarketOverview";
import WholeAssetSalesSection from "../components/market/WholeAssetSalesSection";
import { InvestorShop } from "../components/market/InvestorShop";
import { useCurrency } from "../context/CurrencyContext";
import { useAuth } from "../context/AuthContext";
import { resolveUserWallet } from "../lib/walletResolver";
import { useMarketplaceData, isActiveOffer, sellerKind } from "../lib/marketplaceData";
import { ActionButton, Stat, Badge, SellerTag, cardClass, pageClass, fmtDate } from "../components/ui/dash";

// How far a price may stray from the approved reference price before we warn.
const PRICE_WARNING_RATIO = 0.5;

const TABS = [
  ["properties", "Properties"],
  ["market", "Market"],
  ["offers", "All offers"],
  ["mine", "My orders"],
  ["asset-sales", "Whole property"],
];

export default function Marketplace() {
  const { assetId: detailAssetId } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { formatMUSD, convert } = useCurrency();
  const { user } = useAuth();
  const { isInvestor } = useRole();
  const wallet = resolveUserWallet(user);
  const data = useMarketplaceData({ wallet });
  const [cash, setCash] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setCash(null);
    if (wallet) {
      getPaymentTokenBalance(wallet).then((b) => { if (!cancelled) setCash(b); }).catch(() => {});
    }
    return () => { cancelled = true; };
  }, [wallet]);

  const { assets, listings, reference, feeBps, assetsLoading, listingsLoading, assetsError, listingsError, reload, loadListings } = data;
  const rawTab = params.get("tab");
  const normalizedTab = rawTab === "browse" || rawTab === "deals" ? "properties" : rawTab === "purchases" ? "mine" : rawTab;
  const tab = TABS.some(([k]) => k === normalizedTab) ? normalizedTab : "properties";
  const setTab = (k) => {
    const next = new URLSearchParams(params);
    next.set("tab", k);
    setParams(next, { replace: true });
  };

  // Older links used ?sellAsset=<database id>; send them to the sell page.
  useEffect(() => {
    const legacy = params.get("sellAsset");
    if (!legacy || assetsLoading) return;
    const a = assets.find((x) => String(x.assetId) === legacy);
    navigate(`/marketplace/sell${a ? `?asset=${a.tokenId}` : ""}`, { replace: true });
  }, [params, assets, assetsLoading, navigate]);

  const byToken = useMemo(() => new Map(assets.map((a) => [Number(a.tokenId), a])), [assets]);
  const refUsd = (tokenId) => (reference[Number(tokenId)] != null ? Number(convert(reference[Number(tokenId)], "LKR", "USD").toFixed(2)) : null);
  const gapOf = (tokenId, price) => { const r = refUsd(tokenId); return r && price > 0 ? price / r - 1 : null; };
  const mineFilter = (o) => wallet && o.seller.toLowerCase() === wallet;

  // Only offers for properties that exist on the current chain.
  const known = listings.filter((o) => byToken.has(Number(o.assetId)));
  const active = known.filter(isActiveOffer);
  const myOffers = known.filter(mineFilter);
  const myOpenCount = myOffers.filter(isActiveOffer).length;
  const forSale = new Set(active.map((o) => Number(o.assetId)));
  const holdings = assets.filter((a) => (a.ownership?.viewerBalance || 0) > 0);

  // Trade history for the market watch; reloads when any offer changes.
  const offersKey = listings.map((l) => `${l.listingId}:${l.amount}:${l.status}`).join(",");
  const market = useAllTrades(offersKey);

  // Wallet's completed purchases & sales from on-chain events.
  const [trades, setTrades] = useState(null);
  const [tradesError, setTradesError] = useState("");
  const loadTrades = useCallback(async () => {
    if (!wallet) { setTrades([]); return; }
    try {
      setTradesError("");
      setTrades(await loadMyTrades(wallet));
    } catch {
      setTradesError("Your trade history could not be loaded from the blockchain.");
      setTrades([]);
    }
  }, [wallet]);
  useEffect(() => { loadTrades(); }, [loadTrades, listings]);

  // ----- buy -----
  const [selected, setSelected] = useState(null);
  const [buying, setBuying] = useState(false);
  const [buyStep, setBuyStep] = useState("");
  const [txHash, setTxHash] = useState("");
  const [buyError, setBuyError] = useState("");
  const reviewPurchase = (offer) => { setBuyError(""); setBuyStep(""); setTxHash(""); setSelected(offer); };

  const handleBuy = async (listing) => {
    try {
      setBuyError(""); setBuying(true); setBuyStep("approving");
      const { tokenMarketplaceContract, paymentTokenContract, addrs, runner } = await getContracts(true);
      const signer = await runner.getAddress();
      if (signer.toLowerCase() === listing.seller.toLowerCase()) throw new Error("You cannot buy your own offer.");
      if (!Number.isSafeInteger(listing.amount) || listing.amount <= 0) throw new Error("Choose a positive whole number of tokens.");

      if (listing.kind === "signed") {
        const follows = Boolean(listing.follow);
        const limit = follows ? (BigInt(listing.pricePerTokenBase) * 102n) / 100n : BigInt(listing.pricePerTokenBase);
        const cost = limit * BigInt(listing.amount);
        const fillName = follows ? "fillFollowOrder" : "fillSignedOrder";
        const fill = () => (follows
          ? tokenMarketplaceContract.fillFollowOrder(listing.order, listing.signature, listing.amount, limit)
          : tokenMarketplaceContract.fillSignedOrder(listing.order, listing.signature, listing.amount));
        const allowance = await paymentTokenContract.allowance(signer, addrs.tokenMarketplaceAddress);
        const canPermit = tokenMarketplaceContract.interface.hasFunction(`${fillName}WithPermit`) && paymentTokenContract.interface.hasFunction("permit");
        let signedTx;
        if (allowance >= cost) {
          setBuyStep("purchasing");
          signedTx = await fill();
        } else if (canPermit) {
          const chainId = (await runner.provider.getNetwork()).chainId;
          const deadline = Math.floor(Date.now() / 1000) + 3600;
          const permitSignature = ethers.Signature.from(await runner.signTypedData(
            { name: await paymentTokenContract.name(), version: "1", chainId, verifyingContract: addrs.paymentTokenAddress },
            { Permit: [
              { name: "owner", type: "address" }, { name: "spender", type: "address" }, { name: "value", type: "uint256" },
              { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" },
            ] },
            { owner: signer, spender: addrs.tokenMarketplaceAddress, value: cost, nonce: await paymentTokenContract.nonces(signer), deadline },
          ));
          setBuyStep("purchasing");
          signedTx = follows
            ? await tokenMarketplaceContract.fillFollowOrderWithPermit(
              listing.order, listing.signature, listing.amount, limit, deadline, permitSignature.v, permitSignature.r, permitSignature.s,
            )
            : await tokenMarketplaceContract.fillSignedOrderWithPermit(
              listing.order, listing.signature, listing.amount, deadline, permitSignature.v, permitSignature.r, permitSignature.s,
            );
        } else {
          await (await paymentTokenContract.approve(addrs.tokenMarketplaceAddress, cost)).wait();
          setBuyStep("purchasing");
          signedTx = await fill();
        }
        const signedReceipt = await signedTx.wait();
        setTxHash(signedReceipt.hash); setBuyStep("done");
        trackTxGas(signedReceipt.hash, "SignedOrderPurchase", signer, "Investor", listing.assetId).catch(() => {});
        reload();
        if (wallet) getPaymentTokenBalance(wallet).then(setCash).catch(() => {});
        return;
      }

      const latest = await tokenMarketplaceContract.getListing(listing.listingId);
      if (Number(latest.status) !== 0 || BigInt(listing.amount) > latest.amount) throw new Error("This offer has changed. Refresh and choose an available quantity.");
      const partial = tokenMarketplaceContract.interface.hasFunction("buyListingAmount");
      if (!partial && BigInt(listing.amount) !== latest.amount) throw new Error("This marketplace deployment only supports buying whole offers.");
      const total = BigInt(listing.pricePerTokenBase) * BigInt(listing.amount);
      if ((await paymentTokenContract.allowance(signer, addrs.tokenMarketplaceAddress)) < total) {
        await (await paymentTokenContract.approve(addrs.tokenMarketplaceAddress, total)).wait();
      }
      setBuyStep("purchasing");
      const tx = partial ? await tokenMarketplaceContract.buyListingAmount(listing.listingId, listing.amount) : await tokenMarketplaceContract.buyListing(listing.listingId);
      const receipt = await tx.wait();
      setTxHash(receipt.hash); setBuyStep("done");
      trackTxGas(receipt.hash, "MarketplacePurchase", signer, "Investor", listing.assetId).catch(() => {});
      reload();
      if (wallet) getPaymentTokenBalance(wallet).then(setCash).catch(() => {});
    } catch (err) {
      setBuyError(err.reason || err.shortMessage || err.message || "Purchase failed");
      setBuyStep("");
    } finally {
      setBuying(false);
    }
  };

  // ----- cancel -----
  const [cancelling, setCancelling] = useState(null);
  const [confirmCancel, setConfirmCancel] = useState(null);
  const [cancelError, setCancelError] = useState("");
  const handleCancel = async (listingId) => {
    setCancelling(listingId); setCancelError("");
    try {
      const { tokenMarketplaceContract } = await getContracts(true);
      const signedOffer = listings.find((o) => o.listingId === listingId && o.kind === "signed");
      if (signedOffer) {
        await (await (signedOffer.follow ? tokenMarketplaceContract.cancelFollowOrder(signedOffer.order) : tokenMarketplaceContract.cancelSignedOrder(signedOffer.order))).wait();
        await ordersAPI.cancel(signedOffer.orderHash).catch(() => {});
      } else {
        await (await tokenMarketplaceContract.cancelListing(listingId)).wait();
      }
      setConfirmCancel(null);
      loadListings();
      return true;
    } catch (err) {
      setCancelError(err.reason || err.shortMessage || err.message || "Cancellation failed");
      return false;
    } finally {
      setCancelling(null);
    }
  };

  const repriceOffer = async (o) => {
    if (!(await handleCancel(o.listingId))) return;
    const a = byToken.get(Number(o.assetId));
    navigate(`${isInvestor ? "/marketplace/sell" : `/owner/release/${o.assetId}`}?asset=${a.tokenId}&amount=${Number(o.amount)}`);
  };

  if (detailAssetId) {
    const detail = assets.find((a) => String(a.assetId) === detailAssetId);
    return (
      <div className={pageClass}>
        {assetsLoading ? <p className="text-[#98a2c3]">Loading asset market…</p>
          : assetsError ? <p role="alert" className="text-amber-300">{assetsError} <button onClick={reload} className="underline">Retry</button></p>
          : detail ? (
            <AssetDetail
              asset={detail}
              listings={listings}
              loadingOffers={listingsLoading}
              offersError={listingsError}
              account={wallet}
              cash={cash}
              feeBps={feeBps}
              buying={buying}
              onBuy={reviewPurchase}
              onRetry={loadListings}
              onReload={reload}
              reference={reference}
            />
          ) : (
            <div className="py-16 text-center">
              <h1 className="text-2xl font-bold mb-3 text-white">Property market not found</h1>
              <Link to="/marketplace" className="text-indigo-300">Back to the exchange</Link>
            </div>
          )}
        {selected && <BuyModal {...{ selected, buying, buyStep, txHash, buyError, handleBuy, formatMUSD, refUsd, gapOf, byToken }} onClose={() => setSelected(null)} />}
      </div>
    );
  }

  return (
    <div className="px-2 sm:px-3 py-3 space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-lg font-bold text-white">Marketplace</h1>
        <div role="tablist" aria-label="Exchange sections">
          {TABS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
              {label}
              {k === "mine" && myOpenCount > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 rounded-full text-xs">{myOpenCount}</span>
              )}
            </button>
          ))}
        </div>
        <p className="ml-auto text-sm text-[#98a2c3]">
          {!wallet ? "Connect your wallet to trade" : <>Balance <span className="font-semibold text-white tabular-nums">{cash == null ? "…" : formatMUSD(cash)}</span></>}
        </p>
        <ActionButton onClick={() => { reload(); market.reload(); }} icon={RefreshCw}>Refresh</ActionButton>
      </div>

      {(assetsError || listingsError) && (
        <p role="alert" className="text-sm text-amber-300 flex flex-wrap gap-2">
          {assetsError || listingsError}
          <button onClick={reload} className="underline">Retry</button>
        </p>
      )}

      {tab === "properties" && (
        <InvestorShop
          assets={assets}
          offers={active}
          reference={reference}
          trades={market.trades}
          loading={assetsLoading || listingsLoading}
          error={assetsError || listingsError}
          onRetry={reload}
          cash={cash}
          wallet={wallet}
        />
      )}

      {tab === "market" && !assetsLoading && !listingsLoading && market.trades != null && assets.length > 0 && (
        <MarketOverview assets={assets} listings={known} trades={market.trades} reference={reference} wallet={wallet} />
      )}

      {tab === "market" && (
        <MarketWatch
          assets={assets}
          trades={market.trades}
          listings={known}
          loading={assetsLoading || listingsLoading}
          error={market.error}
        />
      )}

      {tab === "offers" && (
        <GlobalOrderBook
          offers={active}
          byToken={byToken}
          wallet={wallet}
          loading={listingsLoading}
          formatMUSD={formatMUSD}
          gapOf={gapOf}
          onManage={() => setTab("mine")}
        />
      )}

      {tab === "mine" && (
        <MySales
          {...{ wallet, holdings, active, myOffers, trades, tradesError, byToken, formatMUSD, mineFilter, cancelError, refUsd, repriceOffer, cancelling }}
          loading={assetsLoading || listingsLoading}
          onOpenWholeAsset={() => setTab("asset-sales")}
          cancelAction={(o) => !isActiveOffer(o) ? null : confirmCancel === o.listingId ? (
            <span className="flex gap-2 justify-end">
              <button onClick={() => handleCancel(o.listingId)} disabled={cancelling === o.listingId} className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold disabled:opacity-50">
                {cancelling === o.listingId ? "Stopping…" : "Yes, stop"}
              </button>
              <button onClick={() => setConfirmCancel(null)} className="px-3 py-1.5 rounded-lg border border-[#1b2440] text-xs text-[#c3cae2]">Keep</button>
            </span>
          ) : (
            <button onClick={() => setConfirmCancel(o.listingId)} className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 text-xs font-semibold whitespace-nowrap">
              Stop selling
            </button>
          )}
        />
      )}

      {tab === "asset-sales" && <WholeAssetSalesSection assets={assets} />}

      {selected && (
        <BuyModal
          {...{ selected, buying, buyStep, txHash, buyError, handleBuy, formatMUSD, refUsd, gapOf, byToken }}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function GlobalOrderBook({ offers, byToken, wallet, loading, formatMUSD, gapOf, onManage }) {
  const [sellerType, setSellerType] = useState("all"); // "all" | "owner" | "investor"
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    return offers
      .filter((o) => {
        const a = byToken.get(Number(o.assetId));
        if (sellerType !== "all" && sellerKind(o, a?.ownerWallet) !== sellerType) return false;
        if (query && !`${a?.name || ""} ${a?.location || ""}`.toLowerCase().includes(query.toLowerCase())) return false;
        return true;
      })
      .sort((a, b) => a.pricePerTokenFormatted - b.pricePerTokenFormatted);
  }, [offers, byToken, sellerType, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div role="group" aria-label="Filter order book by seller" className="flex flex-wrap gap-2">
          {[
            ["all", "All"],
            ["owner", "From owner"],
            ["investor", "From investors"],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={sellerType === k}
              onClick={() => setSellerType(k)}
              className={`px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-semibold ${
                sellerType === k ? "border-[#1fe06f]/60 bg-[#1fe06f]/15 text-[#1fe06f]" : "border-[#1b2440] text-[#98a2c3] hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="relative sm:ml-auto">
          <span className="sr-only">Search orders by property</span>
          <Search className="w-4 h-4 text-[#98a2c3] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by property…"
            className="w-full sm:w-56 pl-10 pr-3 py-2 rounded-xl border border-[#1b2440] bg-[#0b1124] text-white text-sm outline-none"
          />
        </label>
      </div>

      <section className={`${cardClass} overflow-hidden`}>
        {loading ? (
          <p className="p-6 text-[#98a2c3]">Loading live order book…</p>
        ) : !filtered.length ? (
          <p className="p-6 text-[#98a2c3]">
            {offers.length ? "No open sell orders match your filter." : "No active sell orders right now."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[600px]">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider text-[#98a2c3] border-b border-[#1b2440]">
                  <th className="px-5 py-3.5">Property</th>
                  <th className="px-5 py-3.5 text-right">Price per token</th>
                  <th className="px-5 py-3.5 text-right">Available</th>
                  <th className="px-5 py-3.5">Seller</th>
                  <th className="px-5 py-3.5 text-right"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((o) => {
                  const a = byToken.get(Number(o.assetId));
                  const gap = gapOf(o.assetId, o.pricePerTokenFormatted);
                  const isMine = Boolean(wallet && o.seller.toLowerCase() === wallet);
                  return (
                    <tr key={o.listingId} className="border-b border-[#1b2440] last:border-0 hover:bg-[#0e1426]">
                      <td className="px-5 py-3.5">
                        <Link to={`/marketplace/assets/${a?.assetId}`} className="font-semibold text-white hover:text-indigo-300">
                          {a?.name || `Token #${o.assetId}`}
                        </Link>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap tabular-nums">
                        <span className="font-semibold text-white">{formatMUSD(o.pricePerTokenFormatted)}</span>
                        {gap != null && (
                          <span className="block text-xs" style={{ color: Math.abs(gap) < 0.01 ? "var(--ink-2)" : gap < 0 ? "var(--down)" : "var(--up)" }}>
                            {gap > 0 ? "▲ +" : gap < 0 ? "▼ " : "– "}{(gap * 100).toFixed(2)}% vs approved value
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right text-white tabular-nums">{Number(o.amount).toLocaleString()}</td>
                      <td className="px-5 py-3.5"><SellerTag kind={sellerKind(o, a?.ownerWallet)} mine={isMine} /></td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {isMine ? (
                          <button type="button" onClick={onManage} className="text-sm font-semibold text-indigo-300 hover:text-indigo-200">
                            Manage
                          </button>
                        ) : (
                          <Link to={`/marketplace/assets/${a?.assetId}`} className="inline-block px-4 py-2 rounded-xl border border-[#29345a] bg-[#0e1426] hover:bg-[#141c33] text-sm font-semibold text-white">
                            Open →
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function offerStatus(o, sold = 0) {
  if (o.status === 1) return ["Sold out", "good"];
  if (o.status === 2) return [sold ? "Stopped · part sold" : "Stopped", "muted"];
  if (!isActiveOffer(o)) return [sold ? "Expired · part sold" : "Expired", "warn"];
  return sold ? ["Partly sold", "good"] : ["For sale", "good"];
}

const short = (addr) => (addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : "—");
const th = "px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-[#98a2c3] whitespace-nowrap";
const td = "px-4 py-3 whitespace-nowrap";

function MySales({ wallet, holdings, active, myOffers, trades, tradesError, loading, byToken, formatMUSD, mineFilter, cancelError, cancelAction, refUsd, repriceOffer, cancelling, onOpenWholeAsset }) {
  const [tradeSide, setTradeSide] = useState("all"); // "all" | "Bought" | "Sold"

  if (!wallet) {
    return (
      <section className={`${cardClass} p-6`}>
        <p className="text-[#98a2c3]">Connect your wallet to manage your sell orders and view your trade history.</p>
      </section>
    );
  }

  const allMyTrades = trades || [];
  const sales = allMyTrades.filter((t) => t.side === "Sold");
  const visibleTrades = tradeSide === "all" ? allMyTrades : allMyTrades.filter((t) => t.side === tradeSide);

  const soldBy = new Map();
  for (const s of sales) {
    const cur = soldBy.get(s.listingId) || { tokens: 0, received: 0 };
    soldBy.set(s.listingId, { tokens: cur.tokens + s.amount, received: cur.received + (s.received || 0) });
  }
  const offers = [...myOffers].sort((a, b) => Number(isActiveOffer(b)) - Number(isActiveOffer(a)) || (b.createdAt || 0) - (a.createdAt || 0));
  const openOffers = offers.filter(isActiveOffer);
  const tokensForSale = openOffers.reduce((s, o) => s + Number(o.amount), 0);
  const tokensSold = sales.reduce((s, t) => s + t.amount, 0);
  const earned = sales.reduce((s, t) => s + (t.received || 0), 0);
  const tradesLoading = trades == null;
  const v = (x, wait = loading) => (wait ? "…" : x);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <Stat label="Open sell offers" icon={Store} value={v(openOffers.length)} />
        <Stat label="Tokens for sale now" icon={Layers} value={v(tokensForSale.toLocaleString())} />
        <Stat label="Tokens sold" icon={Tag} value={v(tokensSold.toLocaleString(), tradesLoading)} />
        <Stat label="Sales earned" icon={Coins} value={v(formatMUSD(earned), tradesLoading)} note="after platform fee" />
      </div>

      <section className={`${cardClass} p-5 sm:p-6`}>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-bold text-white">1. Tokens you can sell</h2>
            <p className="text-sm text-[#98a2c3]">Tokens in your wallet that aren't already listed in an open offer.</p>
          </div>
          <ActionButton to="/marketplace/sell" primary icon={Tag}>Create sell offer</ActionButton>
        </div>
        {loading ? <p className="text-sm text-[#98a2c3]">Reading your balances…</p>
          : !holdings.length ? (
            <p className="text-sm text-[#98a2c3]">Your wallet doesn't hold any property tokens yet. Buy tokens from the Market tab first.</p>
          ) : (
            <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {holdings.map((a) => {
                const held = a.ownership.viewerBalance;
                const offered = active.filter((o) => mineFilter(o) && Number(o.assetId) === Number(a.tokenId)).reduce((s, o) => s + Number(o.amount), 0);
                const free = Math.max(0, held - offered);
                return (
                  <li key={a.tokenId} className="rounded-xl border border-[#1b2440] bg-[#0e1426] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <Link to={`/marketplace/assets/${a.assetId}`} className="font-semibold text-white truncate hover:text-indigo-300">{a.name}</Link>
                      <span className="text-xs text-[#6b7599] shrink-0">#{a.tokenId}</span>
                    </div>
                    <dl className="grid grid-cols-3 gap-2 text-center text-sm">
                      <div><dt className="text-[11px] text-[#6b7599]">You hold</dt><dd className="font-semibold text-white tabular-nums">{held.toLocaleString()}</dd></div>
                      <div><dt className="text-[11px] text-[#6b7599]">For sale</dt><dd className="font-semibold text-amber-300 tabular-nums">{offered.toLocaleString()}</dd></div>
                      <div><dt className="text-[11px] text-[#6b7599]">Free to sell</dt><dd className="font-semibold text-emerald-300 tabular-nums">{free.toLocaleString()}</dd></div>
                    </dl>
                    {free > 0
                      ? <Link to={`/marketplace/sell?asset=${a.tokenId}`} className="block text-center rounded-lg bg-indigo-600 hover:bg-indigo-500 py-2 text-sm font-semibold text-white">Sell these tokens</Link>
                      : <p className="text-center text-xs text-[#98a2c3] py-2">All your tokens are already listed for sale.</p>}
                  </li>
                );
              })}
            </ul>
          )}
      </section>

      <section className={`${cardClass} overflow-hidden`}>
        <div className="px-5 sm:px-6 pt-5">
          <h2 className="text-lg font-bold text-white">2. Your sell offers</h2>
          <p className="text-sm text-[#98a2c3]">Track listed, sold, and remaining tokens for each offer. Stopping an offer removes only the unsold part.</p>
        </div>
        {cancelError && <p role="alert" className="mx-5 sm:mx-6 mt-3 text-sm text-rose-300">{cancelError}</p>}
        {loading ? <p className="p-6 text-[#98a2c3]">Loading offers…</p>
          : !offers.length ? <p className="p-6 text-[#98a2c3]">You haven't listed any tokens yet. Use “Create sell offer” above to list tokens.</p>
          : (
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-sm min-w-[980px]">
                <thead className="border-b border-[#1b2440]"><tr>
                  <th className={th}>Property</th><th className={`${th} text-right`}>Price / token</th><th className={th}>vs approved</th>
                  <th className={`${th} text-right`}>Listed</th><th className={`${th} text-right`}>Sold</th><th className={`${th} text-right`}>Left</th>
                  <th className={`${th} text-right`}>You earned</th><th className={th}>Status</th><th className={th}>Ends</th><th className={th}><span className="sr-only">Action</span></th>
                </tr></thead>
                <tbody>
                  {offers.map((o) => {
                    const sold = soldBy.get(o.listingId) || { tokens: 0, received: 0 };
                    const live = isActiveOffer(o);
                    const left = live ? Number(o.amount) : 0;
                    const listed = Number(o.amount) + sold.tokens;
                    const [label, tone] = offerStatus(o, sold.tokens);
                    return (
                      <tr key={o.listingId} className="border-b border-[#1b2440] last:border-0 hover:bg-[#0e1426]">
                        <td className={td}><span className="block font-semibold text-white">{byToken.get(Number(o.assetId))?.name || `Token #${o.assetId}`}</span><span className="block text-xs text-[#6b7599]">Offer #{o.listingId}</span></td>
                        <td className={`${td} text-right text-white tabular-nums`}>{formatMUSD(o.pricePerTokenFormatted)}</td>
                        <td className={td}>{(() => {
                          const ref = refUsd(o.assetId);
                          if (!live || !ref) return <span className="text-[#6b7599]">—</span>;
                          const gp = o.pricePerTokenFormatted / ref - 1;
                          const gi = gapInfo(gp);
                          return (
                            <span className="flex flex-col items-start gap-1">
                              <span className="text-xs font-semibold" style={{ color: gi.color }}>{gi.label}</span>
                              {Math.abs(gp) >= 0.01 && (
                                <button type="button" disabled={cancelling === o.listingId} onClick={() => repriceOffer(o)} className="text-xs font-semibold text-indigo-300 hover:text-indigo-200 disabled:opacity-50">
                                  {cancelling === o.listingId ? "Stopping…" : `Update to ${formatMUSD(ref)}`}
                                </button>
                              )}
                            </span>
                          );
                        })()}</td>
                        <td className={`${td} text-right text-white tabular-nums`}>{tradesLoading ? "…" : listed.toLocaleString()}</td>
                        <td className={`${td} text-right text-emerald-300 font-semibold tabular-nums`}>{tradesLoading ? "…" : sold.tokens.toLocaleString()}</td>
                        <td className={`${td} text-right tabular-nums ${left ? "text-amber-300 font-semibold" : "text-[#6b7599]"}`}>{left.toLocaleString()}</td>
                        <td className={`${td} text-right text-white tabular-nums`}>{tradesLoading ? "…" : formatMUSD(sold.received)}</td>
                        <td className={td}><Badge tone={tone}>{label}</Badge></td>
                        <td className={`${td} text-[#c3cae2]`}>{!live ? "—" : o.expiresAt ? fmtDate(o.expiresAt * 1000) : "No end date"}</td>
                        <td className={`${td} text-right`}>{cancelAction(o)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
      </section>

      <section className={`${cardClass} overflow-hidden`}>
        <div className="px-5 sm:px-6 pt-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">3. Your trade history</h2>
            <p className="text-sm text-[#98a2c3]">Every token buy and sell executed by your wallet on the blockchain.</p>
          </div>
          <div role="group" aria-label="Filter trade side" className="flex gap-1.5">
            {[["all", "All"], ["Bought", "Bought"], ["Sold", "Sold"]].map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={tradeSide === k}
                onClick={() => setTradeSide(k)}
                className={`px-3 py-1 rounded-full border text-xs font-semibold ${
                  tradeSide === k ? "border-[#1fe06f]/60 bg-[#1fe06f]/15 text-[#1fe06f]" : "border-[#1b2440] text-[#98a2c3] hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {tradesError && <p role="alert" className="mx-5 sm:mx-6 mt-3 text-sm text-amber-300">{tradesError}</p>}
        {tradesLoading ? <p className="p-6 text-[#98a2c3]">Loading trade history…</p>
          : !visibleTrades.length ? <p className="p-6 text-[#98a2c3]">No trades recorded yet.</p>
          : (
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-sm min-w-[780px]">
                <thead className="border-b border-[#1b2440]"><tr>
                  <th className={th}>Date</th><th className={th}>Side</th><th className={th}>Property</th>
                  <th className={`${th} text-right`}>Tokens</th><th className={`${th} text-right`}>Price / token</th>
                  <th className={`${th} text-right`}>Total / Net</th><th className={th}>Counterparty</th><th className={th}>Transaction</th>
                </tr></thead>
                <tbody>
                  {visibleTrades.map((t) => (
                    <tr key={`${t.txHash}-${t.listingId}-${t.side}`} className="border-b border-[#1b2440] last:border-0 hover:bg-[#0e1426]">
                      <td className={`${td} text-[#c3cae2]`}>{t.at.toLocaleString()}</td>
                      <td className={td}><Badge tone={t.side === "Bought" ? "info" : "good"}>{t.side}</Badge></td>
                      <td className={td}><span className="block font-semibold text-white">{t.name}</span><span className="block text-xs text-[#6b7599]">Order #{t.listingId}</span></td>
                      <td className={`${td} text-right text-white tabular-nums`}>{t.amount.toLocaleString()}</td>
                      <td className={`${td} text-right text-[#c3cae2] tabular-nums`}>{formatMUSD(t.amount ? t.total / t.amount : 0)}</td>
                      <td className={`${td} text-right font-semibold tabular-nums ${t.side === "Sold" ? "text-emerald-300" : "text-white"}`}>
                        {formatMUSD(t.side === "Sold" ? t.received : t.total)}
                      </td>
                      <td className={`${td} font-mono text-xs text-[#98a2c3]`}>{short(t.side === "Sold" ? t.buyer : t.seller)}</td>
                      <td className={`${td} font-mono text-xs text-[#6b7599]`} title={t.txHash}>{short(t.txHash)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>

      <section className={`${cardClass} p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
        <div className="space-y-1">
          <p className="font-semibold text-white flex items-center gap-2">
            <Gavel className="w-4 h-4 text-[#1fe06f]" /> Looking to exit via a whole-property sale?
          </p>
          <p className="text-sm text-[#98a2c3]">
            Vote on buyout offers or claim your payout when an entire property sells.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenWholeAsset}
          className="px-4 py-2.5 rounded-xl border border-[#29345a] bg-[#0e1426] hover:bg-[#141c33] text-sm font-semibold text-white whitespace-nowrap"
        >
          Open whole-asset sales
        </button>
      </section>
    </div>
  );
}

function BuyModal({ selected, buying, buyStep, txHash, buyError, handleBuy, formatMUSD, refUsd, gapOf, byToken, onClose }) {
  const maxAvail = Number(selected.availableAmount ?? selected.amount);
  const [qty, setQty] = useState(Number(selected.amount));
  useEffect(() => { setQty(Number(selected.amount)); }, [selected]);

  const name = byToken.get(Number(selected.assetId))?.name || selected.assetName;
  const validQty = Number.isSafeInteger(qty) && qty > 0 && qty <= maxAvail;
  const total = Math.max(0, qty || 0) * selected.pricePerTokenFormatted;
  const ref = refUsd(selected.assetId);
  const gap = gapOf(selected.assetId, selected.pricePerTokenFormatted);
  const high = gap != null && gap > PRICE_WARNING_RATIO;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Buy tokens">
      <div className={`${cardClass} w-full max-w-md p-6 space-y-4 relative`}>
        {!buying && <button onClick={onClose} className="absolute top-4 right-4 text-[#98a2c3] hover:text-white" aria-label="Close"><X className="w-5 h-5" /></button>}
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-xl bg-indigo-500/15 text-indigo-300 flex items-center justify-center">
            {buyStep === "done" ? <CheckCircle2 className="w-6 h-6 text-emerald-400" /> : <Coins className="w-6 h-6" />}
          </span>
          <div>
            <h3 className="text-lg font-bold text-white">{buyStep === "done" ? "Tokens purchased" : buying ? "Processing purchase" : "Confirm buy order"}</h3>
            <p className="text-sm text-[#98a2c3]">{name} · order #{selected.listingId}</p>
          </div>
        </div>

        {!buying && buyStep !== "done" && maxAvail > 1 && (
          <div className="rounded-xl border border-[#1b2440] bg-[#0e1426] p-3.5 space-y-2">
            <div className="flex justify-between text-xs text-[#98a2c3]">
              <label htmlFor="modal-buy-qty">Tokens to buy</label>
              <span>Max {maxAvail.toLocaleString()}</span>
            </div>
            <input
              id="modal-buy-qty"
              type="number"
              min="1"
              max={maxAvail}
              step="1"
              value={qty}
              onChange={(e) => setQty(Number(e.target.value))}
              className="w-full rounded-lg border border-[#1b2440] bg-[#070b18] px-3 py-2 text-white font-semibold tabular-nums"
            />
            {!validQty && <p className="text-xs text-rose-300">Enter a whole number between 1 and {maxAvail.toLocaleString()}.</p>}
          </div>
        )}

        <dl className="rounded-xl border border-[#1b2440] bg-[#0e1426] p-4 space-y-2 text-sm">
          <div className="flex justify-between"><dt className="text-[#98a2c3]">Tokens</dt><dd className="text-white font-semibold tabular-nums">{Math.max(0, qty || 0).toLocaleString()}</dd></div>
          <div className="flex justify-between"><dt className="text-[#98a2c3]">Price per token</dt><dd className="text-white tabular-nums">{formatMUSD(selected.pricePerTokenFormatted, { showCode: true })}</dd></div>
          {ref != null && <div className="flex justify-between"><dt className="text-[#98a2c3]">Approved value per token</dt><dd className="text-white tabular-nums">{formatMUSD(ref, { showCode: true })}</dd></div>}
          <div className="flex justify-between border-t border-[#1b2440] pt-2"><dt className="text-white font-semibold">You pay</dt><dd className="text-emerald-300 font-bold tabular-nums">{formatMUSD(total, { showCode: true })}</dd></div>
        </dl>

        {high && (
          <p className="text-xs rounded-xl p-3 border border-amber-500/40 bg-amber-500/5 text-amber-200 flex gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />This ask is {(gap * 100).toFixed(0)}% above the property's approved value.
          </p>
        )}
        {buying && (
          <ol className="space-y-2 text-sm rounded-xl border border-[#1b2440] bg-[#0e1426] p-3.5 text-[#c3cae2]">
            <li className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${buyStep === "approving" ? "bg-amber-400 animate-pulse" : "bg-emerald-400"}`} />Allow the mUSD payment</li>
            <li className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${buyStep === "purchasing" ? "bg-amber-400 animate-pulse" : "bg-[#29345a]"}`} />Swap payment and tokens on-chain</li>
          </ol>
        )}
        {buyError && <p role="alert" className="text-sm text-rose-300">{buyError}</p>}
        {buyStep === "done" && <p role="status" className="text-xs text-emerald-300 break-all">Tokens are in your wallet. Transaction {txHash}</p>}
        {!buying && buyStep !== "done" && (
          <button
            disabled={!validQty}
            onClick={() => handleBuy({ ...selected, amount: qty })}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold"
          >
            Confirm with wallet
          </button>
        )}
        {!buying && (
          <button onClick={onClose} className="w-full py-2.5 rounded-xl border border-[#1b2440] text-[#c3cae2] hover:bg-[#141c33] text-sm font-semibold">
            {buyStep === "done" ? "Done" : "Cancel"}
          </button>
        )}
        <p className="text-xs text-[#6b7599]">Payment uses demo mUSD tokens. Network gas is paid separately in ETH.</p>
      </div>
    </div>
  );
}
