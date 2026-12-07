"use client";

import { useEffect, useRef, useState } from "react";
import type { IScannerControls } from "@zxing/browser";

export default function QrScannerPanel({ onCodes }: { onCodes: (codes: string[]) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const disposedRef = useRef(false);
  const scanAttemptRef = useRef(0);
  const [codes, setCodes] = useState<string[]>([]);
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [status, setStatus] = useState("Camera is stopped.");

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      scanAttemptRef.current += 1;
      controlsRef.current?.stop();
    };
  }, []);

  async function startCamera() {
    const video = videoRef.current;
    if (!video) {
      setStatus("Camera preview could not be initialized.");
      return;
    }

    const scanAttempt = ++scanAttemptRef.current;
    setStarting(true);
    setStatus("Requesting camera access…");
    try {
      const { BrowserQRCodeReader } = await import("@zxing/browser");
      const reader = new BrowserQRCodeReader();
      const controls = await reader.decodeFromVideoDevice(undefined, video, (result) => {
        if (disposedRef.current || scanAttempt !== scanAttemptRef.current) return;
        if (!result) return;
        const code = result.getText().trim();
        if (!code) return;
        setCodes((current) => current.includes(code) ? current : [...current, code]);
        setStatus(`Scanned ${code}.`);
      });
      if (disposedRef.current || scanAttempt !== scanAttemptRef.current) {
        controls.stop();
        return;
      }
      controlsRef.current = controls;
      setActive(true);
      setStatus("Camera is active. Point it at one or more QR stickers.");
    } catch (error) {
      if (disposedRef.current || scanAttempt !== scanAttemptRef.current) return;
      const message = error instanceof Error ? error.message : "The browser could not start the camera.";
      setStatus(`Camera error: ${message}`);
      setActive(false);
    } finally {
      if (!disposedRef.current && scanAttempt === scanAttemptRef.current) setStarting(false);
    }
  }

  function stopCamera() {
    scanAttemptRef.current += 1;
    controlsRef.current?.stop();
    controlsRef.current = null;
    setActive(false);
    setStarting(false);
    setStatus("Camera is stopped.");
  }

  function appendScannedCodes() {
    if (codes.length === 0) return;
    onCodes(codes);
    setCodes([]);
    setStatus("Scanned QR codes added to the entry field.");
  }

  return (
    <section className="qr-scanner section-card" aria-label="Camera QR scanner">
      <div className="section-card-heading">
        <div>
          <div className="eyebrow">Camera input</div>
          <h2 className="section-label section-card-title-with-eyebrow">Single or multi-QR scanner</h2>
        </div>
        <div className="button-row-compact">
          <button className="button button-secondary button-small" disabled={active || starting} onClick={startCamera} type="button">
            {starting ? "Starting…" : "📷 Start camera"}
          </button>
          <button className="button button-secondary button-small" disabled={!active} onClick={stopCamera} type="button">Stop</button>
        </div>
      </div>
      <div className="qr-scanner-body">
        <video aria-label="Live QR camera preview" autoPlay className="qr-video" muted playsInline ref={videoRef} />
        <div className="qr-scan-details">
          <p aria-live="polite" className="muted" role="status">{status}</p>
          <div className="qr-chips" aria-label="Scanned QR codes">
            {codes.length ? codes.map((code) => <span className="tag tag-brand mono" key={code}>{code}</span>) : <span className="muted">No codes scanned yet.</span>}
          </div>
          <div className="form-actions">
            <button className="button button-secondary button-small" disabled={!codes.length} onClick={() => setCodes([])} type="button">Clear queue</button>
            <button className="button button-primary button-small" disabled={!codes.length} onClick={appendScannedCodes} type="button">Use scanned QR codes</button>
          </div>
        </div>
      </div>
    </section>
  );
}
