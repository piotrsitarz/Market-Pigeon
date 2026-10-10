import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PigeonShell } from "./PigeonShell";

describe("Public application navigation", () => {
  it.each(["discovery", "xray"] as const)("shows only usable navigation on %s", (activeItem) => {
    const html = renderToStaticMarkup(
      <PigeonShell activeItem={activeItem}>
        <p>Content</p>
      </PigeonShell>,
    );
    expect(html).toContain('href="/discovery"');
    expect(html).toContain('aria-label="Market Pigeon home"');
    expect(html).toContain('href="/"');
    expect(html).toContain("Early Preview");
    expect(html).not.toMatch(
      /Pigeon OS|Planned|Coming soon|Deployers|Protocols|Watchlist|Alerts|Settings/i,
    );
  });

  it("shows X-Ray as the current record surface without inventing a directory route", () => {
    const html = renderToStaticMarkup(
      <PigeonShell activeItem="xray">
        <p>Record</p>
      </PigeonShell>,
    );
    expect(html).toMatch(/<span[^>]*aria-current="page"[^>]*>[\s\S]*?<span>X-Ray<\/span>/);
    const discovery = renderToStaticMarkup(
      <PigeonShell activeItem="discovery">
        <p>Directory</p>
      </PigeonShell>,
    );
    expect(discovery).not.toContain("X-Ray");
  });
});
