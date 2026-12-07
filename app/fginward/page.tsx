import type { Metadata } from "next";
import { Suspense } from "react";
import InventoryInput from "@/components/modules/inventory-input";
import { loadFinishedGoodsBootstrap } from "@/lib/finished-goods-data";

export const metadata: Metadata = { title: "Finished Goods Inward" };

function InventoryInputFallback() {
  return (
    <section aria-busy="true" aria-live="polite" className="module-view">
      <div className="section-card">Loading Finished Goods inventory…</div>
    </section>
  );
}

async function InventoryInputContent() {
  const initialData = await loadFinishedGoodsBootstrap();
  return <InventoryInput initialData={initialData} />;
}

export default function InventoryInputPage() {
  return (
    <Suspense fallback={<InventoryInputFallback />}>
      <InventoryInputContent />
    </Suspense>
  );
}
