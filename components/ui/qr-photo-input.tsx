"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { decodeQrPhoto } from "@/lib/qr-photo-decoder";

type QrPhotoInputProps = {
  label: string;
  mode: "first" | "all";
  onCodes: (codes: string[]) => void;
  maxNumberOfSymbols: 4 | 12;
  showPreview?: boolean;
};

export default function QrPhotoInput({
  label,
  mode,
  onCodes,
  maxNumberOfSymbols,
  showPreview = false,
}: QrPhotoInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  async function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const nextPreviewUrl = URL.createObjectURL(file);
    previewUrlRef.current = nextPreviewUrl;
    setPreviewUrl(nextPreviewUrl);
    setScanning(true);
    setStatus(`Scanning photo for ${label}…`);

    try {
      const decoded = await decodeQrPhoto(file, maxNumberOfSymbols);
      if (!decoded.length) {
        setStatus(`No supported barcode was found for ${label}. Try a clearer photo.`);
        return;
      }

      const codes = mode === "all" ? decoded : decoded.slice(0, 1);
      onCodes(codes);
      setStatus(
        mode === "first" && decoded.length > 1
          ? `Found ${decoded.length} codes; using the first for ${label}: ${codes[0]}.`
          : `Found ${codes.length} code${codes.length === 1 ? "" : "s"} for ${label}.`,
      );
    } catch (error) {
      console.error("Could not decode the selected barcode photo.", error);
      setStatus(error instanceof Error ? error.message : "The photo could not be decoded. Try another image.");
    } finally {
      setScanning(false);
      input.value = "";
    }
  }

  return (
    <div className={`qr-photo-input${showPreview ? " qr-photo-input-preview" : ""}`}>
      <button
        className="button button-secondary button-small"
        disabled={scanning}
        onClick={() => inputRef.current?.click()}
        type="button"
      >
        {scanning ? "Scanning photo…" : "📷 Scan photo"}
      </button>
      <input
        accept="image/*"
        aria-label={`Capture or choose a barcode photo for ${label}`}
        capture="environment"
        className="sr-only"
        onChange={handlePhotoChange}
        ref={inputRef}
        type="file"
      />
      {status ? <p aria-live="polite" className="field-hint qr-photo-status" role="status">{status}</p> : null}
      {showPreview && previewUrl ? (
        <Image
          alt={`Most recent scan photo for ${label}`}
          className="qr-photo-preview"
          height={240}
          src={previewUrl}
          unoptimized
          width={360}
        />
      ) : null}
    </div>
  );
}
