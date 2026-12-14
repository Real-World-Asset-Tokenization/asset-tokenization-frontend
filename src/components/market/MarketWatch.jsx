import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search, ArrowUpRight } from "lucide-react";
import { useCurrency } from "../../context/CurrencyContext";
import { isActiveOffer } from "../../lib/marketplaceData";
import { tradesByToken, summarize, colorOf, arrowOf, pctText } from "../../lib/marketStats";
import { cardClass, Badge } from "../ui/dash";
import Sparkline from "./Sparkline";
import PropertyCover from "./PropertyCover";

const th = "px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[#98a2c3] whitespace-nowrap";
const FILTERS = [
  ["all", "All"],
  ["sale", "For sale"],
  ["held", "My tokens"],
];
const PAGE_SIZE = 10;
const BOARD_ROW = "grid grid-cols-2 md:grid-cols-[minmax(0,1fr)_150px_130px_130px_90px] items-center gap-x-4 gap-y-3 px-3 sm:px-4";

function Photo({ asset }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="relative w-24 h-16 sm:w-36 sm:h-24 rounded-lg overflow-hidden bg-[#1b1c1f] shrink-0">
      {asset.imageUrl && !failed
        ? <img src={asset.imageUrl} onError={() => setFailed(true)} alt="" className="w-full h-full object-cover" />
        : <PropertyCover asset={asset} className="absolute inset-0" />}
    </span>
  );
}

