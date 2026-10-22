import { describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import {
  readMetadataPreparation,
  validateMetadataProjection,
  validatePreparationRequest,
  METADATA_PROJECTION_LIMITS,
} from "./metadataProjection.js";
import { projectionRows, preparationRequest } from "./metadataProjection.test-support.js";
import { changed, fixtureAddress, valid } from "./metadataFixtures.test-support.js";
import type { MetadataOperatorOwner } from "@market-pigeon/db/metadata-operator";

describe("B2C-A fixed projection contract", () => {
  it("normalizes identities, detaches and freezes before admission", () => {
    const request = preparationRequest();
    const checked = valid(validatePreparationRequest(request));
    expect(checked).toEqual(request);
    expect(Object.isFrozen(checked.assets[0])).toBe(true);
    expect(checked.assets).not.toBe(request.assets);
  });
  it.each([
    ["assets", []],
    ["assets", Array(4).fill(preparationRequest().assets[0])],
    ["assets", [preparationRequest().assets[0], preparationRequest().assets[0]]],
    ["assets.0.chainId", "1"],
    ["assets.0.tokenAddress", fixtureAddress("0")],
    ["assets.0.tokenAddress", "no-address"],
    ["purpose", "approved"],
    ["priorMutation", "rolled-back"],
    ["incidentScope", "complete"],
  ])("rejects malformed/duplicate request %s before touching owner", async (path, value) => {
    const transaction = vi.fn();
    const owner = { transaction } as unknown as MetadataOperatorOwner;
    const result = await readMetadataPreparation(
      owner,
      0,
      changed(preparationRequest(), path, value),
    );
    expect(result.value?.kind).toBe("rejected_input");
    expect(transaction).not.toHaveBeenCalled();
  });
  it("detects duplicate byte identities with mixed casing", () => {
    const tokenAddress = `0x${"aB".repeat(20)}`;
    expect(
      validatePreparationRequest({
        ...preparationRequest(),
        assets: [
          { chainId: "4663", tokenAddress },
          { chainId: "4663", tokenAddress: tokenAddress.toLowerCase() },
        ],
      }).kind,
    ).toBe("rejected");
  });
  it("accepts 3 distinct normalized inputs and preserves the approved exact planning cap", () => {
    expect(
      validatePreparationRequest({
        ...preparationRequest(),
        assets: ["1", "2", "3"].map((c) => ({ chainId: "4663", tokenAddress: fixtureAddress(c) })),
      }).kind,
    ).toBe("valid");
    const l = METADATA_PROJECTION_LIMITS;
    expect(
      3 * (l.launchBytes + l.assetControlBytes) +
        3 * (l.assuranceBytes + l.stateOtherBytes) +
        9 * (l.snapshotBytes + l.snapshotScalarBytes) +
        l.batchControlBytes,
    ).toBe(l.projectedBytes);
  });
  it("detaches, validates and freezes returned rows", () => {
    const input = projectionRows();
    const result = valid(validateMetadataProjection(input, preparationRequest().assets));
    expect(result.authority).toBe("statement-snapshot-only");
    expect(Object.isFrozen(result.assets[0])).toBe(true);
    (input[1].data as Record<string, unknown>).active = true;
    expect(result.assets[0].active).toBe(false);
  });
  it.each([
    [],
    Array(17).fill({ tag: "summary", data: {} }),
    [...projectionRows(), projectionRows()[0]],
    changed(projectionRows(), "0.data.bytes", "1740801"),
    changed(projectionRows(), "0.data.bytes", "0"),
    changed(projectionRows(), "1.data.request", "2"),
    changed(projectionRows(), "1.data.active", "false"),
    changed(projectionRows(), "0.data.overflow", true),
    changed(projectionRows(), "0.data.oversized", true),
  ])("rejects inconsistent row/control envelopes %#", (rows) => {
    expect(validateMetadataProjection(rows, preparationRequest().assets).kind).toBe("rejected");
  });
  it.each(["overflow", "oversized"])("accepts only a control row on %s", (flag) => {
    const rows = projectionRows().slice(0, 1);
    (rows[0].data as Record<string, unknown>)[flag] = true;
    expect(validateMetadataProjection(rows, preparationRequest().assets).kind).toBe("valid");
  });
  it("keeps SQL fixed and has no mutations, row locks, external I/O or application caller", async () => {
    const source = await readFile(new URL("./metadataProjection.ts", import.meta.url), "utf8");
    expect(source.match(/tx\.\$queryRaw</g)).toHaveLength(1);
    expect(source).not.toMatch(
      /\$executeRaw|\$queryRawUnsafe|FOR\s+(UPDATE|SHARE)|\b(INSERT INTO|DELETE FROM|UPDATE ")|fetch\(/i,
    );
    for (const name of ["main.ts", "backfill.ts", "metadataProofCli.ts"]) {
      const caller = await readFile(new URL(name, import.meta.url), "utf8");
      expect(caller).not.toMatch(/metadataProjection|metadataPreparation|metadataResolution/);
    }
    const dbExports = await readFile(
      new URL("../../../packages/db/src/index.ts", import.meta.url),
      "utf8",
    );
    expect(dbExports).not.toMatch(/metadataProjection|metadataPreparation|metadataResolution/);
  });
});
