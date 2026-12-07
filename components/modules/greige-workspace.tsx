"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type FormEvent } from "react";
import Modal from "@/components/ui/modal";
import { createWeaverPO, refreshGreigeData, submitGreige } from "@/lib/greige-actions";
import type {
  GreigeActionResponse,
  GreigeBootstrap,
  OpenWeaverPO,
  SubmitGreigePayload,
} from "@/lib/greige-types";
import { EmptyTableRow, Field, ModuleHeader, PageFrame, StatusAlert } from "@/components/ui/primitives";

export default function GreigeWorkspace({ bootstrap }: { bootstrap: GreigeBootstrap }) {
  const router = useRouter();
  const [showPoForm, setShowPoForm] = useState(false);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "success" | "error" | "warning"; text: string } | null>(
    bootstrap.status === "ERROR" ? { tone: "error", text: bootstrap.message ?? "Access denied." } : null,
  );
  const [selectedPo, setSelectedPo] = useState("");
  const [billedMtrs, setBilledMtrs] = useState("");
  const [fgLotNo, setFgLotNo] = useState("");
  const canMutate = bootstrap.role === "Admin" || bootstrap.role === "Management";

  const selected = useMemo(
    () => bootstrap.openWeaverPOs.find((po) => po.poNum === selectedPo),
    [bootstrap.openWeaverPOs, selectedPo],
  );
  const billed = Number(billedMtrs) || 0;
  const tolerance = selected ? Math.round(selected.balance * 1.05 * 100) / 100 : 0;
  const toleranceExceeded = Boolean(selected && billed > tolerance);

  function handleResult(result: GreigeActionResponse) {
    if (result.status === "SUCCESS") {
      setMessage({ tone: "success", text: result.message });
    } else if (result.status === "PARTIAL_SUCCESS") {
      setMessage({ tone: "warning", text: result.message });
    } else {
      setMessage({ tone: "error", text: result.message });
    }
  }

  function refreshPage() {
    startTransition(async () => {
      await refreshGreigeData();
      router.refresh();
    });
  }

  function submitPo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await createWeaverPO({
        poNum: String(form.get("poNum") ?? "").trim(),
        date: String(form.get("date") ?? "").trim(),
        weaver: String(form.get("weaver") ?? "").trim(),
        greigeQuality: String(form.get("greigeQuality") ?? "").trim(),
        orderedQty: Number(form.get("orderedQty")),
        rate: Number(form.get("rate")),
      });
      handleResult(result);
      if (result.status === "SUCCESS") setShowPoForm(false);
      router.refresh();
    });
  }

  function submitIntake(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    const payload: SubmitGreigePayload = {
      poNum: selected.poNum,
      invoice: String(form.get("invoice") ?? "").trim(),
      mtrs: billed,
      mill: String(form.get("mill") ?? "").trim(),
      dyeingRate: Number(form.get("dyeingRate")),
      fgLotNo,
      date: String(form.get("date") ?? "").trim(),
      weaver: selected.weaver,
      quality: selected.quality,
      rate: selected.rate,
      expectedFg: String(form.get("expectedFg") ?? "").trim(),
    };
    startTransition(async () => {
      const result = await submitGreige(payload);
      handleResult(result);
      if (result.status === "SUCCESS") {
        setSelectedPo("");
        setBilledMtrs("");
        setFgLotNo("");
      }
      router.refresh();
    });
  }

  return (
    <PageFrame>
      <ModuleHeader
        title="Greige Intake & Mill Issue"
        subtitle="Receive weaver greige against open purchase orders and issue material directly to dyeing mills."
        actions={
          <>
            <button className="button button-secondary button-small" disabled={pending} onClick={refreshPage} type="button">{pending ? "Refreshing…" : "Refresh"}</button>
            {bootstrap.role === "Admin" || bootstrap.role === "Management" ? (
              <button
                aria-expanded={showPoForm}
                className="button button-secondary button-small"
                onClick={() => setShowPoForm((shown) => !shown)}
                type="button"
              >
                {showPoForm ? "Close new PO" : "+ New Weaver PO"}
              </button>
            ) : null}
          </>
        }
      />
      {message ? <StatusAlert tone={message.tone} title={message.tone === "success" ? "Success" : message.tone === "warning" ? "Partial success" : "Unable to complete"}>{message.text}</StatusAlert> : null}
      {bootstrap.status === "ERROR" ? <StatusAlert tone="error" title="Authorization required">Sign in with an identity configured in Access_Control and refresh this page.</StatusAlert> : null}

      <Modal open={showPoForm} onClose={() => setShowPoForm(false)} title="Create New Weaver Greige PO">
        <form onSubmit={submitPo}>
          <div className="field-grid modal-body">
            <Field label="PO Number" span={3}><input name="poNum" autoComplete="off" defaultValue={bootstrap.nextPoNum} /></Field>
            <Field label="PO Date" span={3}><input name="date" type="date" /></Field>
            <Field label="Weaver Name *" span={6}><input name="weaver" autoComplete="organization" required /></Field>
            <Field label="Greige Quality *" span={6}>
              <select name="greigeQuality" defaultValue="" required>
                <option value="" disabled>Select greige quality</option>
                {bootstrap.greigeQualities.map((quality) => <option key={quality.greige} value={quality.greige}>{quality.greige}</option>)}
              </select>
            </Field>
            <Field label="Ordered Mtrs *" span={3}><input name="orderedQty" min="0.01" required step="0.01" type="number" /></Field>
            <Field label="Rate ₹ / Mtr *" span={3}><input name="rate" min="0" required step="0.01" type="number" /></Field>
          </div>
          <div className="form-actions"><button className="button button-primary" disabled={pending} type="submit">{pending ? "Saving…" : "Save PO"}</button></div>
        </form>
      </Modal>

      <form className="section-card" onSubmit={submitIntake}>
        <div className="section-label">Step 1: Weaver Greige Receipt · Step 2: Dyeing Mill Issue</div>
        <div className="field-grid">
          <Field label="Inward Date *" span={3}><input name="date" required type="date" /></Field>
          <Field label="Open Weaver PO *" span={5}>
            <select value={selectedPo} onChange={(event) => setSelectedPo(event.target.value)} required>
              <option disabled value="">Select an open PO</option>
              {bootstrap.openWeaverPOs.map((po) => <option key={po.poNum} value={po.poNum}>{po.poNum} · {po.weaver} · {po.quality}</option>)}
            </select>
          </Field>
          <Field label="Weaver Name" span={4}><input readOnly value={selected?.weaver ?? ""} /></Field>
          <Field label="Greige Quality" span={3}><input readOnly value={selected?.quality ?? ""} /></Field>
          <Field label="Expected FG Quality" span={3}><input name="expectedFg" value={selected?.expectedFg ?? ""} readOnly /></Field>
          <Field label="Agreed RM Rate (₹ / Mtr)" span={3}><input readOnly type="number" value={selected?.rate ?? 0} /></Field>
          <Field label="PO Balance Pending (Mtrs)" span={3}><input readOnly value={selected?.balance ?? ""} /></Field>
          <Field label="Weaver Challan / Invoice No *" span={3}><input name="invoice" autoComplete="off" required /></Field>
          <Field label="Billed Greige Length (Mtrs) *" span={3} hint={selected ? `Maximum with 5% tolerance: ${tolerance} m` : undefined}>
            <input min="0.01" max={tolerance || undefined} onChange={(event) => setBilledMtrs(event.target.value)} required step="0.01" type="number" value={billedMtrs} />
          </Field>
          <Field label="Issue to Dyeing Mill *" span={3}>
            <input name="mill" autoComplete="organization" list="mill-options" required />
            <datalist id="mill-options">{bootstrap.mills.map((mill) => <option key={mill} value={mill} />)}</datalist>
          </Field>
          <Field label="Dyeing Rate (₹ / Mtr) *" span={3}><input name="dyeingRate" min="0" required step="0.01" type="number" /></Field>
          <Field label="Mill FG Lot *" span={3}><input autoComplete="off" onChange={(event) => setFgLotNo(event.target.value)} required value={fgLotNo} /></Field>
        </div>
        {toleranceExceeded ? <StatusAlert tone="warning" title="Tolerance exceeded">Billed meters exceed the PO balance beyond the 5% tolerance.</StatusAlert> : null}
        {!canMutate ? <StatusAlert tone="warning" title="Read-only role">Greige mutations require Admin or Management access.</StatusAlert> : null}
        <div className="form-actions"><button className="button button-primary" disabled={pending || bootstrap.status === "ERROR" || !canMutate || toleranceExceeded || !selected} type="submit">{pending ? "Recording…" : "Record receipt & issue"}</button></div>
      </form>

      <div className="split-layout">
        <section className="section-card">
          <h2 className="section-label">Open Weaver POs</h2>
          <div className="table-wrap"><table className="data-table">
            <caption>Purchase orders awaiting receipt</caption>
            <thead><tr><th>PO #</th><th>Weaver</th><th>Greige Quality</th><th>Balance</th><th>Rate</th></tr></thead>
            <tbody>{bootstrap.openWeaverPOs.length ? bootstrap.openWeaverPOs.map((po: OpenWeaverPO) => (
              <tr key={po.poNum}><td>{po.poNum}</td><td>{po.weaver}</td><td>{po.quality}</td><td>{po.balance}</td><td>{po.rate}</td></tr>
            )) : <EmptyTableRow columns={5}>No open purchase orders.</EmptyTableRow>}</tbody>
          </table></div>
        </section>
        <section className="section-card">
          <h2 className="section-label">Pending Mill Dyeing Jobs (WIP)</h2>
          <div className="table-wrap"><table className="data-table">
            <caption>Greige lots currently with dyeing mills</caption>
            <thead><tr><th>RM Lot</th><th>Mill</th><th>FG Lot</th><th>FG Quality</th><th>Greige Mtrs</th></tr></thead>
            <tbody>{bootstrap.openMillJobs.length ? bootstrap.openMillJobs.map((job) => (
              <tr key={`${job.rmLotId}-${job.fgLotNo}`}><td>{job.rmLotId}</td><td>{job.mill}</td><td>{job.fgLotNo}</td><td>{job.fgQuality}</td><td>{job.greigeMtrs}</td></tr>
            )) : <EmptyTableRow columns={5}>No pending mill jobs.</EmptyTableRow>}</tbody>
          </table></div>
        </section>
      </div>
    </PageFrame>
  );
}
