import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { TokenXRayDto } from "../../../../lib/token-xray/tokenXRay";
import { TokenXRayPageContent } from "./TokenXRayPageContent";

const token: TokenXRayDto = {
  schemaVersion: 1,
  identity: {
    chainId: 4663,
    address: "0x1111111111111111111111111111111111111111",
  },
  source: {
    protocol: "pons",
    generation: "pons-v2",
    factoryAddress: "0x2222222222222222222222222222222222222222",
  },
  launch: {
    deployerAddress: "0x3333333333333333333333333333333333333333",
    curveAddress: "0x4444444444444444444444444444444444444444",
    quoteAsset: {
      kind: "erc20",
      chainId: 4663,
      address: "0x5555555555555555555555555555555555555555",
    },
  },
  verification: {
    disposition: "verified",
    canonicality: "canonical_at_verification",
    finalityPolicy: "confirmed-v1",
    adapterVersion: "pons-v2@1",
    abiVersion: "v2-verified",
    derivationVersion: "launch-v1",
  },
  evidence: {
    blockNumber: "123456",
    blockHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    transactionHash: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    logIndex: 7,
    emitterAddress: "0x6666666666666666666666666666666666666666",
  },
};

function render(result: Parameters<typeof TokenXRayPageContent>[0]["result"]): string {
  return renderToStaticMarkup(<TokenXRayPageContent result={result} />);
}

