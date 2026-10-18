import { describe, expect, it } from "vitest";
import { keccak256, toHex } from "viem";
import {
  canonicalInput,
  canonicalJson,
  contentIdentity,
  contract,
  decimal,
  METADATA_LIMITS,
  parseCanonicalJson,
} from "./metadataContracts.js";
import { compareMetadataAssurance, validateMetadataAssurance } from "./metadataAssurance.js";
import {
  assuranceFixture,
  changed,
  fixtureHash,
  seal,
  valid,
} from "./metadataFixtures.test-support.js";
import { ponsV2RuntimeDescriptor } from "./ponsV2RuntimeDescriptor.js";

describe("metadata canonical encoding", () => {
  it("emits ordinal ASCII keys, including numeric-looking values, without locale ordering", () => {
    expect(canonicalJson({ z: "10", a: { b: false, A: null }, Z: ["2", "1"] }, 1024)).toBe(
      '{"Z":["2","1"],"a":{"A":null,"b":false},"z":"10"}',
    );
    expect(canonicalJson({ b: "2", a: "1" }, 1024)).toBe(canonicalJson({ a: "1", b: "2" }, 1024));
  });

  it.each([
    '{"a":"1","a":"1"}',
    '{"a":"1","a":"2"}',
    '{"a":{"b":"1","b":"1"}}',
    '{ "a":"1"}',
    '{"b":"2","a":"1"}',
    '{"a":"1"}\n',
    '\ufeff{"a":"1"}',
    '{"a":"\\u0061"}',
    '{"a":1}',
    '{"a":-0}',
    '{"a":1e2}',
    '{"a":null,}',
    '{"a":"\\ud800"}',
    '{"a":"\\udfff"}',
    '{"a":"\\u0000"}',
  ])("rejects duplicate/alternate/malformed serialized input %s", (json) => {
    expect(contract(() => parseCanonicalJson(json, 1024)).kind).toBe("rejected");
  });

  it.each([
    undefined,
    1,
    NaN,
    Infinity,
    1n,
    () => "x",
    new Date(),
    new Map(),
    { extra: undefined },
    { bad: "\ud800" },
    { bad: "\udfff" },
    { bad: "\0" },
    { "1": "x" },
  ])("rejects unsupported canonical values %#", (value) => {
    expect(contract(() => canonicalJson(value, 1024)).kind).toBe("rejected");
  });

  it("does not execute accessors or object serializers", () => {
    let calls = 0;
    const object = Object.defineProperty({}, "a", {
      enumerable: true,
      get() {
        calls++;
        return "x";
      },
    });
    expect(contract(() => canonicalJson(object, 1024)).kind).toBe("rejected");
    expect(
      contract(() =>
        canonicalJson(
          {
            toJSON() {
              calls++;
              return "x";
            },
          },
          1024,
        ),
      ).kind,
    ).toBe("rejected");
    expect(calls).toBe(0);
  });

  it("rejects sparse/accessor/extended arrays, symbols and inherited records", () => {
    const accessor = Object.defineProperty([], "0", {
      get() {
        throw new Error("untrusted");
      },
    });
    for (const value of [
      Array(2),
      accessor,
      Object.assign(["x"], { other: "x" }),
      { [Symbol()]: "x" },
      Object.create({ a: "x" }),
    ]) {
      expect(contract(() => canonicalJson(value, 1024)).kind).toBe("rejected");
    }
  });

  it("bounds bytes, structural entries and depth before parsing/serialization", () => {
    expect(canonicalJson("é", 4)).toBe('"é"');
    expect(contract(() => canonicalJson("é", 3))).toMatchObject({ code: "INPUT_TOO_LARGE" });
    expect(contract(() => canonicalJson(Array(4096).fill("x"), 131072))).toMatchObject({
      code: "INPUT_TOO_LARGE",
    });
    const deep = `${"[".repeat(17)}null${"]".repeat(17)}`;
    expect(contract(() => parseCanonicalJson(deep, 1024))).toMatchObject({
      code: "INPUT_TOO_LARGE",
    });
    expect(contract(() => parseCanonicalJson('"é"', 3))).toMatchObject({ code: "INPUT_TOO_LARGE" });
  });

  it("preserves valid Unicode and detaches caller data", () => {
    const source = { text: "\ufeffe\u0301😀" };
    const checked = canonicalInput(source, 1024);
    source.text = "changed";
    expect(checked.value).toEqual({ text: "\ufeffe\u0301😀" });
    expect(parseCanonicalJson(checked.json, 1024)).toEqual(checked.value);
  });

  it.each(["-1", "01", "+1", "1.0", "1e2", " 1", "9223372036854775808", "9".repeat(100), 1])(
    "rejects noncanonical/lossy quantities %s",
    (input) => {
      expect(contract(() => decimal(input)).kind).toBe("rejected");
    },
  );

  it("accepts the lossless PostgreSQL upper bound and domain-separates hashes", () => {
    expect(decimal("9223372036854775807")).toBe(METADATA_LIMITS.bigint);
    const json = '{"v":"1"}';
    expect(contentIdentity("assurance", json)).toBe(
      keccak256(toHex(`market-pigeon:metadata-assurance:v1\n${json}`)),
    );
    expect(
      new Set([
        contentIdentity("assurance", json),
        contentIdentity("snapshot", json),
        contentIdentity("eligibility", json),
      ]).size,
    ).toBe(3);
  });
});

