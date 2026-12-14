import { useState } from "react";
import { RefreshCw } from "lucide-react";
import WholeAssetSalesSection from "../components/market/WholeAssetSalesSection";
import { PageHeader, ActionButton, pageClass } from "../components/ui/dash";

// Full-property sale: a buyer offers a price for the whole property, token holders vote (a signed
// vote costs the holder no gas), the platform confirms the legal transfer, and the price is paid
// out to every holder by the tokens they hold when voting opened.
export default function PropertySales() {
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className={pageClass}>
      <PageHeader
        title="Whole-property sales"
        subtitle="A buyer can offer to buy a whole property. Token holders vote, and the sale goes ahead only if at least 75% of ALL tokens vote yes within 7 days (Companies Act No. 7 of 2007, Section 143). Everyone is then paid by the tokens they hold, whether or not they voted yes."
        actions={<ActionButton onClick={() => setRefreshKey((k) => k + 1)} icon={RefreshCw}>Refresh</ActionButton>}
      />
      <WholeAssetSalesSection key={refreshKey} compact />
    </div>
  );
}
