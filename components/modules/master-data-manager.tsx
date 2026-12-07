"use client";

import { useState, useTransition, type FormEvent } from "react";
import AccessControlManager from "@/components/auth/access-control-manager";
import { Field, ModuleHeader, SectionCard, StatusAlert, TabNav } from "@/components/ui/primitives";
import {
  addPartyAction,
  addQualityAction,
  refreshMasterDataAction,
} from "@/app/actions/master-data";
import type { MasterDataBootstrap, MasterDataViewState } from "@/lib/master-data-types";

type MasterDataTab = "parties" | "qualities" | "access";

export default function MasterDataManager({
  initialData,
  canManageAccess,
}: {
  initialData: MasterDataBootstrap;
  canManageAccess: boolean;
}) {
  const [reference, setReference] = useState(initialData.reference);
  const [activeTab, setActiveTab] = useState<MasterDataTab>("parties");
  const [partyName, setPartyName] = useState("");
  const [packType, setPackType] = useState("Lump");
  const [contactNo, setContactNo] = useState("");
  const [finishedQuality, setFinishedQuality] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [greigeQuality, setGreigeQuality] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; tone: "success" | "error" } | null>(null);
  const [isPending, startTransition] = useTransition();

  const tabs = [
    { id: "parties", label: "Parties & Packing" },
    { id: "qualities", label: "Qualities & Greige Mapping" },
    ...(canManageAccess ? [{ id: "access", label: "Access Control" }] : []),
  ];

  function applyReferenceUpdate(next: MasterDataViewState) {
    setReference(next);
  }

  function handleRefresh() {
    startTransition(async () => {
      try {
        const result = await refreshMasterDataAction();
        applyReferenceUpdate(result);
        setFeedback(result.status === "SUCCESS"
          ? { message: "Reference lists refreshed.", tone: "success" }
          : { message: result.message ?? "Reference lists could not be refreshed.", tone: "error" });
      } catch {
        setFeedback({ message: "Reference lists could not be refreshed. Try again.", tone: "error" });
      }
    });
  }

  function handlePartySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      try {
        const result = await addPartyAction({ partyName, packType, contactNo });
        if (result.status === "SUCCESS") {
          setReference((current) => ({
            ...current,
            status: "SUCCESS",
            parties: result.parties,
            partyPackMap: result.partyPackMap,
          }));
          setPartyName("");
          setContactNo("");
          setFeedback({ message: result.message, tone: "success" });
        } else {
          setFeedback({ message: result.message, tone: "error" });
        }
      } catch {
        setFeedback({ message: "The Party could not be saved. Check the connection and try again.", tone: "error" });
      }
    });
  }

  function handleQualitySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      try {
        const result = await addQualityAction({ finishedQuality, merchantName, greigeQuality });
        if (result.status === "SUCCESS") {
          setReference((current) => ({
            ...current,
            status: "SUCCESS",
            qualities: result.qualities,
            greigeQualities: result.greigeQualities,
            merchantMap: result.merchantMap,
          }));
          setFinishedQuality("");
          setMerchantName("");
          setGreigeQuality("");
          setFeedback({ message: result.message, tone: "success" });
        } else {
          setFeedback({ message: result.message, tone: "error" });
        }
      } catch {
        setFeedback({ message: "The Quality could not be saved. Check the connection and try again.", tone: "error" });
      }
    });
  }

  const partyRows = reference.parties.map((party) => ({
    party,
    packType: reference.partyPackMap[party.toUpperCase()] ?? "—",
  }));
  const qualityRows = reference.qualities.map((quality) => ({
    quality,
    merchant: reference.merchantMap[quality.toUpperCase()]?.merchant ?? "—",
  }));

  return (
    <section>
      <ModuleHeader
        title="Master Data"
        subtitle="Manage parties, packing preferences, qualities, greige mappings, and (for Admins) Access_Control roles."
        actions={
          <button className="button button-secondary" disabled={isPending} onClick={handleRefresh} type="button">
            {isPending ? "Refreshing…" : "Refresh Reference"}
          </button>
        }
      />

      {reference.status === "ERROR" && reference.message
        ? <StatusAlert tone="error">{reference.message}</StatusAlert>
        : null}
      {feedback ? <StatusAlert tone={feedback.tone}>{feedback.message}</StatusAlert> : null}

      <TabNav
        activeId={activeTab}
        items={tabs}
        label="Master data sections"
        onChange={(id) => setActiveTab(id as MasterDataTab)}
      />

      {activeTab === "parties" ? (
        <div className="master-data-content">
          <SectionCard title="Add or update party">
            <form className="field-grid" onSubmit={handlePartySubmit}>
              <Field label="Party Name" span={4}>
                <input
                  autoComplete="organization"
                  className="control"
                  onChange={(event) => setPartyName(event.target.value)}
                  required
                  value={partyName}
                />
              </Field>
              <Field label="Pack Type" span={4}>
                <input
                  className="control"
                  onChange={(event) => setPackType(event.target.value)}
                  value={packType}
                />
              </Field>
              <Field label="Contact Number" span={4}>
                <input
                  autoComplete="tel"
                  className="control"
                  onChange={(event) => setContactNo(event.target.value)}
                  value={contactNo}
                />
              </Field>
              <div className="form-actions full-grid-column">
                <button className="button button-primary" disabled={isPending} type="submit">
                  {isPending ? "Saving…" : "Save Party"}
                </button>
              </div>
            </form>
          </SectionCard>
          <SectionCard title="Parties & packing preferences">
            <div className="table-wrap">
              <table className="data-table">
                <caption>Current parties from Reference</caption>
                <thead><tr><th scope="col">Party</th><th scope="col">Pack Type</th></tr></thead>
                <tbody>
                  {partyRows.length ? partyRows.map((row) => (
                    <tr key={row.party}>
                      <td>{row.party}</td>
                      <td>{row.packType}</td>
                    </tr>
                  )) : (
                    <tr><td className="empty-state" colSpan={2}>No parties found in Reference.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      ) : null}

      {activeTab === "qualities" ? (
        <div className="master-data-content">
          <SectionCard title="Add or update quality">
            <form className="field-grid" onSubmit={handleQualitySubmit}>
              <Field label="Finished Quality" span={4}>
                <input
                  className="control"
                  onChange={(event) => setFinishedQuality(event.target.value)}
                  required
                  value={finishedQuality}
                />
              </Field>
              <Field label="Merchant Name" span={4}>
                <input
                  className="control"
                  onChange={(event) => setMerchantName(event.target.value)}
                  value={merchantName}
                />
              </Field>
              <Field label="Greige Quality (optional)" span={4}>
                <input
                  className="control"
                  onChange={(event) => setGreigeQuality(event.target.value)}
                  value={greigeQuality}
                />
              </Field>
              <div className="form-actions full-grid-column">
                <button className="button button-primary" disabled={isPending} type="submit">
                  {isPending ? "Saving…" : "Save Quality"}
                </button>
              </div>
            </form>
          </SectionCard>
          <SectionCard title="Finished qualities">
            <div className="table-wrap">
              <table className="data-table">
                <caption>Current qualities from Reference</caption>
                <thead><tr><th scope="col">Finished Quality</th><th scope="col">Merchant</th></tr></thead>
                <tbody>
                  {qualityRows.length ? qualityRows.map((row) => (
                    <tr key={row.quality}>
                      <td>{row.quality}</td>
                      <td>{row.merchant}</td>
                    </tr>
                  )) : (
                    <tr><td className="empty-state" colSpan={2}>No qualities found in Reference.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
          <SectionCard title="Greige to finished quality mappings">
            <div className="table-wrap">
              <table className="data-table">
                <caption>Current greige mappings from Reference</caption>
                <thead><tr><th scope="col">Greige Quality</th><th scope="col">Finished Quality</th></tr></thead>
                <tbody>
                  {reference.greigeQualities.length ? reference.greigeQualities.map((mapping) => (
                    <tr key={`${mapping.greige}-${mapping.finished}`}>
                      <td>{mapping.greige}</td>
                      <td>{mapping.finished}</td>
                    </tr>
                  )) : (
                    <tr><td className="empty-state" colSpan={2}>No greige mappings found in Reference.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      ) : null}

      {activeTab === "access" && canManageAccess ? (
        <AccessControlManager
          entries={initialData.accessEntries}
          loadError={initialData.accessError}
        />
      ) : null}
    </section>
  );
}
