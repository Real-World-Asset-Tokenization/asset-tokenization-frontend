import { useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { useCurrency } from "../../context/CurrencyContext";
import { isActiveOffer } from "../../lib/marketplaceData";
import { tradesByToken, summarize, colorOf, arrowOf, pctText } from "../../lib/marketStats";
import { cardClass } from "../ui/dash";
import StockChart from "./StockChart";
import OrderBook from "./OrderBook";

/**
 * Chart, details and order book of one property on the marketplace page. View only:
 * buying and selling happen on the property's own page.
 */
export default function MarketOverview({ assets, listings, trades, reference = {}, wallet }) {
  const { formatMUSD, convert } = useCurrency();
  const [picked, setPicked] = useState(null);

  const byToken = tradesByToken(trades);
  const offersOf = (a) => listings.filter((o) => Number(o.assetId) === Number(a.tokenId) && isActiveOffer(o));
  const volumeOf = (a) => summarize(byToken.get(Number(a.tokenId)) || []).volume;
  // Until you pick one: the most traded property that has tokens for sale.
  const asset = assets.find((a) => a.tokenId === picked)
    || [...assets].sort((a, b) => Number(offersOf(b).length > 0) - Number(offersOf(a).length > 0) || volumeOf(b) - volumeOf(a) || a.name.localeCompare(b.name))[0];

  const history = byToken.get(Number(asset.tokenId)) || [];
  const offers = offersOf(asset);
  const ask = offers.length ? Math.min(...offers.map((o) => o.pricePerTokenFormatted)) : null;
  const refLkr = reference[Number(asset.tokenId)];
  const approved = refLkr != null ? convert(refLkr, "LKR", "USD") : null;

  return (
    <section aria-label="Market view" className="grid xl:grid-cols-[minmax(0,1fr)_320px] gap-3 items-start">
      <div className="min-w-0 space-y-3 order-2 xl:order-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-white min-w-0 truncate">{asset.name}</h2>
          <Link to={`/marketplace/assets/${asset.assetId}`} className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white">
            Buy or trade →
          </Link>
        </div>
        <StockChart key={asset.tokenId} trades={history} approved={approved} ask={ask} formatMUSD={formatMUSD} title={`${asset.name} · price per token`} />
        <OrderBook offers={offers} trades={history} wallet={wallet} formatMUSD={formatMUSD} ownerWallet={asset.ownerWallet} />
      </div>
      <div className="min-w-0 order-1 xl:order-2 xl:sticky xl:top-20">
        <ChartList assets={assets} byToken={byToken} selected={asset.tokenId} onPick={setPicked} formatMUSD={formatMUSD} />
      </div>
    </section>
  );
}

const MAX_ROWS = 100;
const COLS = "grid grid-cols-[minmax(0,1fr)_auto_72px] items-center gap-2 px-3";

// Always-visible market list that picks the property to chart. Search keeps it usable with thousands.
function ChartList({ assets, byToken, selected, onPick, formatMUSD }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = assets.filter((a) => `${a.name} ${a.location || ""} ${a.symbol || ""}`.toLowerCase().includes(q));

  return (
    <section aria-label="Choose property to chart" className={`${cardClass} overflow-hidden text-sm`}>
      <label className="relative block p-3">
        <span className="sr-only">Search properties to chart</span>
        <Search className="w-4 h-4 text-[#98a2c3] absolute left-6 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${assets.length.toLocaleString()} properties`}
          className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#1b2440] bg-[#0e1426] text-white outline-none focus:border-indigo-500"
        />
      </label>
      <div aria-hidden className={`${COLS} py-1.5 border-b border-[#1b2440] text-[11px] text-[#98a2c3]`}>
        <span>Name</span><span className="text-right">Last price</span><span className="text-right">Change</span>
      </div>
      <ul className="max-h-60 xl:max-h-[600px] overflow-y-auto tabular-nums">
        {matches.slice(0, MAX_ROWS).map((a) => {
          const s = summarize(byToken.get(Number(a.tokenId)) || []);
          const on = a.tokenId === selected;
          return (
            <li key={a.tokenId}>
              <button
                type="button"
                aria-current={on || undefined}
                onClick={() => onPick(a.tokenId)}
                className={`${COLS} w-full py-2 text-left border-l-2 ${on ? "border-[#1fe06f] bg-[#1fe06f]/10" : "border-transparent hover:bg-[#0e1426]"}`}
              >
                <span className="truncate font-semibold text-white">{a.name}</span>
                <span className="text-right font-mono text-white">{s.last != null ? formatMUSD(s.last) : "—"}</span>
                <span className="text-right font-mono text-xs" style={{ color: colorOf(s.change) }}>
                  {s.change != null ? `${arrowOf(s.change)}${pctText(s.change)}` : "—"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {!matches.length && <p className="px-3 py-3 text-[#98a2c3]">No property matches.</p>}
      {matches.length > MAX_ROWS && <p className="px-3 py-2 text-xs text-[#98a2c3] border-t border-[#1b2440]">Showing {MAX_ROWS} of {matches.length.toLocaleString()}. Search to find others.</p>}
    </section>
  );
}
