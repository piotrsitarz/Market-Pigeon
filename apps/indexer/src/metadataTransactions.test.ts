import { describe, expect, it, vi } from "vitest";
import type { MetadataOperatorOwner } from "@market-pigeon/db/metadata-operator";
import { withMetadataStateRows } from "./metadataTransactions.js";
import { readMetadataState, stateFence } from "./metadataTransitions.js";
import { stateFixture } from "./metadataFixtures.test-support.js";

describe("B2B-C composition outcome contract", () => {
  it.each(["committed", "aborted", "not_committed", "unknown"] as const)(
    "preserves %s without manufacturing a callback receipt",
    async (outcome) => {
      // Characterizes the composition boundary when the owner's result has no
      // callback value (including acknowledged COMMIT followed by disposal failure).
      // Real owner/driver classifications are exercised by PostgreSQL suites.
      const result = Object.freeze({ outcome, code: "synthetic-owner-result" });
      const transaction = vi.fn(async () => result);
      const owner = {
        validate: <T>(body: () => T) => body(),
        transaction,
      } as unknown as MetadataOperatorOwner;
      const row = readMetadataState(stateFixture());
      const callback = vi.fn(async () => []);
      const actual = await withMetadataStateRows(
        owner,
        2,
        [{ expected: stateFence(row, "absent"), create: null }],
        callback,
      );
      expect(actual).toBe(result);
      expect(actual.value).toBeUndefined();
      expect(transaction).toHaveBeenCalledExactlyOnceWith(2, expect.any(Function));
      expect(callback).not.toHaveBeenCalled();
    },
  );
});
