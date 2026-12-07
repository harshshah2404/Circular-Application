import type { Metadata } from "next";
import { Suspense } from "react";
import MasterDataManager from "@/components/modules/master-data-manager";
import { loadAccessControl, requireRole } from "@/lib/access-control";
import { loadMasterDataView_ } from "@/lib/master-data-data";
import type { MasterDataBootstrap } from "@/lib/master-data-types";

export const metadata: Metadata = { title: "Master Data" };

async function MasterDataContent() {
  const context = await requireRole(["Admin", "Management"]);
  const [reference, accessResult] = await Promise.all([
    loadMasterDataView_(),
    context.role === "Admin" ? loadAccessControl() : Promise.resolve(null),
  ]);
  const initialData: MasterDataBootstrap = {
    reference,
    accessEntries: accessResult?.status === "SUCCESS" ? accessResult.entries : [],
    ...(accessResult?.status === "ERROR" ? { accessError: accessResult.message } : {}),
  };
  return (
    <MasterDataManager
      canManageAccess={context.role === "Admin"}
      initialData={initialData}
    />
  );
}

export default function MasterDataPage() {
  return (
    <Suspense fallback={<div aria-busy="true" className="section-card">Loading master data…</div>}>
      <MasterDataContent />
    </Suspense>
  );
}
