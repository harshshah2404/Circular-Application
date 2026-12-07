import type { Metadata } from "next";
import ScannerDashboard from "@/components/modules/scanner-dashboard";
import { getCurrentAccessContext } from "@/lib/access-control";
import { loadScannerData } from "@/lib/scanner-data";
import { loadFloorExceptionBootstrap } from "@/lib/floor-exceptions-data";

export const metadata: Metadata = { title: "Scanner Dashboard" };

export default async function ScannerPage() {
  const context = await getCurrentAccessContext();
  const [scannerData, floorExceptionData] = await Promise.all([
    loadScannerData(context.role),
    loadFloorExceptionBootstrap(context),
  ]);
  return (
    <ScannerDashboard
      floorExceptionData={floorExceptionData}
      initialData={scannerData}
      role={context.role}
    />
  );
}
