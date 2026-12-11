"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  refreshAccessControlAction,
  removeAccessAction,
  upsertAccessAction,
} from "@/app/actions/access-control";
import type { AccessEntry, AccessMutationResponse, UserRole } from "@/lib/access-control";

interface AccessControlManagerProps {
  entries: AccessEntry[];
  loadError?: string;
}

const editableRoles: Exclude<UserRole, "Unauthorized">[] = ["Admin", "Management", "Floor"];

export default function AccessControlManager({
  entries,
  loadError,
}: AccessControlManagerProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<UserRole, "Unauthorized">>("Floor");
  const [password, setPassword] = useState("");
  const [feedback, setFeedback] = useState("");
  const [isPending, startTransition] = useTransition();

  function showResult(result: AccessMutationResponse) {
    setFeedback(result.message);
    if (result.status === "SUCCESS") router.refresh();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await upsertAccessAction({ email, role, password });
      showResult(result);
      if (result.status === "SUCCESS") {
        setEmail("");
        setPassword("");
      }
    });
  }

  function handleRemove(targetEmail: string) {
    startTransition(async () => {
      showResult(await removeAccessAction({ email: targetEmail }));
    });
  }

  function handleRefresh() {
    startTransition(async () => {
      showResult(await refreshAccessControlAction());
    });
  }

  return (
    <div className="access-control-manager">
      {loadError ? <div className="notice notice-error" role="alert">{loadError}</div> : null}
      <form className="section-card access-control-form" onSubmit={handleSubmit}>
        <h2 className="section-label">Add or update access</h2>
        <label className="access-control-field">
          Google account email
          <input
            autoComplete="email"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />
        </label>
        <label className="access-control-field">
          Role
          <select
            onChange={(event) => {
              const selectedRole = editableRoles.find((option) => option === event.currentTarget.value);
              if (selectedRole) setRole(selectedRole);
            }}
            value={role}
          >
            {editableRoles.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        <label className="access-control-field">
          Password (required for new users; leave blank to keep current)
          <input
            autoComplete="new-password"
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            value={password}
          />
        </label>
        <div className="form-actions">
          <button className="button button-primary" disabled={isPending} type="submit">
            {isPending ? "Saving…" : "Save access"}
          </button>
          <button className="button button-secondary" disabled={isPending} onClick={handleRefresh} type="button">
            Refresh from sheet
          </button>
        </div>
      </form>

      {feedback ? <div className="notice" role="status">{feedback}</div> : null}

      <section className="section-card">
        <div className="section-card-heading">
          <h2 className="section-label">Access_Control users</h2>
          <span className="muted">{entries.length} rows</span>
        </div>
        {entries.length === 0 ? (
          <p className="muted">No access entries were found. Add an Admin account to begin managing access.</p>
        ) : (
          <div className="access-table-scroll">
            <table className="access-control-table">
              <thead>
                <tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Sheet row</th><th scope="col">Action</th></tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={`${entry.sheetRow}-${entry.email}`}>
                    <td>{entry.email}</td>
                    <td><span className="role-badge">{entry.role}</span></td>
                    <td>{entry.sheetRow}</td>
                    <td>
                      <button
                        className="button button-danger button-small"
                        disabled={isPending}
                        onClick={() => handleRemove(entry.email)}
                        type="button"
                      >
                        Remove
                      </button>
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
