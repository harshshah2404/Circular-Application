import type { ReactNode } from "react";

export function ModuleHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return (
    <header className="module-header">
      <div>
        <h1>{title}</h1>
        <p className="module-subtitle">{subtitle}</p>
      </div>
      {actions ? <div className="module-header-actions">{actions}</div> : null}
    </header>
  );
}

export function SectionCard({
  title,
  eyebrow,
  actions,
  children,
}: {
  title?: string;
  eyebrow?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="section-card">
      {(title || eyebrow || actions) && (
        <div className="section-card-heading">
          <div>
            {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
            {title ? <h2 className={`section-label section-card-title${eyebrow ? " section-card-title-with-eyebrow" : ""}`}>{title}</h2> : null}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatusAlert({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "warning" | "error" | "success";
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className={`notice${tone === "info" ? "" : ` notice-${tone}`}`} role={tone === "error" ? "alert" : "status"}>
      {title ? <strong>{title}: </strong> : null}
      {children}
    </div>
  );
}

export function TabNav({
  items,
  activeId,
  onChange,
  label,
}: {
  items: ReadonlyArray<{ id: string; label: string }>;
  activeId: string;
  onChange: (id: string) => void;
  label: string;
}) {
  return (
    <div aria-label={label} className="tab-list" role="group">
      {items.map((item) => (
        <button
          aria-pressed={activeId === item.id}
          className="tab-button"
          key={item.id}
          onClick={() => onChange(item.id)}
          type="button"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyTableRow({ children, columns }: { children: ReactNode; columns: number }) {
  return (
    <tr>
      <td className="empty-state" colSpan={columns}>{children}</td>
    </tr>
  );
}

export type DataTableColumn<Row> = {
  key: string;
  title: string;
  render: (row: Row) => ReactNode;
};

export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  emptyState,
}: {
  caption: string;
  columns: ReadonlyArray<DataTableColumn<Row>>;
  rows: ReadonlyArray<Row>;
  rowKey: (row: Row) => string | number;
  emptyState: ReactNode;
}) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <caption>{caption}</caption>
        <thead><tr>{columns.map((column) => <th key={column.key} scope="col">{column.title}</th>)}</tr></thead>
        <tbody>
          {rows.length ? rows.map((row) => (
            <tr key={rowKey(row)}>{columns.map((column) => <td key={column.key}>{column.render(row)}</td>)}</tr>
          )) : <EmptyTableRow columns={columns.length}>{emptyState}</EmptyTableRow>}
        </tbody>
      </table>
    </div>
  );
}

export function Field({
  label,
  children,
  span = 4,
  hint,
}: {
  label: string;
  children: ReactNode;
  span?: 2 | 3 | 4 | 5 | 6 | 8 | 12;
  hint?: string;
}) {
  return (
    <label className={`field field-span-${span}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function PreviewNotice() {
  return (
    <StatusAlert tone="warning" title="Preview only">
      This is a UI preview. Module data is not loaded, and save, print, and workflow actions are unavailable.
    </StatusAlert>
  );
}

export function PageFrame({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const frameClassName = className ? `module-view ${className}` : "module-view";
  return <section className={frameClassName}>{children}</section>;
}