// The marketplace front page: one large row per property. Buying happens on the property's own page.
function PropertyBoard({ rows, formatMUSD }) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(rows.length / PAGE_SIZE);
  const current = Math.min(page, pages - 1);
  const start = current * PAGE_SIZE;
  return (
    <section aria-label="Properties" className={`${cardClass} overflow-hidden`}>
      <div aria-hidden className={`${BOARD_ROW} max-md:hidden py-3 border-b border-[#1b2440] text-[11px] font-semibold uppercase tracking-wider text-[#98a2c3]`}>
        <span>Property</span>
        <span className="text-right">Price per token</span>
        <span>Trend</span>
        <span className="text-right">For sale</span>
        <span />
      </div>
      <ul>
        {rows.slice(start, start + PAGE_SIZE).map(({ asset, s, ask, availableTokens, spark, held }) => {
          const price = s.last ?? ask;
          const type = (asset.propertyType || asset.assetType || "").replace(/_/g, " ");
          return (
            <li key={asset.tokenId} className="border-b border-[#1b2440] last:border-0">
              <Link to={`/marketplace/assets/${asset.assetId}`} className={`${BOARD_ROW} py-3.5 hover:bg-[#0e1426]`}>
                <span className="col-span-2 md:col-span-1 flex items-center gap-4 min-w-0">
                  <Photo asset={asset} />
                  <span className="min-w-0">
                    <span className="block text-base sm:text-lg font-bold text-white truncate">{asset.name}</span>
                    <span className="block text-sm text-[#98a2c3] truncate">{asset.location || "Location not provided"}</span>
                    <span className="block text-xs text-[#98a2c3] capitalize truncate">
                      {type}
                      {held && <span className="text-amber-300 normal-case">{type ? " · " : ""}You own {asset.ownership.viewerBalance.toLocaleString()}</span>}
                    </span>
                  </span>
                </span>
                <span className="md:text-right tabular-nums">
                  <span className="block font-mono text-lg font-bold text-white">{price != null ? formatMUSD(price) : "—"}</span>
                  <span className="block font-mono text-xs font-semibold" style={{ color: colorOf(s.change) }}>
                    {s.change != null ? `${arrowOf(s.change)} ${pctText(s.change)}` : "— no change yet"}
                  </span>
                </span>
                <span className="max-md:hidden"><Sparkline prices={spark} width={120} height={36} /></span>
                <span className="text-right tabular-nums">
                  <span className="block font-mono font-semibold text-white">{ask != null ? availableTokens.toLocaleString() : "—"}</span>
                  <span className="block text-xs text-[#98a2c3]">{ask != null ? "tokens" : "not for sale"}</span>
                </span>
                <span className="col-span-2 md:col-span-1 text-center rounded-lg border border-[#29345a] bg-[#0e1426] px-3 py-2 text-sm font-semibold text-white">
                  Open →
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {pages > 1 && (
        <nav aria-label="Property pages" className="flex items-center justify-between gap-3 px-4 py-3 border-t border-[#1b2440] text-sm text-[#98a2c3]">
          <span className="tabular-nums">{(start + 1).toLocaleString()}–{Math.min(start + PAGE_SIZE, rows.length).toLocaleString()} of {rows.length.toLocaleString()}</span>
          <span className="flex gap-2">
            <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)} className="rounded-lg border border-[#29345a] px-3 py-1.5 font-semibold text-white disabled:opacity-40">Previous</button>
            <button type="button" disabled={current === pages - 1} onClick={() => setPage(current + 1)} className="rounded-lg border border-[#29345a] px-3 py-1.5 font-semibold text-white disabled:opacity-40">Next</button>
          </span>
        </nav>
      )}
    </section>
  );
}

/**
 * Market board built from real trades and open sell offers.
 * Default: large property rows with search, for the marketplace page.
 * `compact`: small table for the dashboard.
 */
export default function MarketWatch({ assets, trades, listings, compact = false, limit, loading, error }) {
  const { formatMUSD } = useCurrency();
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  const rows = useMemo(() => {
    const byToken = tradesByToken(trades || []);
    return assets.map((a) => {
      const list = byToken.get(Number(a.tokenId)) || [];
      const s = summarize(list);
      const asks = listings.filter((o) => Number(o.assetId) === Number(a.tokenId) && isActiveOffer(o));
      const ask = asks.length ? Math.min(...asks.map((o) => o.pricePerTokenFormatted)) : null;
      const availableTokens = asks.reduce((sum, o) => sum + Number(o.amount), 0);
      return {
        asset: a,
        s,
        ask,
        askCount: asks.length,
        availableTokens,
        spark: list.slice(-12).map((t) => t.price),
        held: (a.ownership?.viewerBalance || 0) > 0,
      };
    });
  }, [assets, trades, listings]);

  const byName = (a, b) => a.asset.name.localeCompare(b.asset.name);
  // Dashboard: your holdings, then biggest movers. Exchange: buyable first, then most traded.
  const ordered = compact
    ? [...rows].sort((a, b) => Number(b.held) - Number(a.held) || Math.abs(b.s.change ?? 0) - Math.abs(a.s.change ?? 0) || byName(a, b))
    : rows
        .filter((r) => (filter === "sale" ? r.ask != null : filter === "held" ? r.held : true))
        .filter((r) => `${r.asset.name} ${r.asset.location || ""} ${r.asset.symbol || ""}`.toLowerCase().includes(query.toLowerCase()))
        .sort((a, b) => (a.ask == null) - (b.ask == null) || b.s.volume - a.s.volume || byName(a, b));
  const shown = limit ? ordered.slice(0, limit) : ordered;

  if (!compact) {
    return (
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div role="group" aria-label="Filter properties" className="flex gap-2">
            {FILTERS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                aria-pressed={filter === k}
                className={`px-3.5 py-1.5 rounded-full border text-sm font-semibold ${filter === k ? "border-[#1fe06f]/60 bg-[#1fe06f]/15 text-[#1fe06f]" : "border-[#1b2440] text-[#98a2c3] hover:text-white"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="relative sm:ml-auto">
            <span className="sr-only">Search properties</span>
            <Search className="w-4 h-4 text-[#98a2c3] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search property or city"
              className="w-full sm:w-72 pl-10 pr-3 py-2 rounded-xl border border-[#1b2440] bg-[#0b1124] text-white text-sm outline-none focus:border-indigo-500"
            />
          </label>
        </div>
        {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
        {loading ? <p role="status" className={`${cardClass} p-6 text-[#98a2c3]`}>Loading properties…</p>
          : !rows.length ? <p className={`${cardClass} p-6 text-[#98a2c3]`}>No tokenized properties are listed yet.</p>
          : !shown.length ? <p className={`${cardClass} p-6 text-[#98a2c3]`}>No properties match. Choose “All” or clear the search.</p>
          : <PropertyBoard key={`${filter}|${query}`} rows={shown} formatMUSD={formatMUSD} />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className={`${cardClass} overflow-hidden`}>
        {error && <p role="alert" className="px-5 sm:px-6 pt-4 text-sm text-amber-300">{error}</p>}
        {loading ? (
          <p className="p-6 text-[#98a2c3]">Loading market…</p>
        ) : !rows.length ? (
          <p className="p-6 text-[#98a2c3]">No tokenized properties are listed on the exchange yet.</p>
        ) : !shown.length ? (
          <p className="p-6 text-[#98a2c3]">No markets to show.</p>
        ) : (
          <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[560px]">
                <thead className="border-b border-[#1b2440]">
                  <tr className="text-left">
                    <th className={th}>Asset / Market</th>
                    <th className={`${th} text-right`}>Last price</th>
                    <th className={`${th} text-right`}>Change</th>
                    <th className={th}>Trend</th>
                    <th className={`${th} text-right`}>Best ask (sell order)</th>
                    <th className={`${th} text-right`}><span className="sr-only">Action</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(({ asset, s, ask, askCount, availableTokens, spark, held }) => (
                    <tr key={asset.tokenId} className="border-b border-[#1b2440] last:border-0 hover:bg-[#0e1426]">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="min-w-0">
                            <Link to={`/marketplace/assets/${asset.assetId}`} className="block font-semibold text-white hover:text-indigo-300 truncate max-w-[230px]">
                              {asset.name}
                            </Link>
                            <span className="flex flex-wrap items-center gap-1.5 text-xs text-[#6b7599]">
                              <span>Token #{asset.tokenId}</span>
                              {held && <Badge tone="brand">Hold {asset.ownership.viewerBalance.toLocaleString()}</Badge>}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-white whitespace-nowrap tabular-nums">
                        {s.last != null ? formatMUSD(s.last) : <span className="font-normal text-[#6b7599]">No trades</span>}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold whitespace-nowrap tabular-nums" style={{ color: colorOf(s.change) }}>
                        {s.change != null ? `${arrowOf(s.change)} ${pctText(s.change)}` : <span className="font-normal text-[#6b7599]">—</span>}
                      </td>
                      <td className="px-4 py-3.5"><Sparkline prices={spark} /></td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap tabular-nums">
                        {ask != null ? (
                          <>
                            <span className="font-semibold text-white">{formatMUSD(ask)}</span>
                            <span className="block text-xs text-[#6b7599]">
                              {availableTokens.toLocaleString()} tokens · {askCount} {askCount === 1 ? "ask" : "asks"}
                            </span>
                          </>
                        ) : (
                          <span className="text-[#6b7599]">No asks</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            to={`/marketplace/assets/${asset.assetId}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            Trade <ArrowUpRight className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
          </div>
        )}
      </section>
    </div>
  );
}
