import { describe, expect, it } from "vitest";

import { evidenceExplorerUrl } from "./explorer";

describe("Reviewed explorer destinations", () => {
  it("links only well-formed identities on the configured chain", () => {
    const address = `0x${"1".repeat(40)}`;
    const hash = `0x${"a".repeat(64)}`;
    expect(evidenceExplorerUrl(4663, "address", address)).toBe(
      `https://robinhoodchain.blockscout.com/address/${address}`,
    );
    expect(evidenceExplorerUrl(4663, "tx", hash)).toBe(
      `https://robinhoodchain.blockscout.com/tx/${hash}`,
    );
    expect(evidenceExplorerUrl(4663, "block", hash)).toBe(
      `https://robinhoodchain.blockscout.com/block/${hash}`,
    );
    expect(evidenceExplorerUrl(1, "address", address)).toBeUndefined();
  });

  it("omits links for invalid or path-like values", () => {
    for (const value of [
      "https://example.com",
      "../../tx/1",
      "0x1234",
      `0x${"1".repeat(40)}/../tx`,
    ]) {
      expect(evidenceExplorerUrl(4663, "address", value)).toBeUndefined();
    }
  });
});
