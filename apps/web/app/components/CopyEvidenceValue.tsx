"use client";

import React, { useEffect, useState } from "react";

function copyWithLegacyCommand(value: string): boolean {
  if (typeof document.execCommand !== "function") return false;

  const previouslyFocused = document.activeElement;
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.readOnly = true;
  textarea.tabIndex = -1;
  textarea.setAttribute("aria-hidden", "true");
  Object.assign(textarea.style, {
    position: "fixed",
    top: "0",
    left: "-9999px",
    fontSize: "16px",
  });

  try {
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    // Compatibility fallback only: the Clipboard API remains the primary path.
    return document.execCommand("copy") === true;
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) {
      try {
        previouslyFocused.focus({ preventScroll: true });
      } catch {
        // Focus restoration must not change the result of a completed copy.
      }
    }
  }
}

export async function copyEvidenceValue(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // A denied Clipboard API request can still allow the compatibility fallback.
  }
  return copyWithLegacyCommand(value);
}

export function CopyEvidenceValue({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<"idle" | "copying" | "copied" | "unavailable">("idle");

  useEffect(() => {
    if (state !== "copied") return;
    const timer = window.setTimeout(() => setState("idle"), 3000);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function copy() {
    setState("copying");
    setState((await copyEvidenceValue(value)) ? "copied" : "unavailable");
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
