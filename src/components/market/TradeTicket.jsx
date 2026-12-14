import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ethers } from "ethers";
import { AlertTriangle, CheckCircle2, Gavel, Tag, Wallet, ArrowRight } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useCurrency } from "../../context/CurrencyContext";
import { isActiveOffer, sellerKind } from "../../lib/marketplaceData";
import { tokensForPercent } from "../../lib/tokenAllocation";
import { getContracts, trackTxGas } from "../../services/contractService";
import { ordersAPI } from "../../lib/api";
import { SellerTag, cardClass } from "../ui/dash";

const DURATIONS = [7, 30, 60, 90];
const PRICE_WARNING_RATIO = 0.5;
const well = "rounded-xl bg-[#1b1c1f] px-3.5 py-2.5 border border-white/5";

export default function TradeTicket({
  asset,
  listings,
  loadingOffers,
  offersError,
  account,
  cash,
  feeBps,
  referenceLKR,
  buying,
  onBuy,
  onRetry,
  onReload,
  selectedListingId,
  onSelectListingId,
  onOpenWholeAssetTab,
}) {
  const { user } = useAuth();
  const { formatMUSD, convert } = useCurrency();
  const [side, setSide] = useState("buy"); // "buy" | "sell" | "buyout"

  const offers = useMemo(
    () => (offersError || loadingOffers ? [] : listings.filter((o) => Number(o.assetId) === Number(asset.tokenId) && isActiveOffer(o))),
    [offersError, loadingOffers, listings, asset.tokenId],
  );
  const kindOf = (o) => sellerKind(o, asset.ownerWallet);
  const byPrice = useMemo(() => [...offers].sort((a, b) => a.pricePerTokenFormatted - b.pricePerTokenFormatted), [offers]);
  const fromOwner = useMemo(() => byPrice.filter((o) => kindOf(o) === "owner"), [byPrice, asset.ownerWallet]);
  const fromInvestors = useMemo(() => byPrice.filter((o) => kindOf(o) === "investor"), [byPrice, asset.ownerWallet]);

  const refUsd = referenceLKR != null ? Number(convert(referenceLKR, "LKR", "USD").toFixed(2)) : null;
  const totalSupply = Number(asset.totalShares) || 0;
  const held = asset.ownership?.viewerBalance || 0;
  const myOpen = useMemo(
    () => (account ? offers.filter((o) => o.seller.toLowerCase() === account.toLowerCase()) : []),
    [offers, account],
  );
  const alreadyOffered = myOpen.reduce((s, o) => s + Number(o.amount), 0);
  const freeToSell = Math.max(0, held - alreadyOffered);

  return (
    <aside className={`${cardClass} p-5 space-y-4 xl:sticky xl:top-20`} aria-label="Trade ticket">
      <div role="tablist" aria-label="Order side" className="w-full">
        <button type="button" role="tab" className="flex-1 text-center" aria-selected={side === "buy"} onClick={() => setSide("buy")}>
          Buy
        </button>
        <button type="button" role="tab" className="flex-1 text-center" aria-selected={side === "sell"} onClick={() => setSide("sell")}>
          Sell
        </button>
        <button type="button" role="tab" className="flex-1 text-center" aria-selected={side === "buyout"} onClick={() => setSide("buyout")}>
          Buyout
        </button>
      </div>

      {side === "buy" && (
        <BuyTicket
          asset={asset}
          byPrice={byPrice}
          fromOwner={fromOwner}
          fromInvestors={fromInvestors}
          kindOf={kindOf}
          loadingOffers={loadingOffers}
          offersError={offersError}
          account={account}
          cash={cash}
          refUsd={refUsd}
          totalSupply={totalSupply}
          buying={buying}
          onBuy={onBuy}
          onRetry={onRetry}
          selectedListingId={selectedListingId}
          onSelectListingId={onSelectListingId}
          formatMUSD={formatMUSD}
          onSwitchSell={() => setSide("sell")}
        />
      )}

      {side === "sell" && (
        <SellTicket
          asset={asset}
          account={account}
          user={user}
          held={held}
          alreadyOffered={alreadyOffered}
          freeToSell={freeToSell}
          myOpen={myOpen}
          refUsd={refUsd}
          feeBps={feeBps}
          totalSupply={totalSupply}
          onReload={onReload}
          formatMUSD={formatMUSD}
          onSwitchBuy={() => setSide("buy")}
        />
      )}

      {side === "buyout" && (
        <div className="space-y-4">
          <div className="rounded-xl bg-[#1b1c1f] p-4 space-y-2">
            <p className="text-sm font-bold text-white flex items-center gap-2">
              <Gavel className="w-4 h-4 text-[#1fe06f]" />
              Whole-property buyout &amp; exit
            </p>
            <p className="text-xs text-[#a1a1aa] leading-relaxed">
              Instead of trading tokens one by one, a buyer can place an escrow offer for 100% of this property. All token holders vote for 7 days (at least 75% yes required, Companies Act No. 7 of 2007, Section 143), and everyone is paid out proportionally.
            </p>
          </div>
          <dl className="space-y-2 text-sm px-1">
            <div className="flex justify-between">
              <dt className="text-[#98a2c3]">Total property tokens</dt>
              <dd className="font-semibold text-white tabular-nums">{totalSupply.toLocaleString()}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#98a2c3]">Est. property value</dt>
              <dd className="font-semibold text-white tabular-nums">{refUsd != null ? formatMUSD(refUsd * totalSupply) : "—"}</dd>
            </div>
            {held > 0 && (
              <div className="flex justify-between">
                <dt className="text-[#98a2c3]">Your voting power</dt>
                <dd className="font-semibold text-[#1fe06f] tabular-nums">{((held / (totalSupply || 1)) * 100).toFixed(2)}%</dd>
              </div>
            )}
          </dl>
          <button
            type="button"
            onClick={onOpenWholeAssetTab}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 py-3 text-sm font-bold text-white"
          >
            Open whole-asset offers &amp; voting <ArrowRight className="w-4 h-4" />
          </button>
          <Link
            to="/sales"
            className="block text-center text-xs font-semibold text-[#a1a1aa] hover:text-white underline"
          >
            View all whole-property sales across the platform
          </Link>
        </div>
      )}
    </aside>
  );
}

