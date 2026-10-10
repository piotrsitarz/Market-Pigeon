import { readFileSync } from "node:fs";

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  encodeDiscoveryCursor,
  type DiscoveryResult,
  type DiscoveryTokenDto,
} from "../../lib/discovery/discovery";
import { getDiscovery } from "../../lib/discovery/discovery.server";
import { DiscoveryPageContent } from "./DiscoveryPageContent";
import DiscoveryLoading from "./loading";
import DiscoveryPage, { dynamic } from "./page";

vi.mock("../../lib/discovery/discovery.server", () => ({ getDiscovery: vi.fn() }));

const token: DiscoveryTokenDto = {
  schemaVersion: 1,
  identity: { chainId: 4663, address: "0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B" },
  source: { protocol: "pons", generation: "pons-v2" },
  launch: {
    deployerAddress: "0x1111111111111111111111111111111111111111",
    curveAddress: "0x2222222222222222222222222222222222222222",
    quoteAsset: { kind: "native" },
  },
  verification: { disposition: "verified", canonicality: "canonical_at_verification" },
  evidence: { blockNumber: "9007199254740993", logIndex: 6 },
};
const nextCursor = encodeDiscoveryCursor({
  blockNumber: BigInt(token.evidence.blockNumber),
  logIndex: token.evidence.logIndex,
  tokenAddress: token.identity.address,
});
const firstPage: Extract<DiscoveryResult, { kind: "page" }> = {
  kind: "page",
  tokens: [token],
  pageInfo: { hasNextPage: false, nextCursor: null },
};

function render(result: DiscoveryResult, cursorPresent = false) {
  return renderToStaticMarkup(
    <DiscoveryPageContent result={result} cursorPresent={cursorPresent} />,
  );
}

describe("Persisted Discovery rendering and navigation", () => {
  it("renders reviewed columns, full accessible identities and qualified verification", () => {
    const html = render(firstPage);
    const headings = [...html.matchAll(/<th\b[^>]*>(.*?)<\/th>/g)].map((match) => match[1]);
    expect(headings).toEqual(["Token", "Launch", "Deployer", "Evidence", "Status", "X-Ray"]);
    for (const address of [token.identity.address, token.launch.deployerAddress]) {
      expect(html).toContain(`title="${address}"`);
      expect(html).toContain(`<span class="sr-only">${address}</span>`);
    }
    expect(html).toContain("Chain 4663");
    const cells = [...html.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((match) => match[1]);
    expect(cells[1]).toContain("Pons / V2");
    expect(cells[1]).toContain("Native quote");
    expect(cells[3]).toContain("Block <code>9007199254740993</code>");
    expect(cells[3]).toContain("Log 6");
    expect(html).not.toContain(token.launch.curveAddress);
    expect(html).toContain("Verified evidence");
    expect(html).toContain("Canonical at verification");
    expect(html).toContain("not current canonicality or token safety");
    expect(html).toContain("Browse reviewed launch records");
    expect(html).toContain("1 record shown");
    expect(html).toContain("Ingestion is manually started");
    expect(html).not.toMatch(
      /Launches today|Trending|High risk|Foundation view|Verified data pending/,
    );
  });

  it("links to X-Ray with the full chain/address identity and no eager prefetch", () => {
    const html = render(firstPage);
    expect(html).toContain(`href="/tokens/4663/${token.identity.address}"`);
    expect(html).toContain(`aria-label="Open X-Ray for ${token.identity.address} on chain 4663"`);
    expect(html).not.toContain('href="/tokens/4663/0x6c6b29…');
  });

  it("renders native quotes without manufacturing an ERC-20 zero identity", () => {
    const html = render(firstPage);
    expect(html).toContain("Native quote");
    expect(html).not.toContain("ERC-20");
    expect(html).not.toContain("0x0000000000000000000000000000000000000000");
  });

  it("combines the source and ERC-20 quote kind in Launch, leaving the quote address to X-Ray", () => {
    const quoteAddress = "0x3333333333333333333333333333333333333333";
    const html = render({
      ...firstPage,
      tokens: [
        {
          ...token,
          launch: {
            ...token.launch,
            quoteAsset: { kind: "erc20", chainId: 4663, address: quoteAddress },
          },
        },
      ],
    });
    const launch = [...html.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)][1]?.[1];
    expect(launch).toContain("Pons / V2");
    expect(launch).toContain("ERC-20 quote");
    expect(html).not.toContain(quoteAddress);
    expect(html).not.toContain("Native quote");
  });

  it("preserves the contract's row order", () => {
    const second = {
      ...token,
      identity: { ...token.identity, address: "0x4444444444444444444444444444444444444444" },
    };
    const html = render({ ...firstPage, tokens: [second, token] });
    expect(html.indexOf(`href="/tokens/4663/${second.identity.address}"`)).toBeLessThan(
      html.indexOf(`href="/tokens/4663/${token.identity.address}"`),
    );
  });

  it("uses the opaque next cursor and offers a reset on a subsequent page", () => {
    const html = render({ ...firstPage, pageInfo: { hasNextPage: true, nextCursor } }, true);
    expect(html).toContain(`href="/discovery?cursor=${nextCursor}"`);
    expect(html).toContain("Next page");
    expect(html).toContain("Return to first page");
    expect(html).not.toMatch(/Previous page|Total pages|End of persisted records/);
  });

  it("does not offer a next page or reset on the first terminal page", () => {
    const html = render(firstPage);
    expect(html).toContain("End of persisted records");
    expect(html).not.toMatch(/Next page|Return to first page|cursor=/);
  });

  it("keeps pagination available when all consumed candidates were rejected", () => {
    const html = render({ ...firstPage, tokens: [], pageInfo: { hasNextPage: true, nextCursor } });
    expect(html).toContain("No verified records on this page");
    expect(html).toContain("Continue to the next page");
    expect(html).toContain(`href="/discovery?cursor=${nextCursor}"`);
    expect(html).not.toContain("End of persisted records");
  });

  it("renders a successful empty terminal page without implying chain-wide absence", () => {
    const html = render({ ...firstPage, tokens: [] }, true);
    expect(html).toContain("No eligible verified persisted launch records");
    expect(html).toContain("This does not imply there are no launches on chain");
    expect(html).toContain("Return to first page");
    expect(html).not.toContain("<table");
  });

  it.each([
    [{ kind: "invalid_input", reason: "invalid_cursor" } as const, "Invalid Discovery cursor"],
    [{ kind: "unavailable" } as const, "Discovery unavailable"],
  ])("renders a controlled %s state with first-page recovery", (result, title) => {
    const html = render(result);
    expect(html).toContain(title);
    expect(html).toContain('href="/discovery"');
    expect(html).not.toMatch(/<table|Next page|postgresql:|DATABASE_URL/);
  });

  it("renders a loading state inside the existing shell without sample rows", () => {
    const html = renderToStaticMarkup(<DiscoveryLoading />);
    expect(html).toContain("Product navigation");
    expect(html).toContain("Loading persisted records");
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toMatch(/<table|Next page|End of persisted records/);
  });

  it("escapes displayed external strings as plain text", () => {
    const html = render({
      ...firstPage,
      tokens: [
        {
          ...token,
          source: { protocol: '<script>alert("x")</script>', generation: "<b>external</b>" },
        },
      ],
    });
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toMatch(/<script>|<b>external/);
  });
});

