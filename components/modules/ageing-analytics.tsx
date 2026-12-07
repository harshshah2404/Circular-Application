"use client";

import { useState, useTransition } from "react";
import { refreshAnalyticsAction } from "@/app/actions/analytics";
import ActionButton from "@/components/ui/action-button";
import SearchInput from "@/components/ui/search-input";
import {
  DataTable,
  Field,
  ModuleHeader,
  PageFrame,
  StatusAlert,
  TabNav,
} from "@/components/ui/primitives";
import type {
  AgedLotRow,
  AnalyticsData,
  AnalyticsResult,
  AgeingBucketKey,
  QualityAnalyticsRow,
  ShadeAnalyticsRow,
} from "@/lib/analytics-types";

const analyticsTabs = [
  { id: "pivot", label: "Quality & Shade Pivot" },
  { id: "top10", label: "🎯 Top 10 Priority & Excess" },
  { id: "ageing", label: "Roll Ageing" },
];

const bucketOptions: ReadonlyArray<{ id: AgeingBucketKey | "ALL"; label: string }> = [
  { id: "ALL", label: "All ageing buckets" },
  { id: "90_PLUS", label: "90+ days" },
  { id: "61_90", label: "61–90 days" },
  { id: "31_60", label: "31–60 days" },
  { id: "0_30", label: "0–30 days" },
];

const qualityColumns = [
  { key: "quality", title: "Quality", render: (row: QualityAnalyticsRow) => row.itemCode },
  { key: "stock", title: "Stock (Mtrs)", render: (row: QualityAnalyticsRow) => formatNumber(row.stockMtrs) },
  { key: "takas", title: "Takas", render: (row: QualityAnalyticsRow) => formatNumber(row.takas) },
  { key: "demand", title: "Open Demand", render: (row: QualityAnalyticsRow) => formatNumber(row.openDemand) },
  { key: "allotted", title: "Allotted (Mtrs)", render: (row: QualityAnalyticsRow) => formatNumber(row.allottedMtrs) },
  { key: "0_30", title: "0–30 Days", render: (row: QualityAnalyticsRow) => formatNumber(row.b0_30) },
  { key: "31_60", title: "31–60 Days", render: (row: QualityAnalyticsRow) => formatNumber(row.b31_60) },
  { key: "61_90", title: "61–90 Days", render: (row: QualityAnalyticsRow) => formatNumber(row.b61_90) },
  { key: "90_PLUS", title: "90+ Days", render: (row: QualityAnalyticsRow) => formatNumber(row.b90_plus) },
  { key: "free", title: "Net Free", render: (row: QualityAnalyticsRow) => formatNumber(row.netFree) },
];

const shadeColumns = [
  { key: "quality", title: "Quality", render: (row: ShadeAnalyticsRow) => row.itemCode },
  { key: "shade", title: "Shade", render: (row: ShadeAnalyticsRow) => row.colour || "—" },
  { key: "stock", title: "Stock (Mtrs)", render: (row: ShadeAnalyticsRow) => formatNumber(row.stockMtrs) },
  { key: "takas", title: "Takas", render: (row: ShadeAnalyticsRow) => formatNumber(row.takas) },
  { key: "demand", title: "Open Demand", render: (row: ShadeAnalyticsRow) => formatNumber(row.openDemand) },
  { key: "allotted", title: "Allotted (Mtrs)", render: (row: ShadeAnalyticsRow) => formatNumber(row.allottedMtrs) },
  { key: "free", title: "Net Free", render: (row: ShadeAnalyticsRow) => formatNumber(row.netFree) },
  { key: "cost", title: "Avg. Landed Cost", render: (row: ShadeAnalyticsRow) => formatCurrency(row.avgLandedCost) },
];

const lotColumns = [
  { key: "lot", title: "Lot No", render: (row: AgedLotRow) => row.lotNo },
  { key: "quality", title: "Quality", render: (row: AgedLotRow) => row.itemCode },
  { key: "mill", title: "Mill", render: (row: AgedLotRow) => row.mill },
  { key: "billDate", title: "Bill Date", render: (row: AgedLotRow) => row.billDate },
  { key: "age", title: "Age (Days)", render: (row: AgedLotRow) => formatNumber(row.ageDays) },
  { key: "takas", title: "Active Takas", render: (row: AgedLotRow) => formatNumber(row.takas) },
  { key: "stock", title: "Stock (Mtrs)", render: (row: AgedLotRow) => formatNumber(row.mtrs) },
];

