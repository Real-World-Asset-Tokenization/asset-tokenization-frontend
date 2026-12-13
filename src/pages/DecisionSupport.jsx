import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Sparkles,
  MapPin,
  Building2,
  SlidersHorizontal,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Info,
} from "lucide-react";
import { recommendationsAPI } from "../lib/api";
import { useCurrency } from "../context/CurrencyContext";
import { PageHeader, Card, Stat, Badge, Empty, pageClass } from "../components/ui/dash";

const LOCATION_OPTIONS = [
  ["colombo", "Colombo (≤ 8.5 km)"],
  ["other_urban", "Other urban (8.5–20 km)"],
  ["suburban_rural", "Suburban / Rural (> 20 km)"],
];

const TYPE_OPTIONS = [
  ["residential", "Residential"],
  ["commercial", "Commercial"],
  ["land", "Any property / land"],
];

const GOAL_OPTIONS = [
  ["mix", "Balanced mix"],
  ["income", "Income"],
  ["growth", "Long-term growth"],
  ["preserve", "Capital preservation"],
];

const DROP_OPTIONS = [
  ["hold", "Hold"],
  ["buy_more", "Buy more"],
  ["sell_some", "Sell some"],
  ["sell_all", "Sell all"],
];

const DEFAULT_FORM = {
  budgetLkr: "100000",
  locations: [],
  types: [],
  goal: "mix",
  horizonMonths: "24",
  riskAcceptancePct: "20",
  dropReaction: "hold",
};

const splitPipe = (value) => String(value || "").split("|").filter(Boolean);

