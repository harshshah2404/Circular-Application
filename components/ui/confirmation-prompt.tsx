"use client";

import Modal from "./modal";

export default function ConfirmationPrompt({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal onClose={onCancel} open={open} title={title}>
      <p>{message}</p>
      <div className="form-actions">
        <button className="button button-secondary" onClick={onCancel} type="button">Cancel</button>
        <button className="button button-primary" onClick={onConfirm} type="button">{confirmLabel}</button>
      </div>
    </Modal>
  );
}