describe("complete metadata assurance content contract", () => {
  it("validates object and canonical text identically, preserving separate B1/B2/B3 identity", () => {
    const fixture = assuranceFixture();
    const result = valid(validateMetadataAssurance(fixture));
    expect(result.assuranceId).not.toBe(ponsV2RuntimeDescriptor.fingerprint);
    expect(result.payload.b2.reconciliation).toContain("empty-slot");
    expect(result.payload.b3.decoderVersion).toMatch(/^synthetic-/);
    expect(
      valid(
        validateMetadataAssurance({
          assuranceId: fixture.assuranceId,
          payload: result.payloadJson,
        }),
      ),
    ).toEqual(result);
    expect(Object.isFrozen(result.payload.b2)).toBe(true);
    expect(result.assuranceId).toBe(
      "0x2d78d20c3283fd8f9f48594652b22f047cf9fd114fb7ff745d1da06875ac3dc2",
    );
  });

  it.each([
    ["payload.version", "v2"],
    ["payload.serialization", "json"],
    ["payload.capability", "other"],
    ["payload.purpose", "approved"],
    ["payload.runtime.extra", "unreviewed"],
    ["payload.b2.reconciliation", "skip-restoration"],
    ["payload.b2.acquisitionPasses", "4"],
    ["payload.b3.policy.trust", "verified-ownership"],
    ["payload.b3.decoderVersion", "invented-production-decoder"],
    ["payload.metadataAbi.signatures", ["only-one"]],
    ["payload.b3.decoderImplementationHash", "sha256"],
  ])("rejects unsupported policy/shape at %s", (path, value) => {
    const input = changed(assuranceFixture(), path as string, value);
    input.assuranceId = seal("assurance", input.payload);
    expect(validateMetadataAssurance(input).kind).toBe("rejected");
  });

  it("requires the complete hash, rejects stale content and compares exact bytes", () => {
    const fixture = assuranceFixture();
    const accepted = valid(validateMetadataAssurance(fixture));
    expect(
      validateMetadataAssurance({ ...fixture, assuranceId: ponsV2RuntimeDescriptor.fingerprint }),
    ).toMatchObject({ code: "ASSURANCE_HASH_MISMATCH" });
    expect(
      validateMetadataAssurance(
        changed(fixture, "payload.b3.decoderImplementationHash", fixtureHash("e")),
      ),
    ).toMatchObject({ code: "ASSURANCE_HASH_MISMATCH" });
    const replacement = changed(fixture, "payload.b3.decoderImplementationHash", fixtureHash("e"));
    expect(compareMetadataAssurance(replacement, accepted)).toMatchObject({
      code: "ASSURANCE_CONFLICT",
    });
    replacement.assuranceId = seal("assurance", replacement.payload);
    expect(compareMetadataAssurance(replacement, accepted)).toMatchObject({
      code: "ASSURANCE_CONFLICT",
    });
    expect(compareMetadataAssurance(fixture, { ...accepted, payloadJson: "{}" })).toMatchObject({
      code: "ASSURANCE_CONFLICT",
    });
    expect(compareMetadataAssurance(fixture, accepted).kind).toBe("valid");
  });

  it("rejects a B1-only descriptor, oversize descriptors, and duplicate policy keys", () => {
    expect(validateMetadataAssurance(ponsV2RuntimeDescriptor).kind).toBe("rejected");
    expect(
      validateMetadataAssurance({ assuranceId: fixtureHash(), payload: "é".repeat(32769) }),
    ).toMatchObject({ code: "INPUT_TOO_LARGE" });
    const fixture = assuranceFixture();
    const json = canonicalJson(fixture.payload, 65536).replace(
      '"purpose":"synthetic-test"',
      '"purpose":"synthetic-test","purpose":"synthetic-test"',
    );
    expect(
      validateMetadataAssurance({ assuranceId: fixture.assuranceId, payload: json }),
    ).toMatchObject({ code: "CANONICAL_ENCODING_INVALID" });
  });
});