function formatNumber(value: number): string {
  return value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function formatCurrency(value: number): string {
  return value.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

function QualityTopTable({
  caption,
  rows,
}: {
  caption: string;
  rows: readonly QualityAnalyticsRow[];
}) {
  return (
    <DataTable
      caption={caption}
      columns={[
        { key: "quality", title: "Quality", render: (row) => row.itemCode },
        { key: "stock", title: "Stock", render: (row) => formatNumber(row.stockMtrs) },
        { key: "demand", title: "Open Demand", render: (row) => formatNumber(row.openDemand) },
        { key: "free", title: "Net Free", render: (row) => formatNumber(row.netFree) },
      ]}
      emptyState="No quality rows available."
      rowKey={(row) => row.itemCode}
      rows={rows}
    />
  );
}

function ShadeTopTable({
  caption,
  rows,
}: {
  caption: string;
  rows: readonly ShadeAnalyticsRow[];
}) {
  return (
    <DataTable
      caption={caption}
      columns={[
        { key: "quality", title: "Quality", render: (row) => row.itemCode },
        { key: "shade", title: "Shade", render: (row) => row.colour || "—" },
        { key: "stock", title: "Stock", render: (row) => formatNumber(row.stockMtrs) },
        { key: "demand", title: "Open Demand", render: (row) => formatNumber(row.openDemand) },
        { key: "free", title: "Net Free", render: (row) => formatNumber(row.netFree) },
      ]}
      emptyState="No shade rows available."
      rowKey={(row) => `${row.itemCode}||${row.colour}`}
      rows={rows}
    />
  );
}

function AnalyticsViews({ data }: { data: AnalyticsData }) {
  const [tab, setTab] = useState("pivot");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"QUALITY" | "SHADE" | "SHORTAGE">("QUALITY");
  const [ageFilter, setAgeFilter] = useState<AgeingBucketKey | "ALL">("ALL");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleQualities = data.qualityPivot.filter((row) =>
    row.itemCode.toLocaleLowerCase().includes(normalizedQuery),
  );
  const visibleShades = data.shadePivot.filter((row) =>
    `${row.itemCode} ${row.colour}`.toLocaleLowerCase().includes(normalizedQuery),
  );
  const filteredQualities = visibleQualities.filter((row) => view !== "SHORTAGE" || row.netFree < 0);
  const filteredShades = visibleShades.filter((row) => view !== "SHORTAGE" || row.netFree < 0);
  const visibleLots = data.agedLots.filter((lot) => ageFilter === "ALL" || lot.bucket === ageFilter);
  const totalStock = data.kpis.totalStockMtrs;

  return (
    <>
      <section className="section-card" aria-label="Ageing distribution">
        <div className="section-label">Stock Ageing Breakdown by Bill Date</div>
        <div className="stat-grid" aria-label="Ageing buckets">
          {(Object.entries(data.buckets) as [AgeingBucketKey, (typeof data.buckets)[AgeingBucketKey]][]).map(([key, bucket]) => {
            const percent = totalStock > 0 ? Math.min(100, (bucket.mtrs / totalStock) * 100) : 0;
            return (
              <div className="stat-card" key={key}>
                <span>{bucket.label}</span>
                <strong>{formatNumber(bucket.mtrs)} m</strong>
                <small className="muted">{formatNumber(bucket.takas)} takas · {percent.toFixed(1)}%</small>
                <div aria-label={`${bucket.label}: ${percent.toFixed(1)}% of stock`} className="progress-track" role="img">
                  <div className="progress-fill" style={{ width: `${percent}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <TabNav activeId={tab} items={analyticsTabs} label="Analytics views" onChange={setTab} />

      {tab === "pivot" ? (
        <section className="section-card section-gap-top">
          <div className="field-grid align-end field-grid-bottom-compact">
            <SearchInput
              label="Filter quality or shade"
              onChange={setQuery}
              placeholder="e.g. Pure Linen or C31"
              span={6}
              value={query}
            />
            <Field label="View" span={4}>
              <select onChange={(event) => setView(event.currentTarget.value as typeof view)} value={view}>
                <option value="QUALITY">Summary by quality</option>
                <option value="SHADE">Quality × shade</option>
                <option value="SHORTAGE">Shortages only</option>
              </select>
            </Field>
            <div className="field field-span-2"><span className="field-label">Order</span><span className="tag">Least → most free</span></div>
          </div>
          {view === "QUALITY" || view === "SHORTAGE" ? (
            <DataTable
              caption="Net free stock by quality, least to most available"
              columns={qualityColumns}
              emptyState={query ? `No matching rows for “${query}”.` : "No quality analytics rows are available."}
              rowKey={(row) => row.itemCode}
              rows={filteredQualities}
            />
          ) : (
            <DataTable
              caption="Net free stock by quality and shade, least to most available"
              columns={shadeColumns}
              emptyState={query ? `No matching rows for “${query}”.` : "No shade analytics rows are available."}
              rowKey={(row) => `${row.itemCode}||${row.colour}`}
              rows={filteredShades}
            />
          )}
        </section>
      ) : tab === "top10" ? (
        <>
          <div className="split-layout section-gap-top">
            <section className="section-card">
              <h2 className="section-label">🔴 Top 10 Priority Qualities</h2>
              <p className="muted">Lowest net free stock, with open demand prioritized.</p>
              <QualityTopTable caption="Qualities with the lowest net free stock" rows={data.top10PriorityQualities} />
            </section>
            <section className="section-card">
              <h2 className="section-label">🟢 Top 10 Excess Qualities</h2>
              <p className="muted">Highest net free stock, then highest physical stock.</p>
              <QualityTopTable caption="Qualities with the highest net free stock" rows={data.top10ExcessQualities} />
            </section>
          </div>
          <div className="split-layout section-gap-top">
            <section className="section-card">
              <h2 className="section-label">🔴 Top 10 Priority Shades</h2>
              <p className="muted">Lowest net free stock across quality and shade.</p>
              <ShadeTopTable caption="Shades with the lowest net free stock" rows={data.top10PriorityShades} />
            </section>
            <section className="section-card">
              <h2 className="section-label">🟢 Top 10 Excess Shades</h2>
              <p className="muted">Highest net free stock, then highest physical stock.</p>
              <ShadeTopTable caption="Shades with the highest net free stock" rows={data.top10ExcessShades} />
            </section>
          </div>
        </>
      ) : tab === "ageing" ? (
        <section className="section-card section-gap-top">
          <div className="field-grid field-grid-bottom-compact">
            <Field label="Ageing bucket" span={4}>
              <select onChange={(event) => setAgeFilter(event.currentTarget.value as typeof ageFilter)} value={ageFilter}>
                {bucketOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
            </Field>
          </div>
          <DataTable
            caption="Active inventory lots, oldest first (up to 80 lots)"
            columns={lotColumns}
            emptyState="No active ageing lots match this bucket."
            rowKey={(row) => row.lotNo}
            rows={visibleLots}
          />
        </section>
      ) : null}
    </>
  );
}

export default function AgeingAnalytics({
  initialResult,
}: {
  initialResult: AnalyticsResult;
}) {
  const [result, setResult] = useState(initialResult);
  const [pending, startTransition] = useTransition();
  const data = result.status === "SUCCESS" ? result : null;

  function refresh() {
    startTransition(async () => setResult(await refreshAnalyticsAction()));
  }

  const kpis = data?.kpis;
  const stats = kpis
    ? [
        ["Total stock", `${formatNumber(kpis.totalStockMtrs)} m`],
        ["Active takas", formatNumber(kpis.totalTakas)],
        ["Open demand", `${formatNumber(kpis.totalOpenDemand)} m`],
        ["Open orders", formatNumber(kpis.openOrderCount)],
        ["Allotted stock", `${formatNumber(kpis.totalAllottedMtrs)} m`],
        ["Mill WIP", `${formatNumber(kpis.millWipMtrs)} m`],
        ["Total landed value", formatCurrency(kpis.totalLandedValue)],
        ["Valued metres", `${formatNumber(kpis.valuedMtrs)} m`],
      ]
    : [];

  return (
    <PageFrame>
      <ModuleHeader
        title="Ageing, Stock Valuation & Pivot Analytics"
        subtitle="Inventory value, stock ageing, open demand, allotted stock, and quality/shade priorities."
        actions={
          <>
            <ActionButton className="button-small" disabled icon="⬇" tone="secondary" type="button">Export CSV</ActionButton>
            <ActionButton className="button-small" icon="↻" loading={pending} onClick={refresh} tone="secondary" type="button">
              Refresh
            </ActionButton>
          </>
        }
      />
      {data ? (
        <>
          <div className="stat-grid" aria-label="Inventory summary">
            {stats.map(([label, value]) => (
              <div className="stat-card" key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <AnalyticsViews data={data} />
        </>
      ) : result.status === "ERROR" ? (
        <StatusAlert tone="error" title={result.code === "MISSING_SHEETS" ? "Required sheets missing" : "Analytics unavailable"}>
          {result.message}
        </StatusAlert>
      ) : null}
    </PageFrame>
  );
}