function BuyTicket({
  byPrice,
  fromOwner,
  fromInvestors,
  kindOf,
  loadingOffers,
  offersError,
  account,
  cash,
  refUsd,
  totalSupply,
  buying,
  onBuy,
  onRetry,
  selectedListingId,
  onSelectListingId,
  formatMUSD,
  onSwitchSell,
}) {
  const [sellerFilter, setSellerFilter] = useState("all");
  const shownOffers = sellerFilter === "owner" ? fromOwner : sellerFilter === "investor" ? fromInvestors : byPrice;

  const activeOffer = useMemo(() => {
    if (!shownOffers.length) return null;
    if (selectedListingId != null) {
      const match = shownOffers.find((o) => String(o.listingId) === String(selectedListingId));
      if (match) return match;
    }
    return shownOffers[0];
  }, [shownOffers, selectedListingId]);

  const [quantity, setQuantity] = useState(1);
  useEffect(() => {
    if (activeOffer) setQuantity(Number(activeOffer.amount));
  }, [activeOffer?.listingId, activeOffer?.amount]);

  if (loadingOffers) {
    return <p role="status" className="text-sm text-[#98a2c3]">Loading live sell orders…</p>;
  }
  if (offersError) {
    return (
      <div role="alert" className="text-sm space-y-2">
        <p className="text-amber-300">Unable to load sell orders.</p>
        <button type="button" onClick={onRetry} className="text-indigo-300 underline">Retry</button>
      </div>
    );
  }
  if (!byPrice.length) {
    return (
      <div className="rounded-xl bg-[#1b1c1f] p-4 space-y-2">
        <p className="font-semibold text-white">No open sell orders</p>
        <p className="text-xs text-[#a1a1aa] leading-relaxed">
          Nobody is selling tokens of this property right now. If you hold tokens, you can switch to the Sell tab to open the first ask order.
        </p>
      </div>
    );
  }

  const SELLER_FILTERS = [
    ["all", "All", byPrice.length],
    ["owner", "Owner", fromOwner.length],
    ["investor", "Investors", fromInvestors.length],
  ];

  const isSeller = activeOffer && account && activeOffer.seller.toLowerCase() === account.toLowerCase();
  const maxAmt = activeOffer ? Number(activeOffer.amount) : 0;
  const percent = totalSupply > 0 ? (quantity / totalSupply) * 100 : 0;
  const maxPercent = totalSupply > 0 ? (maxAmt / totalSupply) * 100 : 0;
  const valid = activeOffer && Number.isSafeInteger(quantity) && quantity > 0 && quantity <= maxAmt;
  const totalCost = activeOffer ? Math.max(0, quantity) * activeOffer.pricePerTokenFormatted : 0;
  const gap = activeOffer && refUsd ? (activeOffer.pricePerTokenFormatted / refUsd - 1) * 100 : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-[#a1a1aa]">
        <span>Buying balance</span>
        <span className="font-semibold text-white tabular-nums">
          {!account ? "Wallet not connected" : cash == null ? "Loading…" : formatMUSD(cash, { showCode: true })}
        </span>
      </div>

      <div role="group" aria-label="Filter offers by seller" className="flex flex-wrap gap-1.5">
        {SELLER_FILTERS.map(([k, label, n]) => (
          <button
            key={k}
            type="button"
            aria-pressed={sellerFilter === k}
            onClick={() => setSellerFilter(k)}
            className={`px-2.5 py-1 rounded-full border text-xs font-semibold ${
              sellerFilter === k
                ? "border-[#1fe06f]/60 bg-[#1fe06f]/15 text-[#1fe06f]"
                : "border-[#2c2d31] text-[#a1a1aa] hover:text-white"
            }`}
          >
            {label} ({n})
          </button>
        ))}
      </div>

      {!shownOffers.length ? (
        <p className="rounded-xl bg-[#1b1c1f] p-3.5 text-sm text-[#a1a1aa]">
          No open sell offers from {sellerFilter === "owner" ? "the property owner" : "investors"} right now.
        </p>
      ) : (
        <>
          {shownOffers.length > 1 && (
            <label className="block text-xs text-[#a1a1aa]">
              Choose sell order ({shownOffers.length} available)
              <select
                value={activeOffer?.listingId ?? ""}
                onChange={(e) => onSelectListingId?.(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#2c2d31] bg-[#1b1c1f] px-3 py-2 text-sm text-white outline-none"
              >
                {shownOffers.map((o, idx) => (
                  <option key={o.listingId} value={o.listingId}>
                    {formatMUSD(o.pricePerTokenFormatted)} / token · {Number(o.amount).toLocaleString()} avail ({kindOf(o) === "owner" ? "Owner" : "Investor"}{idx === 0 ? " · Best ask" : ""})
                  </option>
                ))}
              </select>
            </label>
          )}

          {activeOffer && (
            <div className="space-y-3">
              <div className={`${well} flex items-center justify-between gap-2`}>
                <div>
                  <p className="text-[11px] text-[#a1a1aa]">Ask price (#{activeOffer.listingId})</p>
                  <p className="text-xl font-bold text-white tabular-nums">{formatMUSD(activeOffer.pricePerTokenFormatted)}</p>
                </div>
                <div className="text-right space-y-1">
                  <SellerTag kind={kindOf(activeOffer)} mine={Boolean(isSeller)} />
                  {gap != null && (
                    <p className="text-[11px] font-semibold tabular-nums" style={{ color: Math.abs(gap) < 1 ? "var(--ink-3)" : gap < 0 ? "var(--down)" : "var(--up)" }}>
                      {gap > 0 ? "▲ +" : gap < 0 ? "▼ " : "– "}{Math.abs(gap).toFixed(1)}% vs approved
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-[#1b1c1f] p-3 space-y-2.5">
                <div className="flex justify-between text-xs text-[#a1a1aa]">
                  <span>Available in this order</span>
                  <span className="font-semibold text-white tabular-nums">{maxAmt.toLocaleString()} tokens ({maxPercent.toFixed(2)}%)</span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-xs text-[#a1a1aa]">
                    Tokens to buy
                    <input
                      aria-label={`Tokens to buy from offer ${activeOffer.listingId}`}
                      type="number"
                      min="1"
                      max={maxAmt}
                      step="1"
                      value={quantity}
                      onChange={(e) => setQuantity(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-[#2c2d31] bg-[#17181a] px-2.5 py-2 text-sm font-semibold text-white tabular-nums"
                    />
                  </label>
                  <label className="block text-xs text-[#a1a1aa]">
                    % of property
                    <input
                      aria-label={`Asset percentage for offer ${activeOffer.listingId}`}
                      type="number"
                      min="0"
                      max={maxPercent}
                      step="any"
                      value={Number(percent.toFixed(4))}
                      onChange={(e) => setQuantity(tokensForPercent(totalSupply, e.target.value))}
                      className="mt-1 w-full rounded-lg border border-[#2c2d31] bg-[#17181a] px-2.5 py-2 text-sm font-semibold text-white tabular-nums"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {[25, 50, 75, 100].map((pc) => (
                    <button
                      key={pc}
                      type="button"
                      onClick={() => setQuantity(Math.max(1, Math.floor((maxAmt * pc) / 100)))}
                      className="rounded-lg bg-[#232427] py-1 text-xs font-semibold text-[#d4d4d8] hover:text-white hover:bg-[#2c2d31]"
                    >
                      {pc}%
                    </button>
                  ))}
                </div>

                <input
                  aria-label={`Token quantity slider for offer ${activeOffer.listingId}`}
                  type="range"
                  min="1"
                  max={maxAmt}
                  step="1"
                  value={Math.min(maxAmt, Math.max(1, quantity || 1))}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="w-full accent-[#1fe06f]"
                />

                {!valid && (
                  <p className="text-xs text-rose-300">Enter a whole number between 1 and {maxAmt.toLocaleString()}.</p>
                )}
              </div>

              <dl className="space-y-1.5 text-sm px-1">
                <div className="flex justify-between">
                  <dt className="text-[#98a2c3]">Ownership gained</dt>
                  <dd className="text-white tabular-nums">{percent.toFixed(3)}%</dd>
                </div>
                <div className="flex justify-between border-t border-[#2c2d31] pt-2">
                  <dt className="font-semibold text-white">You pay</dt>
                  <dd className="text-lg font-bold text-[#1fe06f] tabular-nums">{formatMUSD(totalCost, { showCode: true })}</dd>
                </div>
              </dl>

              {isSeller ? (
                <button
                  type="button"
                  onClick={onSwitchSell}
                  className="w-full py-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 text-sm font-semibold hover:bg-amber-500/20"
                >
                  This is your offer · Manage in Sell tab
                </button>
              ) : (
                <button
                  type="button"
                  disabled={buying || !valid}
                  onClick={() => onBuy({ ...activeOffer, amount: quantity, availableAmount: maxAmt })}
                  className="w-full py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed font-bold text-white"
                >
                  {buying ? "Processing…" : `Buy ${valid ? quantity.toLocaleString() : ""} tokens`}
                </button>
              )}
              <p className="text-[11px] text-[#8e8f98]">Uses demo mUSD tokens. Network gas is paid separately in ETH.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SellTicket({
  asset,
  account,
  user,
  held,
  alreadyOffered,
  freeToSell,
  myOpen,
  refUsd,
  feeBps,
  totalSupply,
  onReload,
  formatMUSD,
  onSwitchBuy,
}) {
  const [amount, setAmount] = useState("");
  const [priceMode, setPriceMode] = useState(refUsd != null ? "approved" : "custom");
  const [price, setPrice] = useState(refUsd != null ? String(refUsd) : "");
  const [days, setDays] = useState(30);
  const [gasless, setGasless] = useState(true);
  const [step, setStep] = useState(""); // "" | "approve" | "list" | "done"
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(null);

  useEffect(() => {
    setPriceMode(refUsd != null ? "approved" : "custom");
    setPrice(refUsd != null ? String(refUsd) : "");
  }, [asset.tokenId, refUsd]);

  const qty = Number(amount);
  const unit = Number(price);
  const qtyValid = Number.isSafeInteger(qty) && qty > 0 && qty <= freeToSell;
  const priceValid = unit > 0;
  const gross = qtyValid && priceValid ? qty * unit : 0;
  const fee = feeBps != null ? (gross * feeBps) / 10000 : null;
  const gap = refUsd && priceValid ? unit / refUsd - 1 : null;
  const follow = priceMode === "approved" && refUsd != null;
  const useSigned = gasless || follow;
  const busy = step === "approve" || step === "list";

  const submitSell = async (e) => {
    e.preventDefault();
    if (!account || !qtyValid || !priceValid) return;
    setError("");
    try {
      setStep("approve");
      const { tokenMarketplaceContract, tokenContract, addrs, runner } = await getContracts(true);
      const signer = await runner.getAddress();

      if (useSigned) {
        if ((await tokenContract.balanceOf(signer, asset.tokenId)) < BigInt(qty)) {
          throw new Error("Your wallet does not hold enough tokens. Refresh and try a smaller amount.");
        }
        if (!(await tokenContract.isApprovedForAll(signer, addrs.tokenMarketplaceAddress))) {
          await (await tokenContract.setApprovalForAll(addrs.tokenMarketplaceAddress, true)).wait();
        }
        setStep("list");
        const order = {
          seller: signer,
          assetId: String(asset.tokenId),
          amount: String(qty),
          ...(follow ? { premiumBps: "0", floorPrice: "0" } : { pricePerToken: ethers.parseUnits(unit.toFixed(6), 6).toString() }),
          paymentToken: addrs.paymentTokenAddress,
          expiry: String(Math.floor(Date.now() / 1000) + days * 86400),
          salt: String(BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000))),
        };
        const chainId = (await runner.provider.getNetwork()).chainId;
        const signature = await runner.signTypedData(
          { name: "TokenMarketplace", version: "1", chainId, verifyingContract: addrs.tokenMarketplaceAddress },
          follow
            ? {
                FollowOrder: [
                  { name: "seller", type: "address" }, { name: "assetId", type: "uint256" }, { name: "amount", type: "uint256" },
                  { name: "premiumBps", type: "int256" }, { name: "floorPrice", type: "uint256" }, { name: "paymentToken", type: "address" },
                  { name: "expiry", type: "uint256" }, { name: "salt", type: "uint256" },
                ],
              }
            : {
                Order: [
                  { name: "seller", type: "address" }, { name: "assetId", type: "uint256" }, { name: "amount", type: "uint256" },
                  { name: "pricePerToken", type: "uint256" }, { name: "paymentToken", type: "address" },
                  { name: "expiry", type: "uint256" }, { name: "salt", type: "uint256" },
                ],
              },
          order,
        );
        await ordersAPI.create(order, signature);
        setAmount("");
        setStep("done");
        onReload?.();
        return;
      }

      if (!(await tokenContract.isApprovedForAll(signer, addrs.tokenMarketplaceAddress))) {
        await (await tokenContract.setApprovalForAll(addrs.tokenMarketplaceAddress, true)).wait();
      }
      setStep("list");
      const tx = await tokenMarketplaceContract.createListing(
        asset.tokenId,
        qty,
        ethers.parseUnits(unit.toFixed(6), 6),
        addrs.paymentTokenAddress,
        days * 86400,
      );
      const receipt = await tx.wait();
      trackTxGas(receipt.hash, "MarketplaceListing", signer, user?.role === "investor" ? "Investor" : "Owner", asset.tokenId).catch(() => {});
      setAmount("");
      setStep("done");
      onReload?.();
    } catch (err) {
      setError(err.reason || err.shortMessage || err.message || "Could not publish sell offer.");
      setStep("");
    }
  };

  const stopSelling = async (o) => {
    setCancelling(o.listingId);
    setError("");
    try {
      const { tokenMarketplaceContract } = await getContracts(true);
      if (o.kind === "signed") {
        await (await (o.follow ? tokenMarketplaceContract.cancelFollowOrder(o.order) : tokenMarketplaceContract.cancelSignedOrder(o.order))).wait();
        await ordersAPI.cancel(o.orderHash).catch(() => {});
      } else {
        await (await tokenMarketplaceContract.cancelListing(o.listingId)).wait();
      }
      onReload?.();
    } catch (err) {
      setError(err.reason || err.shortMessage || err.message || "Cancellation failed.");
    } finally {
      setCancelling(null);
    }
  };

  if (!account) {
    return (
      <div className="rounded-xl bg-[#1b1c1f] p-4 space-y-2 text-sm text-[#a1a1aa]">
        <p className="flex items-center gap-2 font-semibold text-white"><Wallet className="w-4 h-4 text-[#1fe06f]" /> Connect your wallet</p>
        <p className="text-xs">Connect the wallet saved on your account to sell tokens you hold.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-3 gap-2 rounded-xl bg-[#1b1c1f] p-3 text-center text-xs">
        <div><dt className="text-[#8e8f98]">You hold</dt><dd className="font-bold text-white mt-0.5 tabular-nums">{held.toLocaleString()}</dd></div>
        <div><dt className="text-[#8e8f98]">On offer</dt><dd className="font-bold text-amber-300 mt-0.5 tabular-nums">{alreadyOffered.toLocaleString()}</dd></div>
        <div><dt className="text-[#8e8f98]">Free to sell</dt><dd className="font-bold text-[#1fe06f] mt-0.5 tabular-nums">{freeToSell.toLocaleString()}</dd></div>
      </dl>

      {held === 0 ? (
        <div className="rounded-xl bg-[#1b1c1f] p-4 space-y-2.5">
          <p className="text-sm font-semibold text-white">You hold 0 tokens of this property</p>
          <p className="text-xs text-[#a1a1aa]">Buy tokens first to own a share and resell later.</p>
          <button type="button" onClick={onSwitchBuy} className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white">
            Switch to Buy
          </button>
        </div>
      ) : freeToSell > 0 ? (
        <form onSubmit={submitSell} className="space-y-3">
          <div role="group" aria-label="Price mode" className="grid grid-cols-2 gap-1 rounded-xl bg-[#1b1c1f] p-1">
            <button
              type="button"
              disabled={refUsd == null || busy}
              onClick={() => { setPriceMode("approved"); if (refUsd != null) setPrice(String(refUsd)); }}
              className={`rounded-lg py-1.5 text-xs font-semibold ${priceMode === "approved" ? "bg-[#1fe06f] text-[#04130a]" : "text-[#a1a1aa] hover:text-white"} disabled:opacity-40`}
            >
              Approved price
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setPriceMode("custom")}
              className={`rounded-lg py-1.5 text-xs font-semibold ${priceMode === "custom" ? "bg-[#1fe06f] text-[#04130a]" : "text-[#a1a1aa] hover:text-white"}`}
            >
              Custom price
            </button>
          </div>

          <div className="rounded-xl bg-[#1b1c1f] p-3 space-y-2.5">
            <div>
              <label htmlFor="ticket-sell-qty" className="text-xs text-[#a1a1aa]">Tokens to sell</label>
              <div className="mt-1 flex items-center gap-2 rounded-lg bg-[#17181a] border border-[#2c2d31] px-3 py-2">
                <input
                  id="ticket-sell-qty"
                  type="number"
                  min="1"
                  max={freeToSell}
                  step="1"
                  value={amount}
                  onChange={(e) => { setAmount(e.target.value); if (step === "done") setStep(""); }}
                  placeholder="0"
                  disabled={busy}
                  required
                  className="w-full bg-transparent text-base font-bold text-white tabular-nums outline-none"
                />
                <span className="text-xs text-[#8e8f98] whitespace-nowrap">
                  {qtyValid && totalSupply ? `${((qty / totalSupply) * 100).toFixed(2)}%` : "tokens"}
                </span>
              </div>
              {qty > freeToSell && <p className="mt-1 text-xs text-rose-300">Max {freeToSell.toLocaleString()} free tokens.</p>}
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[25, 50, 75, 100].map((pc) => (
                <button
                  key={pc}
                  type="button"
                  disabled={busy}
                  onClick={() => { setAmount(String(Math.max(1, Math.floor((freeToSell * pc) / 100)))); if (step === "done") setStep(""); }}
                  className="rounded-lg bg-[#232427] py-1 text-xs font-semibold text-[#d4d4d8] hover:text-white hover:bg-[#2c2d31]"
                >
                  {pc}%
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="ticket-sell-price" className="text-xs text-[#a1a1aa]">Price per token (mUSD)</label>
              <div className="mt-1 flex items-center gap-2 rounded-lg bg-[#17181a] border border-[#2c2d31] px-3 py-2">
                <input
                  id="ticket-sell-price"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  disabled={busy || priceMode === "approved"}
                  required
                  className="w-full bg-transparent text-base font-bold text-white tabular-nums outline-none disabled:opacity-70"
                />
                {gap != null && (
                  <span className="text-xs font-semibold whitespace-nowrap tabular-nums" style={{ color: gap > 0 ? "var(--up)" : gap < 0 ? "var(--down)" : "var(--ink-3)" }}>
                    {gap > 0 ? "▲" : gap < 0 ? "▼" : "–"} {Math.abs(gap * 100).toFixed(0)}%
                  </span>
                )}
              </div>
              {follow && <p className="mt-1 text-[11px] text-[#8e8f98]">Auto-updates whenever the property is revalued.</p>}
              {gap != null && Math.abs(gap) > PRICE_WARNING_RATIO && <p className="mt-1 text-[11px] text-amber-300">Buyers will see a high price gap warning.</p>}
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#17181a] p-1">
              {DURATIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={busy}
                  onClick={() => setDays(d)}
                  className={`rounded py-1 text-xs font-semibold ${days === d ? "bg-[#1fe06f] text-[#04130a]" : "text-[#a1a1aa] hover:text-white"}`}
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl bg-[#1b1c1f] p-3 cursor-pointer text-xs">
            <input type="checkbox" checked={useSigned} onChange={(e) => setGasless(e.target.checked)} disabled={busy || follow} className="mt-0.5 accent-[#1fe06f]" />
            <span>
              <span className="block font-semibold text-white">Sign without paying gas</span>
              <span className="block text-[#8e8f98] mt-0.5">Tokens stay in your wallet until a buyer fills your offer.</span>
            </span>
          </label>

          <dl className="space-y-1.5 text-xs px-1">
            <div className="flex justify-between"><dt className="text-[#a1a1aa]">Gross sale value</dt><dd className="text-white font-semibold tabular-nums">{qtyValid && priceValid ? formatMUSD(gross) : "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-[#a1a1aa]">Platform fee{feeBps != null ? ` (${(feeBps / 100).toFixed(2)}%)` : ""}</dt><dd className="text-rose-300 font-semibold tabular-nums">{fee != null && qtyValid && priceValid ? `− ${formatMUSD(fee)}` : "—"}</dd></div>
            <div className="flex justify-between border-t border-[#2c2d31] pt-1.5 text-sm"><dt className="font-semibold text-white">You receive</dt><dd className="font-bold text-[#1fe06f] tabular-nums">{fee != null && qtyValid && priceValid ? formatMUSD(gross - fee) : "—"}</dd></div>
          </dl>

          {step === "done" && (
            <p role="status" className="text-xs text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> Your sell offer is live on the order book.
            </p>
          )}
          {error && (
            <p role="alert" className="text-xs text-rose-300 flex items-start gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !qtyValid || !priceValid}
            className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed font-bold text-white text-sm"
          >
            {busy ? (useSigned ? "Sign in MetaMask…" : "Confirm in MetaMask…") : "Publish sell offer"}
          </button>
        </form>
      ) : (
        <p className="rounded-xl bg-[#1b1c1f] p-3 text-xs text-[#a1a1aa]">
          All {held.toLocaleString()} of your tokens are already in open sell offers below.
        </p>
      )}

      {myOpen.length > 0 && (
        <div className="border-t border-[#2c2d31] pt-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#a1a1aa]">Your open sell offers</p>
            <Link to="/marketplace?tab=mine" className="text-xs font-semibold text-indigo-300 hover:underline">Manage all</Link>
          </div>
          <ul className="space-y-2">
            {myOpen.map((o) => (
              <li key={o.listingId} className="rounded-xl bg-[#1b1c1f] p-3 flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-white tabular-nums">
                    {Number(o.amount).toLocaleString()} tokens @ {formatMUSD(o.pricePerTokenFormatted)}
                  </p>
                  <p className="text-[#8e8f98]">Offer #{o.listingId}</p>
                </div>
                <button
                  type="button"
                  disabled={cancelling === o.listingId}
                  onClick={() => stopSelling(o)}
                  className="px-2.5 py-1.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 font-semibold disabled:opacity-50"
                >
                  {cancelling === o.listingId ? "Stopping…" : "Stop"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Link to={`/marketplace/sell?asset=${asset.tokenId}`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#a1a1aa] hover:text-white">
        <Tag className="w-3.5 h-3.5" /> Open full sell workspace
      </Link>
    </div>
  );
}
