import type { Metadata } from "next";
import { Suspense } from "react";
import StickerSearch from "@/components/modules/sticker-search";
import { loadFinishedGoodsBootstrap } from "@/lib/finished-goods-data";

export const metadata: Metadata = { title: "Print / Re-Print Stickers" };

function ReprintFallback() {
  return (
    <section aria-busy="true" aria-live="polite" className="module-view">
      <div className="section-card">Loading sticker and recent lot data…</div>
    </section>
  );
}

async function ReprintContent() {
  const bootstrap = await loadFinishedGoodsBootstrap();
  return <StickerSearch recentLots={bootstrap.recentLots} />;
}

export default function ReprintPage() {
  return (
    <Suspense fallback={<ReprintFallback />}>
      <ReprintContent />
    </Suspense>
  );
}