describe("TokenXRayPageContent", () => {
  it("renders only the allow-listed X-Ray facts with qualified canonicality wording", () => {
    const html = render({ kind: "found", token });

    expect(html).toContain("Identity");
    expect(html).toContain("0x1111111111111111111111111111111111111111");
    expect(html).toContain(">Launch provenance</h2>");
    expect(html).toMatch(/<dt>Protocol<\/dt><dd>Pons<\/dd>/);
    expect(html).toMatch(/<dt>Generation<\/dt><dd>V2<\/dd>/);
    expect(html).toContain("Launch");
    expect(html).toContain("ERC-20 on chain 4663");
    expect(html).toContain("Verification");
    expect(html).toContain("Canonical at verification");
    expect(html).toContain("it is not a claim of current canonicality");
    expect(html).toContain("Chain evidence");
    expect(html).toContain("123456");
    expect(html).toContain("0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
  });

  it.each([
    [{ kind: "native" } as const, "a native", "Native quote"],
    [token.launch.quoteAsset, "an ERC-20", "ERC-20 quote"],
  ])(
    "summarizes the actual DTO deterministically for a %s quote",
    (quoteAsset, quoteProse, quoteLabel) => {
      const record: TokenXRayDto = {
        ...token,
        identity: { chainId: 4663, address: "0x330eac3EFBdaa292BB7dA4232D0e9C4192955C77" },
        launch: {
          ...token.launch,
          deployerAddress: "0x2408123456789012345678901234567890126539",
          quoteAsset,
        },
        evidence: { ...token.evidence, blockNumber: "9007199254740993" },
      };
      const html = render({ kind: "found", token: record });
      const summary = html.match(/<p class="xray-summary">(.*?)<\/p>/)?.[1];
      expect(summary).toBe(
        `Token 0x330eac…955C77 was launched by 0x240812…126539 through the reviewed Pons V2 deployment with ${quoteProse} quote. Launch evidence was recorded at block 9007199254740993 and was canonical at verification.`,
      );
      expect(html).toContain("<h1>Verified Pons V2 launch</h1>");
      const context = html.match(/<ul[^>]*aria-label="Record context"[\s\S]*?<\/ul>/)?.[0];
      for (const label of [
        "Robinhood Chain / 4663",
        "Pons / V2",
        quoteLabel,
        "Verified evidence",
      ]) {
        expect(context).toContain(label);
      }
      expect(html).toContain("Canonicality refers to verification time.");
      expect(html).toContain("does not describe current chain state or token safety");
    },
  );

  it("derives the summary source from the DTO and escapes external strings", () => {
    const html = render({
      kind: "found",
      token: {
        ...token,
        source: { ...token.source, protocol: "<b>external</b>", generation: "v3" },
      },
    });
    expect(html).toContain("reviewed &lt;b&gt;external&lt;/b&gt; v3 deployment");
    expect(html).not.toContain("reviewed Pons V2 deployment");
    expect(html).not.toContain("<b>external</b>");
  });

  it("presents a semantic evidence trail before the full research details", () => {
    const html = render({ kind: "found", token });
    const trail =
      html.match(/<section[^>]*aria-labelledby="trail-title"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(trail).toContain('<ol role="list">');
    expect([...trail.matchAll(/<h3>(.*?)<\/h3>/g)].map((match) => match[1])).toEqual([
      "Token",
      "Reviewed source",
      "Launch",
      "Chain evidence",
      "Verification",
    ]);
    for (const value of [
      "0x111111…111111",
      "Pons V2",
      "0x222222…222222",
      "0x333333…333333",
      "ERC-20 quote",
      "Block 123456",
      "Log 7",
      "Verified evidence",
      "Canonical at verification",
    ]) {
      expect(trail).toContain(value);
    }
    expect(trail).not.toContain(token.evidence.transactionHash);
    expect(trail).not.toContain(token.evidence.blockHash);
    const headings = [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((match) => match[1]);
    expect(headings).toEqual([
      "Evidence trail",
      "Identity",
      "Launch provenance",
      "Chain evidence",
      "Verification",
    ]);
  });

  it("renders the native quote asset as a type, not an ERC-20 zero-address identity", () => {
    const html = render({
      kind: "found",
      token: {
        ...token,
        launch: {
          ...token.launch,
          quoteAsset: { kind: "native" },
        },
      },
    });

    expect(html).toContain("Native asset");
    expect(html).not.toContain("ERC-20 on chain");
    expect(html).not.toContain('aria-label="Copy quote token address"');
  });

  it("provides breadcrumbs with truthful links and a current X-Ray item", () => {
    const html = render({ kind: "found", token });
    const breadcrumb = html.match(/<nav[^>]*aria-label="Breadcrumb"[\s\S]*?<\/nav>/)?.[0];
    expect(breadcrumb).toContain('href="/"');
    expect(breadcrumb).toContain('href="/discovery"');
    expect(breadcrumb).toContain('<li aria-current="page">X-Ray</li>');
    expect(breadcrumb).not.toMatch(/href="\/tokens/);
    expect(html).not.toMatch(/planned|future|unavailable/i);
  });

  it("renders named keyboard copy controls with complete public evidence values", () => {
    const html = render({ kind: "found", token });
    for (const label of [
      "token address",
      "factory address",
      "deployer address",
      "curve address",
      "quote token address",
      "transaction hash",
      "block hash",
      "emitter address",
    ]) {
      expect(html).toContain(`type="button" aria-label="Copy ${label}"`);
    }
    for (const value of [
      token.identity.address,
      token.source.factoryAddress,
      token.launch.deployerAddress,
      token.launch.curveAddress,
      token.launch.quoteAsset.kind === "erc20" ? token.launch.quoteAsset.address : "",
      token.evidence.emitterAddress,
      token.evidence.blockHash,
      token.evidence.transactionHash,
    ]) {
      expect(html).toContain(`>${value}</code>`);
    }
    expect(html).toContain(
      `href="https://robinhoodchain.blockscout.com/tx/${token.evidence.transactionHash}"`,
    );
    expect(html).toContain(
      `href="https://robinhoodchain.blockscout.com/block/${token.evidence.blockHash}"`,
    );
    for (const address of [
      token.identity.address,
      token.source.factoryAddress,
      token.launch.deployerAddress,
      token.launch.curveAddress,
      token.evidence.emitterAddress,
    ]) {
      expect(html).toContain(`href="https://robinhoodchain.blockscout.com/address/${address}"`);
    }
  });

  it("keeps implementation metadata in a closed native disclosure and canonicality visible", () => {
    const html = render({ kind: "found", token });
    const details = html.match(/<details\b[\s\S]*?<\/details>/)?.[0];
    expect(details).toContain("<summary>Technical verification details</summary>");
    expect(details).not.toMatch(/<details[^>]*\bopen/);
    for (const value of [
      token.verification.adapterVersion,
      token.verification.abiVersion,
      token.verification.derivationVersion,
      token.verification.finalityPolicy,
      token.source.generation,
    ]) {
      expect(details).toContain(value);
    }
    const primary = html.replace(details ?? "", "");
    expect(primary).not.toMatch(/Adapter version|ABI version|Derivation version|Finality policy/);
    expect(primary).toContain("Canonical at verification");
    expect(primary).toContain("it is not a claim of current canonicality");
    expect(primary.indexOf("Chain evidence")).toBeLessThan(primary.indexOf(">Verification</h2>"));
  });

  it.each([
    [
      { kind: "invalid_input", reason: "invalid_address" } as const,
      "Invalid token lookup",
      "non-zero, checksummed or valid hexadecimal token address",
    ],
    [{ kind: "not_found" } as const, "Token not found", "No eligible verified launch evidence"],
    [{ kind: "ambiguous" } as const, "Token record requires review", "has not selected one"],
  ])("renders the %s lookup state deliberately", (result, title, message) => {
    const html = render(result);

    expect(html).toContain(title);
    expect(html).toContain(message);
  });
});
