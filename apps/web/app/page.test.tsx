import { readFileSync } from "node:fs";

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PigeonShell } from "./components/PigeonShell";
import HomePage, { metadata } from "./page";

const sampleRoute = "/tokens/4663/0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B";
const qualification =
  "Coverage is intentionally limited and does not represent complete or real-time Robinhood Chain activity.";

function textContent(html: string) {
  return html
    .replace(/<br\s*\/?\s*>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function links(html: string) {
  return [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(
    ([, href, content]) => ({ href, label: textContent(content ?? "") }),
  );
}

describe("Public Preview homepage", () => {
  const html = renderToStaticMarkup(<HomePage />);
  const text = textContent(html);

  it("renders approved positioning and hero with a single primary heading", () => {
    const headings = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)];
    expect(headings).toHaveLength(1);
    expect(textContent(headings[0]?.[1] ?? "")).toBe("Know what's behind the token.");
    expect(text).toContain("Evidence-first intelligence for Robinhood Chain");
    expect(text).toContain(
      "Discover Robinhood Chain launches through verified identity, provenance and onchain evidence — then inspect what's behind each token with X-Ray.",
    );
    expect(metadata.title).toBe("Market Pigeon — Evidence-first intelligence for Robinhood Chain");
    expect(metadata.description).toBe(
      "Discover Robinhood Chain launches through verified identity, provenance and onchain evidence.",
    );
  });

  it("takes Discovery and X-Ray CTAs to the existing product routes", () => {
    const pageLinks = links(html);
    const discoveryLinks = pageLinks.filter((link) => link.label.startsWith("Explore Discovery"));
    expect(discoveryLinks).toHaveLength(3);
    for (const link of discoveryLinks) expect(link.href).toBe("/discovery");
    expect(pageLinks).toContainEqual({ href: "/discovery", label: "Explore the product ↗" });
    const xrayLinks = pageLinks.filter((link) => link.label.startsWith("Open an X-Ray"));
    expect(xrayLinks).toHaveLength(2);
    for (const link of xrayLinks) expect(link.href).toBe(sampleRoute);
    expect(pageLinks).toContainEqual({ href: sampleRoute, label: "X-Ray sample" });
  });

  it("keeps qualification, source scope and historical verification visible", () => {
    const preview = html.match(/<section id="early-preview"[\s\S]*?<\/section>/)?.[0];
    expect(preview).toBeDefined();
    expect(textContent(preview ?? "")).toContain(qualification);
    expect(textContent(preview ?? "")).toContain("Pons V2 — first reviewed source");
    expect(textContent(preview ?? "")).toContain("Discovery + X-Ray");
    expect(textContent(preview ?? "")).toContain("Read-only");
    expect(text).toContain("Reviewed historical sample");
    expect(text).toContain("Canonical at verification");
    expect(text).toContain("Verification describes evidence, not token safety.");
    // The only real-time/complete language must be the explicit coverage limitation.
    expect(text.replace(qualification, "").replace("not a live feed", "")).not.toMatch(
      /real[- ]time|complete coverage|full[- ]chain|live (?:feed|index|coverage)|continuous ingestion/i,
    );
    expect(text).not.toMatch(/25 (?:launches|records|tokens)/i);
  });

  it("does not present unavailable intelligence, market data or social links", () => {
    expect(text).not.toMatch(
      /Smart Money|Trust Graph|Passport|wallet|price|volume|liquidity|holders|risk score|\$PIGEON|signals|AI verdict product/i,
    );
    expect(text).toContain("No invented safety score");
    expect(text).toContain("No hidden AI verdict");
    expect(text).toContain("Start with the token. Follow the evidence.");
    expect(text).toContain(
      "A verified record is a starting point for research, not a verdict on token safety.",
    );
    expect(text).not.toMatch(
      /Follow Market Pigeon on X|Account link coming soon|Help shape what comes next/,
    );
    expect(links(html).some((link) => /^https?:|^mailto:|^#?$/.test(link.href ?? ""))).toBe(false);
    expect(html).not.toMatch(/<button|<form|<input|<canvas/);
  });

  it("provides public landmarks, functioning anchors and an application return-home link", () => {
    expect(html).toContain('aria-label="Public navigation"');
    expect(html).toContain('aria-label="Footer navigation"');
    expect(html).toContain('<main id="main-content" tabindex="-1">');
    expect(html).toContain("Skip to content");
    expect(html).toContain("<footer");
    expect(html).not.toMatch(/Product navigation|pigeon-app-shell|Planned product area/);
    for (const link of links(html).filter((link) => link.href?.startsWith("#")))
      expect(html).toContain(`id="${link.href?.slice(1)}"`);
    const shell = renderToStaticMarkup(
      <PigeonShell>
        <p>Product</p>
      </PigeonShell>,
    );
    expect(shell).toMatch(/<a(?=[^>]*href="\/")(?=[^>]*aria-label="Market Pigeon home")[^>]*>/);
    expect(shell).toMatch(
      /<img(?=[^>]*src="\/brand\/market-pigeon-mark.svg")(?=[^>]*alt="")[^>]*>/,
    );
  });

  it("renders the canonical brand with an accessible home action", () => {
    const homeLinks = [...html.matchAll(/<a\b(?=[^>]*href="\/")[^>]*>([\s\S]*?)<\/a>/g)];
    expect(homeLinks).toHaveLength(2);
    for (const link of homeLinks) {
      expect(link[0]).toContain('aria-label="Market Pigeon home"');
      expect(link[1]).toMatch(
        /<img(?=[^>]*src="\/brand\/market-pigeon-lockup.svg")(?=[^>]*alt="Market Pigeon")[^>]*>/,
      );
    }
    expect(html).not.toContain("/app/assets/");
  });

  it("keeps homepage rendering static and product reads intentional", () => {
    const source = readFileSync(new URL("page.tsx", import.meta.url), "utf8");
    expect(source).not.toMatch(
      /use client|useState|useEffect|fetch\(|process\.env|@market-pigeon\/(?:db|chain)|\.server|PigeonShell|force-dynamic|dangerouslySetInnerHTML/,
    );
    // Every product CTA disables Next prefetch to avoid unrequested database reads.
    for (const link of source.matchAll(/<Link\b[\s\S]*?>/g)) {
      if (!link[0].includes('href="/"')) expect(link[0]).toContain("prefetch={false}");
    }
  });
});
