"use client";

import React, { useEffect, useState } from "react";

export function CopyEvidenceValue({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<"idle" | "copying" | "copied" | "unavailable">("idle");

  useEffect(() => {
    if (state !== "copied") return;
    const timer = window.setTimeout(() => setState("idle"), 3000);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function copy() {
    setState("copying");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("unavailable");
    }
  }

  return (
    <>
      <button
        className="xray-copy"
        type="button"
        aria-label={`Copy ${label.toLowerCase()}`}
        disabled={state === "copying"}
        data-state={state}
        onClick={copy}
      >
        {state === "copied" ? "Copied" : state === "copying" ? "Copying…" : "Copy"}
      </button>
      <span className={state === "unavailable" ? "xray-copy-help" : "sr-only"} role="status">
        {state === "copied"
          ? `Copied ${label.toLowerCase()}.`
          : state === "unavailable"
            ? "Copy unavailable. Select and copy the value above."
            : ""}
      </span>
    </>
  );
}