describe("Discovery Server Component", () => {
  beforeEach(() => {
    vi.mocked(getDiscovery).mockReset().mockResolvedValue(firstPage);
  });

  it.each([undefined, nextCursor, "", "bad!", [nextCursor, nextCursor]])(
    "passes cursor %s unchanged to the reviewed boundary in one request",
    async (cursor) => {
      const page = await DiscoveryPage({ searchParams: Promise.resolve({ cursor }) });
      expect(getDiscovery).toHaveBeenCalledExactlyOnceWith({ cursor });
      const html = renderToStaticMarkup(page);
      expect(html).toContain(`href="/tokens/4663/${token.identity.address}"`);
      expect(html.includes("Return to first page")).toBe(cursor !== undefined);
      expect(dynamic).toBe("force-dynamic");
    },
  );

  it.each([
    { kind: "invalid_input", reason: "invalid_cursor" } as const,
    { kind: "unavailable" } as const,
  ])("renders the boundary's %s result without substituting data", async (result) => {
    vi.mocked(getDiscovery).mockResolvedValue(result);
    const html = renderToStaticMarkup(
      await DiscoveryPage({ searchParams: Promise.resolve({ cursor: "bad!" }) }),
    );
    expect(html).toContain(
      result.kind === "invalid_input" ? "Invalid Discovery cursor" : "Discovery unavailable",
    );
    expect(html).not.toContain(token.identity.address);
  });

  it("keeps persistence, RPC, client fetching and client state out of presentation", () => {
    const files = ["page.tsx", "DiscoveryPageContent.tsx", "loading.tsx"];
    const source = files
      .map((file) => readFileSync(new URL(file, import.meta.url), "utf8"))
      .join("\n");
    expect(source).not.toMatch(
      /@market-pigeon\/db|Prisma|use client|useState|fetch\(|createPublicClient|ROBINHOOD_RPC_URL|dangerouslySetInnerHTML/,
    );
    // Link prefetch would initiate unrequested database reads for rows and pagination.
    const content = readFileSync(new URL("DiscoveryPageContent.tsx", import.meta.url), "utf8");
    for (const link of content.matchAll(/<Link\b[\s\S]*?>/g))
      expect(link[0]).toContain("prefetch={false}");
  });
});
