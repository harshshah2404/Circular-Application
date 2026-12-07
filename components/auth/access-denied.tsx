import type { AccessContext } from "@/lib/access-control";

export default function AccessDenied({ context }: { context: AccessContext }) {
  const unavailable = context.accessControlError !== undefined;
  return (
    <section className="section-card access-denied" aria-labelledby="access-denied-title">
      <span className="tag tag-warning">Access status</span>
      <h1 id="access-denied-title">{unavailable ? "Access roles unavailable" : "Access Denied"}</h1>
      <p>
        {unavailable
          ? "Your account could not be checked against Access_Control."
          : `${context.email} is not listed in Access_Control and cannot open this screen.`}
      </p>
      {unavailable ? <p className="muted">Check the Google Sheets connection, then refresh this page.</p> : null}
      <div className="role-badge">Role: {context.role}</div>
    </section>
  );
}