function toggleItem(list, value) {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

function RiskBadge({ riskClass }) {
  const tone = riskClass === "Low" ? "good" : riskClass === "High" ? "bad" : "warn";
  return <Badge tone={tone}>Risk: {riskClass}</Badge>;
}

function AssetMatchCard({ prop, formatLKR, explanation, loadingExplain, onExplain }) {
  const pct = Math.round(Number(prop.matchProbability || 0) * 100);
  return (
    <div className="rounded-2xl border border-[#1b2440] bg-[#0b1124] p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#6b7599]">{prop.symbol}</p>
          <h3 className="text-lg font-bold text-white truncate">{prop.name}</h3>
          <p className="text-xs text-[#98a2c3] flex items-center gap-1 mt-1">
            <MapPin className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
            <span className="truncate">{prop.location}</span>
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <Badge tone={prop.recommended ? "good" : "warn"}>
            {prop.recommended ? "Recommended" : "Outside profile"} · {pct}%
          </Badge>
          <RiskBadge riskClass={prop.riskClass} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#0e1426] border border-[#1b2440] text-sm">
        <div>
          <p className="text-[11px] text-[#98a2c3] font-medium">Entry price / token</p>
          <p className="text-white font-bold mt-0.5 tabular-nums">{formatLKR(prop.sharePriceLKR)}</p>
          <p className="text-[11px] text-[#6b7599]">LKR {Math.round(prop.sharePriceLKR).toLocaleString("en-LK")}</p>
        </div>
        <div>
          <p className="text-[11px] text-[#98a2c3] font-medium">Approved valuation</p>
          <p className="text-white font-semibold mt-0.5 tabular-nums">{formatLKR(prop.valuationLKR, { compact: true })}</p>
          <p className="text-[11px] text-[#6b7599]">{prop.totalShares.toLocaleString()} tokens · {prop.activeOrderCount} active offers</p>
        </div>
      </div>

      <ul className="space-y-1.5 text-xs text-[#c3cae2]">
        {(prop.reasons || []).map((reason) => (
          <li key={reason} className="flex items-start gap-2">
            {prop.recommended ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
            )}
            <span>{reason}</span>
          </li>
        ))}
      </ul>

      {explanation && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-indigo-300">Grounded Explanation</span>
            <span className="text-[11px] text-[#6b7599]">{explanation.explanationSource}</span>
          </div>
          <ul className="space-y-1.5 text-xs text-[#d4d4d8]">
            {explanation.points.map((pt) => (
              <li key={pt} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0" />
                <span>{pt}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {prop.missing?.length > 0 && (
        <p className="text-[11px] text-[#6b7599]">
          Not recorded on-chain: {prop.missing.join(", ")}.
        </p>
      )}

      <div className="mt-auto pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#1b2440]">
        <button
          type="button"
          onClick={() => onExplain(prop.assetId)}
          disabled={loadingExplain}
          className="px-3 py-1.5 rounded-lg border border-[#1b2440] bg-[#0e1426] hover:bg-[#141c33] text-xs font-semibold text-[#c3cae2] hover:text-white cursor-pointer disabled:opacity-60"
        >
          {loadingExplain ? "Explaining…" : explanation ? "Refresh explanation" : "Why it matches (AI)"}
        </button>
        <Link
          to={`/marketplace/assets/${prop.assetId}`}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
        >
          View & Invest <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </div>
  );
}

export default function DecisionSupport() {
  const { formatLKR } = useCurrency();
  const [form, setForm] = useState(DEFAULT_FORM);
  const [editingProfile, setEditingProfile] = useState(false);
  const [tab, setTab] = useState("live");
  const [liveData, setLiveData] = useState(null);
  const [benchmarkData, setBenchmarkData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [benchmarkLoading, setBenchmarkLoading] = useState(false);
  const [error, setError] = useState("");
  const [explanations, setExplanations] = useState({});
  const [explainingId, setExplainingId] = useState(null);

  const payloadFromForm = (current) => ({
    budgetLkr: Number(current.budgetLkr),
    locPref: current.locations.join("|"),
    typePref: current.types.join("|"),
    goal: current.goal,
    horizonMonths: Number(current.horizonMonths) || 24,
    riskAcceptancePct: Number(current.riskAcceptancePct) || 20,
    dropReaction: current.dropReaction,
  });

  const loadBenchmark = useCallback(async (profilePayload) => {
    if (!profilePayload?.budgetLkr) return;
    setBenchmarkLoading(true);
    try {
      const res = await recommendationsAPI.matchBenchmark({
        budgetLkr: profilePayload.budgetLkr,
        locPref: profilePayload.locPref || "",
        typePref: profilePayload.typePref || "",
      });
      setBenchmarkData(res.data?.data || null);
    } catch {
      setBenchmarkData(null);
    } finally {
      setBenchmarkLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await recommendationsAPI.getAssets();
      const data = res.data?.data;
      setLiveData(data);
      if (data?.profile) {
        setForm({
          budgetLkr: String(data.profile.budgetLkr),
          locations: splitPipe(data.profile.locPref),
          types: splitPipe(data.profile.typePref),
          goal: data.profile.goal || "mix",
          horizonMonths: String(data.profile.horizonMonths ?? 24),
          riskAcceptancePct: String(data.profile.riskAcceptancePct ?? 20),
          dropReaction: data.profile.dropReaction || "hold",
        });
        setEditingProfile(false);
        loadBenchmark(data.profile);
      } else {
        setEditingProfile(true);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load decision support recommendations.");
    } finally {
      setLoading(false);
    }
  }, [loadBenchmark]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setExplanations({});
    try {
      const payload = payloadFromForm(form);
      await recommendationsAPI.saveProfile(payload);
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || "Please check your preference values and try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleExplain = async (assetId) => {
    setExplainingId(assetId);
    try {
      const res = await recommendationsAPI.explainAsset(assetId);
      setExplanations((prev) => ({ ...prev, [assetId]: res.data?.data }));
    } catch (err) {
      setError(err.response?.data?.message || "Could not generate explanation.");
    } finally {
      setExplainingId(null);
    }
  };

  const hasProfile = Boolean(liveData?.hasProfile);

  return (
    <div className={pageClass}>
      <PageHeader
        title="AI Decision Support"
        subtitle="Compare approved tokenized properties against your stated investment profile using the Random Forest matching model and grounded explanations."
        actions={
          <>
            <button
              type="button"
              onClick={() => setEditingProfile((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#1b2440] bg-[#0e1426] hover:bg-[#141c33] text-sm font-semibold text-white cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" />
              {editingProfile ? "Hide preferences" : "Edit preferences"}
            </button>
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#1b2440] bg-[#0e1426] hover:bg-[#141c33] text-sm font-semibold text-white cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Refresh
            </button>
          </>
        }
      />

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {liveData?.consistencyNote && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
          <span>{liveData.consistencyNote}</span>
        </div>
      )}

      {editingProfile && (
        <Card
          title="Your Investor Preference Profile"
          subtitle="Stored for your account only (separate from KYC records). Budget is compared against each property's entry price per token."
        >
          <form onSubmit={handleSaveProfile} className="space-y-5">
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="ds-budget" className="block text-xs font-semibold uppercase tracking-wider text-[#98a2c3] mb-1.5">
                  Max Budget / Token (LKR)
                </label>
                <input
                  id="ds-budget"
                  type="number"
                  min={1}
                  max={500000000}
                  required
                  value={form.budgetLkr}
                  onChange={(e) => setForm({ ...form, budgetLkr: e.target.value })}
                  className="w-full rounded-xl border border-[#1b2440] bg-[#0e1426] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-400"
                />
              </div>

              <div>
                <label htmlFor="ds-goal" className="block text-xs font-semibold uppercase tracking-wider text-[#98a2c3] mb-1.5">
                  Primary Goal
                </label>
                <select
                  id="ds-goal"
                  value={form.goal}
                  onChange={(e) => setForm({ ...form, goal: e.target.value })}
                  className="w-full rounded-xl border border-[#1b2440] bg-[#0e1426] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-400"
                >
                  {GOAL_OPTIONS.map(([val, label]) => (
                    <option key={val} value={val}>{label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ds-horizon" className="block text-xs font-semibold uppercase tracking-wider text-[#98a2c3] mb-1.5">
                  Horizon (Months)
                </label>
                <input
                  id="ds-horizon"
                  type="number"
                  min={1}
                  max={600}
                  value={form.horizonMonths}
                  onChange={(e) => setForm({ ...form, horizonMonths: e.target.value })}
                  className="w-full rounded-xl border border-[#1b2440] bg-[#0e1426] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-400"
                />
              </div>

              <div>
                <label htmlFor="ds-drop" className="block text-xs font-semibold uppercase tracking-wider text-[#98a2c3] mb-1.5">
                  If Value Drops 20%
                </label>
                <select
                  id="ds-drop"
                  value={form.dropReaction}
                  onChange={(e) => setForm({ ...form, dropReaction: e.target.value })}
                  className="w-full rounded-xl border border-[#1b2440] bg-[#0e1426] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-400"
                >
                  {DROP_OPTIONS.map(([val, label]) => (
                    <option key={val} value={val}>{label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#98a2c3] mb-2">
                  Preferred Location Band (leave empty for any)
                </p>
                <div className="flex flex-wrap gap-2">
                  {LOCATION_OPTIONS.map(([id, label]) => {
                    const active = form.locations.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setForm({ ...form, locations: toggleItem(form.locations, id) })}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                          active
                            ? "bg-indigo-600 text-white"
                            : "border border-[#1b2440] bg-[#0e1426] text-[#c3cae2] hover:text-white"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#98a2c3] mb-2">
                  Preferred Property Type (leave empty for any)
                </p>
                <div className="flex flex-wrap gap-2">
                  {TYPE_OPTIONS.map(([id, label]) => {
                    const active = form.types.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setForm({ ...form, types: toggleItem(form.types, id) })}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                          active
                            ? "bg-indigo-600 text-white"
                            : "border border-[#1b2440] bg-[#0e1426] text-[#c3cae2] hover:text-white"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                {saving ? "Scoring…" : "Save Preferences & Score"}
              </button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <p className="text-sm text-[#98a2c3]">Scoring properties with the ML model…</p>
      ) : hasProfile && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <Stat
              label="Tokenized properties"
              icon={Building2}
              value={liveData.tokenizedCount}
              note="Eligible on platform"
            />
            <Stat
              label="Recommended matches"
              icon={CheckCircle2}
              tone="up"
              value={liveData.recommended.length}
              note="Pass all 3 profile checks"
            />
            <Stat
              label="Outside profile"
              icon={Info}
              tone="warn"
              value={liveData.outside.length}
              note="Failed budget, location, or type"
            />
            <Stat
              label="Saved budget"
              icon={Sparkles}
              value={formatLKR(liveData.profile.budgetLkr)}
              note={`Model ${liveData.modelVersion}`}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTab("live")}
              className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
                tab === "live"
                  ? "bg-indigo-600 text-white"
                  : "border border-[#1b2440] bg-[#0e1426] text-[#c3cae2] hover:text-white"
              }`}
            >
              Tokenized Properties ({liveData.tokenizedCount})
            </button>
            <button
              type="button"
              onClick={() => setTab("benchmark")}
              className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
                tab === "benchmark"
                  ? "bg-indigo-600 text-white"
                  : "border border-[#1b2440] bg-[#0e1426] text-[#c3cae2] hover:text-white"
              }`}
            >
              Colombo Market Benchmark ({benchmarkData?.matchCount ?? "…"})
            </button>
          </div>

          {tab === "live" ? (
            liveData.tokenizedCount === 0 ? (
              <Card title="No tokenized properties on the platform yet">
                <Empty>
                  Once an Asset Owner submits a property and it is verified and tokenized, your personalized recommendations will appear here automatically. Switch to the <strong>Colombo Market Benchmark</strong> tab above to test your profile against the 4,317 real Colombo land listings.
                </Empty>
              </Card>
            ) : (
              <div className="space-y-6">
                <section className="space-y-3">
                  <h2 className="text-lg font-semibold text-white">
                    Recommended Tokenized Properties ({liveData.recommended.length})
                  </h2>
                  {liveData.recommended.length ? (
                    <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {liveData.recommended.map((prop) => (
                        <AssetMatchCard
                          key={prop.propertyId}
                          prop={prop}
                          formatLKR={formatLKR}
                          explanation={explanations[prop.assetId]}
                          loadingExplain={explainingId === prop.assetId}
                          onExplain={handleExplain}
                        />
                      ))}
                    </div>
                  ) : (
                    <Card>
                      <Empty>
                        No tokenized property currently satisfies all three rules for your saved preferences. Try adjusting your budget or location filter above.
                      </Empty>
                    </Card>
                  )}
                </section>

                {liveData.outside.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-white">
                      Outside Your Profile ({liveData.outside.length})
                    </h2>
                    <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {liveData.outside.map((prop) => (
                        <AssetMatchCard
                          key={prop.propertyId}
                          prop={prop}
                          formatLKR={formatLKR}
                          explanation={explanations[prop.assetId]}
                          loadingExplain={explainingId === prop.assetId}
                          onExplain={handleExplain}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )
          ) : (
            <Card
              title="Colombo Land Market Benchmark (2021 Dataset)"
              subtitle={
                benchmarkData
                  ? `${benchmarkData.matchCount.toLocaleString()} of ${benchmarkData.listingCount.toLocaleString()} real Colombo land adverts matched your budget/preferences (showing top ${benchmarkData.shown}). These are market adverts, not tokenized properties.`
                  : "Scoring 4,317 Colombo land listings with Random Forest (land-v1)…"
              }
            >
              {benchmarkLoading ? (
                <p className="text-sm text-[#98a2c3]">Running ML market benchmark…</p>
              ) : !benchmarkData?.results?.length ? (
                <Empty>No 2021 Colombo land adverts matched that budget/filter combination (remember whole-perch land prices are higher than fractional token prices).</Empty>
              ) : (
                <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {benchmarkData.results.map((item) => (
                    <div
                      key={item.listingId}
                      className="rounded-xl border border-[#1b2440] bg-[#0e1426] p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs text-[#6b7599]">{item.listingId} · {item.postedDate}</p>
                          <h3 className="text-base font-bold text-white capitalize">{item.area}</h3>
                        </div>
                        <Badge tone="good">{Math.round(item.matchProbability * 100)}% match</Badge>
                      </div>
                      <p className="text-lg font-bold text-emerald-300 tabular-nums">
                        {formatLKR(item.pricePerPerch)} <span className="text-xs font-normal text-[#98a2c3]">/ perch</span>
                      </p>
                      <p className="text-xs text-[#98a2c3]">
                        {item.landSizePerches} perches · {item.distanceFromFort} km from Fort · {item.landType}
                      </p>
                      <ul className="space-y-1 text-xs text-[#c3cae2]">
                        {item.reasons.map((r) => (
                          <li key={r}>• {r}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </>
      )}

      <p className="text-xs text-[#6b7599] border-t border-[#1b2440] pt-4">
        Disclosure: A token represents a fractional record on the platform&apos;s smart contracts and does not, by itself, transfer legal title to the property. Match scores reflect proximity to your stated preferences only and are not financial advice or guaranteed returns.
      </p>
    </div>
  );
}
