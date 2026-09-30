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
    generation: "v2",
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
    expect(html).toContain("Source");
    expect(html).toContain("pons");
    expect(html).toContain("Launch");
    expect(html).toContain("ERC-20 on chain 4663");
    expect(html).toContain("Verification");
    expect(html).toContain("Canonical at verification");
    expect(html).toContain("it is not a claim of current canonicality");
    expect(html).toContain("Immutable chain evidence");
    expect(html).toContain("123456");
    expect(html).toContain("0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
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
