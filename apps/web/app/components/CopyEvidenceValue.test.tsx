import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CopyEvidenceValue, copyEvidenceValue } from "./CopyEvidenceValue";

const value = "0x0123456789aBCDef0123456789aBCDef0123456789";

function browser({
  writeText,
  legacyResult = true,
}: {
  writeText?: (text: string) => Promise<void>;
  legacyResult?: boolean | Error;
} = {}) {
  class FocusableElement {
    isConnected = true;
    focus = vi.fn();
  }
  const previousFocus = new FocusableElement();
  const textarea = {
    value: "",
    readOnly: false,
    tabIndex: 0,
    style: {},
    setAttribute: vi.fn(),
    focus: vi.fn(),
    select: vi.fn(),
    remove: vi.fn(),
  };
  const createElement = vi.fn(() => textarea);
  const appendChild = vi.fn();
  const execCommand = vi.fn(() => {
    expect(textarea.value).toBe(value);
    expect(appendChild).toHaveBeenCalledWith(textarea);
    expect(textarea.select).toHaveBeenCalledOnce();
    expect(textarea.remove).not.toHaveBeenCalled();
    if (legacyResult instanceof Error) throw legacyResult;
    return legacyResult;
  });
  const document = {
    activeElement: previousFocus,
    createElement,
    body: { appendChild },
    execCommand,
  };
  vi.stubGlobal("navigator", { clipboard: writeText ? { writeText } : undefined });
  vi.stubGlobal("HTMLElement", FocusableElement);
  vi.stubGlobal("document", document);
  return { document, previousFocus, textarea, createElement, execCommand };
}

afterEach(() => vi.unstubAllGlobals());

describe("Copy evidence value", () => {
  it("copies the exact canonical value with the Clipboard API without creating a fallback", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const { createElement, execCommand } = browser({ writeText });

    expect(await copyEvidenceValue(value)).toBe(true);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(value);
    expect(createElement).not.toHaveBeenCalled();
    expect(execCommand).not.toHaveBeenCalled();
  });

  it("copies with the fallback when the Clipboard API rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("Permission denied"));
    const { execCommand, textarea, previousFocus } = browser({ writeText });

    expect(await copyEvidenceValue(value)).toBe(true);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(value);
    expect(execCommand).toHaveBeenCalledExactlyOnceWith("copy");
    expect(textarea.remove).toHaveBeenCalledOnce();
    expect(previousFocus.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it("copies with the fallback when the Clipboard API is unavailable", async () => {
    const { execCommand, textarea, previousFocus } = browser();

    expect(await copyEvidenceValue(value)).toBe(true);
    expect(execCommand).toHaveBeenCalledExactlyOnceWith("copy");
    expect(textarea.readOnly).toBe(true);
    expect(textarea.tabIndex).toBe(-1);
    expect(textarea.setAttribute).toHaveBeenCalledWith("aria-hidden", "true");
    expect(textarea.remove).toHaveBeenCalledOnce();
    expect(previousFocus.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it.each([false, new Error("Copy denied")])(
    "reports failure and cleans up when both mechanisms fail (%s)",
    async (legacyResult) => {
      const writeText = vi.fn().mockRejectedValue(new Error("Permission denied"));
      const { execCommand, textarea, previousFocus } = browser({ writeText, legacyResult });

      expect(await copyEvidenceValue(value)).toBe(false);
      expect(execCommand).toHaveBeenCalledExactlyOnceWith("copy");
      expect(textarea.remove).toHaveBeenCalledOnce();
      expect(previousFocus.focus).toHaveBeenCalledOnce();
    },
  );

  it("reports failure when neither clipboard mechanism is available", async () => {
    const { document, createElement } = browser();
    Object.assign(document, { execCommand: undefined });

    expect(await copyEvidenceValue(value)).toBe(false);
    expect(createElement).not.toHaveBeenCalled();
  });

  it("cleans up if selecting the temporary textarea fails", async () => {
    const { textarea, execCommand } = browser();
    textarea.select.mockImplementation(() => {
      throw new Error("Selection unavailable");
    });

    expect(await copyEvidenceValue(value)).toBe(false);
    expect(textarea.remove).toHaveBeenCalledOnce();
    expect(execCommand).not.toHaveBeenCalled();
  });

  it("preserves a successful copy if focus restoration fails", async () => {
    const { previousFocus, textarea } = browser();
    previousFocus.focus.mockImplementation(() => {
      throw new Error("Focus unavailable");
    });

    expect(await copyEvidenceValue(value)).toBe(true);
    expect(textarea.remove).toHaveBeenCalledOnce();
  });

  it("keeps a native keyboard-accessible button and a status announcement", () => {
    const html = renderToStaticMarkup(<CopyEvidenceValue value={value} label="Token address" />);

    expect(html).toContain('type="button"');
    expect(html).toContain('aria-label="Copy token address"');
    expect(html).toContain('class="xray-copy"');
    expect(html).toContain('role="status"');
  });
});
