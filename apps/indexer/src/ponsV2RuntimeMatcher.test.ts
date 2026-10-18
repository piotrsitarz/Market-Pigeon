import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  decodeAbiParameters,
  keccak256,
  parseAbi,
  toHex,
  zeroAddress,
  type AbiParameter,
  type Address,
  type Hex,
} from "viem";

import {
  ponsV2MetadataAbiDescriptor,
  ponsV2RuntimeDescriptor as descriptor,
  validatePonsV2RuntimeDescriptor,
  type PonsV2RuntimeDescriptor,
} from "./ponsV2RuntimeDescriptor.js";
import { matchPonsV2Runtime, type PonsV2RuntimeMatchInput } from "./ponsV2RuntimeMatcher.js";

const evidenceRoot = new URL("../../../docs/research/evidence/", import.meta.url);
const researchRoot = "MP-007A.1-2026-10-17/";
function read<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, evidenceRoot), "utf8")) as T;
}
type Relationships = PonsV2RuntimeMatchInput["expectedRelationships"];
type Reference = {
  chainId: string;
  address: Address;
  abi: { type: string; inputs: AbiParameter[]; name?: string }[];
  runtimeBytecode: {
    recompiledBytecode: Hex;
    onchainBytecode: Hex;
    immutableReferences: Record<string, { start: number; length: number }[]>;
  };
  creationBytecode: { transformationValues: { constructorArguments: Hex } };
  metadata: { sources: Record<string, { keccak256: Hex }> };
  sources: Record<string, { content: string }>;
};
const r1Path = researchRoot + "0x7163aE1B5AeA2f09EBc609C52b4dcAc0a7a4bC2d.sourcify.json";
const r2Path = researchRoot + "0x11B70d0243baf75E85CE03201A92b5B7C33BEB59.sourcify.json";
const r1 = read<Reference>(r1Path);
const r2 = read<Reference>(r2Path);
const original = read<{
  replay: {
    chainId: number;
    samples: {
      token: Address;
      deployer: Address;
      curve: Address;
      snapshots: { tokenRuntimeHash: Hex }[];
    }[];
  };
}>("MP-007A-2026-10-11.json");
const historical = read<{
  samples: {
    token: Address;
    analysis: { originalRuntimeHash: Hex; sourceCorrespondence: string };
  }[];
}>("MP-007A-runtime-review-2026-10-11.json");
const retained = read<{
  chainId: number;
  codes: { address: Address; code: Hex; runtimeHash: Hex }[];
}>(researchRoot + "bounded-rpc.json");
const closure = read<{ samples: { address: Address; runtimeHash: Hex }[] }>(
  researchRoot + "closure-review.json",
);
const comparison = read<{ sampleChecks: { address: Address; runtimeHash: Hex }[] }>(
  researchRoot + "offline-comparison.json",
);
const factory = "0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e";
// Known values from original independently verified launch evidence and retained
// reference constructor arguments. Never extract relationships from runtime code.
const referenceRelationships: Relationships[] = [
  {
    deployer: "0x86514e45293fcf111ED8A6bDA7c8bca4A64Dd9E5",
    curve: "0xFEd2332f6650747Af8250314C76F43aE08abC137",
    launchFactory: factory,
  },
  {
    deployer: "0x6B3Bc1324039c1e08C1c086994Af8260C27F8093",
    curve: "0x35d70c47752F666765B667803CB24Cc1BA885134",
    launchFactory: factory,
  },
];
const hashes = [
  "0x2974dcc959078eb17197774b50632dc14aa6ff7aaedb2c06eef8fecc9a5bfd52",
  "0xb400bfa948cb686666d40acd0994b2147197009679b31d3431fabe027595d0b3",
  "0xe0fb6cbbdf03162ca1f044bb4d294b20a122b75aca26107a09b081a16950e5d9",
  "0xe7b13cd3f8d015dd02a426ba6db5b73058d053b2495ba9b933e53399c2dfee77",
  "0x4ccb4eddcc530b25904c8b6333a050daadf2366a5c9a4ad7dead29800bfa6d91",
];
const specimens = retained.codes.map((code, index) => {
  const sample = original.replay.samples.find((sample) => sample.token === code.address);
  const relationships: Relationships = sample
    ? { deployer: sample.deployer, curve: sample.curve, launchFactory: factory }
    : referenceRelationships[index - 3];
  return {
    label: ["S1", "S2", "S3", "R1 deployed", "R2 deployed"][index],
    hash: hashes[index],
    input: {
      chainId: 4663,
      familyId: "pons-v2-launcher-token-family-v1",
      runtime: code.code,
      expectedRelationships: relationships,
    },
  };
});
const valid = specimens[0].input;
const other = "0x1111111111111111111111111111111111111111";
function mutate(runtime: unknown, offset: number): Hex {
  const bytes = Buffer.from((runtime as Hex).slice(2), "hex");
  bytes[offset] ^= 1;
  return `0x${bytes.toString("hex")}`;
}
function rejected(input: unknown, code: string) {
  expect(matchPonsV2Runtime(input as PonsV2RuntimeMatchInput)).toEqual({
    status: "rejected",
    code,
    retryable: false,
  });
}
function tampered(patch: Record<string, unknown>) {
  return { ...structuredClone(descriptor), ...patch } as PonsV2RuntimeDescriptor;
}

describe("pinned evidence and descriptor integrity (real keccak256, offline files only)", () => {
  it("pins the exact historical manifest bytes without refreshing its documentation snapshots", () => {
    const path = descriptor.provenance.evidenceRoot + descriptor.provenance.manifest;
    expect(path).toBe("docs/research/evidence/MP-007A.1-2026-10-17/manifest.json");
    const bytes = readFileSync(new URL("../../../" + path, import.meta.url));
    expect(bytes.byteLength).toBe(5452);
    expect(descriptor.provenance.manifestSha256).toBe(
      "e7908d716cb3098edfae3b5d380d3e1f05c82badadb4b1d6f39f9fd33f5c4f6d",
    );
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      descriptor.provenance.manifestSha256,
    );
    // The manifest binds historical task snapshots, not their current contents.
    // Verify only retained evidence entries, avoiding a documentation/hash cycle.
    const manifest = JSON.parse(bytes.toString("utf8")) as {
      artifacts: { path: string; sha256: string }[];
      historical: { path: string; sha256: string }[];
    };
    for (const artifact of [...manifest.artifacts, ...manifest.historical]) {
      if (!artifact.path.startsWith("docs/research/evidence/")) continue;
      const raw = readFileSync(new URL("../../../" + artifact.path, import.meta.url));
      expect(createHash("sha256").update(raw).digest("hex")).toBe(artifact.sha256);
    }
  });
  it("binds exactly five ordered historical specimen identities to independent retained artifacts", () => {
    expect(descriptor.reviewedSpecimens.map((item) => item.id)).toEqual([
      "S1",
      "S2",
      "S3",
      "R1",
      "R2",
    ]);
    expect(original.replay.chainId).toBe(descriptor.chainId);
    expect(retained.chainId).toBe(descriptor.chainId);
    for (const [index, specimen] of descriptor.reviewedSpecimens.entries()) {
      expect(specimen.runtimeHash).toBe(hashes[index]);
      const code = retained.codes[index];
      expect(code.address).toBe(specimen.tokenAddress);
      expect(code.runtimeHash).toBe(specimen.runtimeHash);
      expect(keccak256(code.code)).toBe(specimen.runtimeHash);
      expect(closure.samples[index]).toMatchObject({
        address: specimen.tokenAddress,
        runtimeHash: specimen.runtimeHash,
      });
      expect(comparison.sampleChecks[index]).toMatchObject({
        address: specimen.tokenAddress,
        runtimeHash: specimen.runtimeHash,
      });
      const supportingReference =
        index < 3
          ? `docs/research/evidence/MP-007A-2026-10-11.json#replay.samples[${index}]`
          : `docs/research/evidence/${index === 3 ? r1Path : r2Path}#runtimeBytecode.onchainBytecode`;
      expect(specimen.evidenceReferences).toEqual([
        supportingReference,
        `docs/research/evidence/${researchRoot}bounded-rpc.json#codes[${index}]`,
      ]);
      if (index < 3) {
        const launch = original.replay.samples[index];
        expect(launch.token).toBe(specimen.tokenAddress);
        for (const observation of launch.snapshots)
          expect(observation.tokenRuntimeHash).toBe(specimen.runtimeHash);
        expect(historical.samples[index].token).toBe(specimen.tokenAddress);
        expect(historical.samples[index].analysis.originalRuntimeHash).toBe(specimen.runtimeHash);
      } else {
        const reference = index === 3 ? r1 : r2;
        expect(Number(reference.chainId)).toBe(descriptor.chainId);
        expect(reference.address).toBe(specimen.tokenAddress);
        expect(keccak256(reference.runtimeBytecode.onchainBytecode)).toBe(specimen.runtimeHash);
        expect(reference.runtimeBytecode.onchainBytecode).toBe(code.code);
      }
    }
  });
  it("retains original artifacts and raw/compiler response integrity", () => {
    for (const [path, hash] of [
      [r1Path, "1616018d7dd7d909c338d0becadf31ab7ee65273f330653cf3f3f096e88236fa"],
      [r2Path, "ce5db8a5632b25a9ace5ba164c390dd13dcf8fce272f507d8d37471c40243317"],
      [
        researchRoot + "bounded-rpc.json",
        "456dcc37cce0f38fa3aee94eee43dde012bee03700baef4f77b9ce401ef47a4c",
      ],
      [
        "MP-007A-2026-10-11.json",
        "26d4c1ce2f82998766ecb33502790cdfe8408a6c7eb7cc027351cc812e27cb4b",
      ],
      [
        "MP-007A-runtime-review-2026-10-11.json",
        "f6e9a2b1e28522a09eccd9bde8bb1f906417781f596b0ee767b14dfe11f338ab",
      ],
    ])
      expect(
        createHash("sha256")
          .update(readFileSync(new URL(path, evidenceRoot)))
          .digest("hex"),
      ).toBe(hash);
  });
  it("pins exact R1 compiler output, all source hashes and compiler offsets", () => {
    expect(descriptor.template).toBe(r1.runtimeBytecode.recompiledBytecode);
    expect((descriptor.template.length - 2) / 2).toBe(3248);
    expect(keccak256(descriptor.template)).toBe(
      "0xfaa55f9f9b0db66181468400d0609ed9b9499520e5c0dbb04561042781ef391f",
    );
    for (const [path, source] of Object.entries(r1.sources))
      expect(keccak256(toHex(source.content))).toBe(r1.metadata.sources[path].keccak256);
    expect(descriptor.immutableReferences).toEqual([
      { field: "deployer", compilerId: "857", start: 379, length: 32 },
      { field: "deployer", compilerId: "857", start: 529, length: 32 },
      { field: "curve", compilerId: "861", start: 1094, length: 32 },
      { field: "launchFactory", compilerId: "859", start: 1357, length: 32 },
    ]);
    for (const ref of descriptor.immutableReferences) {
      expect(r1.runtimeBytecode.immutableReferences[ref.compilerId]).toContainEqual({
        start: ref.start,
        length: ref.length,
      });
      expect(
        Buffer.from(descriptor.template.slice(2), "hex").subarray(
          ref.start,
          ref.start + ref.length,
        ),
      ).toEqual(Buffer.alloc(32));
    }
    expect(descriptor.immutableReferences.reduce((n, ref) => n + ref.length, 0)).toBe(128);
  });
  it("has stable separate descriptor/metadata ABI fingerprints and is deeply immutable", () => {
    expect(validatePonsV2RuntimeDescriptor()).toBe(true);
    const { fingerprint, ...payload } = descriptor;
    expect(fingerprint).toBe("0x29f2f9d6ade7aa9c38b22225c47f468277e9f5973a5721804fbf3e272d197016");
    expect(keccak256(toHex(JSON.stringify(payload)))).toBe(fingerprint);
    expect(ponsV2MetadataAbiDescriptor.fingerprint).toBe(
      "0xb388b1fb71644f422f7d24bc8ad2c1c7c7b5890fe4c7344a1f90fb9403120b51",
    );
    const parsed = parseAbi(ponsV2MetadataAbiDescriptor.signatures);
    const stripInternalType = (value: unknown): unknown =>
      JSON.parse(
        JSON.stringify(value, (key, item) =>
          key === "internalType" || (key === "name" && item === "") ? undefined : item,
        ),
      );
    for (const fn of parsed)
      expect(stripInternalType(fn)).toEqual(
        stripInternalType(r1.abi.find((item) => item.name === fn.name)),
      );
    function assertFrozen(value: object) {
      expect(Object.isFrozen(value)).toBe(true);
      for (const child of Object.values(value))
        if (child && typeof child === "object") assertFrozen(child);
    }
    assertFrozen(descriptor);
    assertFrozen(ponsV2MetadataAbiDescriptor);
  });
  it("independently checks R1/R2 address inputs against retained constructor arguments", () => {
    for (const [i, ref] of [r1, r2].entries()) {
      const constructor = ref.abi.find((item) => item.type === "constructor")!;
      const values = decodeAbiParameters(
        constructor.inputs,
        ref.creationBytecode.transformationValues.constructorArguments,
      );
      expect(values.slice(5, 8)).toEqual(Object.values(referenceRelationships[i]));
    }
  });
  it.each([
    [
      "manifest hash",
      () => ({ provenance: { ...descriptor.provenance, manifestSha256: "0".repeat(64) } }),
    ],
    [
      "manifest path",
      () => ({ provenance: { ...descriptor.provenance, manifest: "replacement.json" } }),
    ],
    ["missing specimen", () => ({ reviewedSpecimens: descriptor.reviewedSpecimens.slice(1) })],
    ["missing specimen list", () => ({ reviewedSpecimens: undefined })],
    [
      "reordered specimens",
      () => ({ reviewedSpecimens: [...descriptor.reviewedSpecimens].reverse() }),
    ],
    [
      "substituted specimen",
      () => ({
        reviewedSpecimens: descriptor.reviewedSpecimens.map((item, i) =>
          i === 4 ? descriptor.reviewedSpecimens[3] : item,
        ),
      }),
    ],
    [
      "specimen address",
      () => ({
        reviewedSpecimens: descriptor.reviewedSpecimens.map((item, i) =>
          i ? item : { ...item, tokenAddress: other },
        ),
      }),
    ],
    [
      "specimen runtime hash",
      () => ({
        reviewedSpecimens: descriptor.reviewedSpecimens.map((item, i) =>
          i ? item : { ...item, runtimeHash: descriptor.templateHash },
        ),
      }),
    ],
    [
      "specimen evidence reference",
      () => ({
        reviewedSpecimens: descriptor.reviewedSpecimens.map((item, i) =>
          i ? item : { ...item, evidenceReferences: ["unknown"] },
        ),
      }),
    ],
    ["template opcode", () => ({ template: mutate(descriptor.template, 0) })],
    ["template CBOR", () => ({ template: mutate(descriptor.template, 3205) })],
    ["hash", () => ({ templateHash: `0x${"00".repeat(32)}` })],
    ["length", () => ({ runtimeBytes: 3247 })],
    ["template length", () => ({ template: descriptor.template.slice(0, -2) })],
    [
      "reference offset",
      () => ({
        immutableReferences: descriptor.immutableReferences.map((ref, i) =>
          i ? ref : { ...ref, start: 380 },
        ),
      }),
    ],
    [
      "reference length",
      () => ({
        immutableReferences: descriptor.immutableReferences.map((ref) => ({ ...ref, length: 20 })),
      }),
    ],
    [
      "missing repeated reference",
      () => ({ immutableReferences: descriptor.immutableReferences.slice(1) }),
    ],
    [
      "swapped fields",
      () => ({
        immutableReferences: descriptor.immutableReferences.map((ref) => ({
          ...ref,
          field: "curve",
        })),
      }),
    ],
    ["factory", () => ({ requiredFactory: other })],
    ["chain", () => ({ chainId: 1 })],
    ["family", () => ({ id: "unknown" })],
    ["ABI", () => ({ metadataAbiFingerprint: "unknown" })],
    ["provenance", () => ({ provenance: { ...descriptor.provenance, sourceHash: "unknown" } })],
    ["fingerprint", () => ({ fingerprint: "unknown" })],
    [
      "R2 alternative template/hash",
      () => ({
        template: r2.runtimeBytecode.recompiledBytecode,
        templateHash: keccak256(r2.runtimeBytecode.recompiledBytecode),
      }),
    ],
    [
      "self-consistent tampered template/hash",
      () => {
        const template = mutate(descriptor.template, 0);
        return { template, templateHash: keccak256(template) };
      },
    ],
  ])("rejects tampered descriptor: %s", (_label, patch) => {
    expect(validatePonsV2RuntimeDescriptor(tampered(patch()))).toBe(false);
  });
  it("rejects modifications inside cloned nested evidence objects and arrays", () => {
    const changedManifest = structuredClone(descriptor);
    Reflect.set(changedManifest.provenance, "manifestSha256", "f".repeat(64));
    expect(validatePonsV2RuntimeDescriptor(changedManifest)).toBe(false);
    const changedSpecimen = structuredClone(descriptor);
    Reflect.set(changedSpecimen.reviewedSpecimens[0], "runtimeHash", descriptor.templateHash);
    expect(validatePonsV2RuntimeDescriptor(changedSpecimen)).toBe(false);
    const changedReference = structuredClone(descriptor);
    Reflect.set(changedReference.reviewedSpecimens[0].evidenceReferences, 0, "substituted");
    expect(validatePonsV2RuntimeDescriptor(changedReference)).toBe(false);
  });
});

describe("exact runtime-family matching", () => {
  it("accepts a synthetic new token runtime without treating historical specimens as an allowlist", () => {
    // Synthetic independent caller inputs; no live eligibility or launch claim.
    const tokenAddress = "0x2222222222222222222222222222222222222222";
    const expectedRelationships: Relationships = {
      deployer: other,
      curve: "0x3333333333333333333333333333333333333333",
      launchFactory: factory,
    };
    expect(
      descriptor.reviewedSpecimens.some((item) => String(item.tokenAddress) === tokenAddress),
    ).toBe(false);
    // Test-only construction uses fixed reviewed offsets, not matcher internals.
    const bytes = Buffer.from(r1.runtimeBytecode.recompiledBytecode.slice(2), "hex");
    for (const [offset, value] of [
      [379, expectedRelationships.deployer],
      [529, expectedRelationships.deployer],
      [1094, expectedRelationships.curve],
      [1357, expectedRelationships.launchFactory],
    ] as const) {
      bytes.set(Buffer.from(value.slice(2).padStart(64, "0"), "hex"), offset);
    }
    const runtime = `0x${bytes.toString("hex")}` as Hex;
    expect(
      descriptor.reviewedSpecimens.some((item) => item.runtimeHash === keccak256(runtime)),
    ).toBe(false);
    // Canonical token identity is a caller concern; matcher input has no address allowlist.
    const input = { ...valid, runtime, expectedRelationships };
    expect(matchPonsV2Runtime(input)).toMatchObject({
      status: "verified_family_match",
      code: "RUNTIME_FAMILY_MATCH",
      observedRuntimeHash: keccak256(runtime),
      descriptorFingerprint: descriptor.fingerprint,
    });
  });
  it.each(specimens)("accepts $label with its original full runtime hash", ({ input, hash }) => {
    expect(keccak256(input.runtime)).toBe(hash);
    const result = matchPonsV2Runtime(input);
    expect(result).toEqual({
      status: "verified_family_match",
      code: "RUNTIME_FAMILY_MATCH",
      familyId: descriptor.id,
      descriptorFingerprint: descriptor.fingerprint,
      templateHash: descriptor.templateHash,
      observedRuntimeHash: hash,
      assuranceScope: "exact_direct_runtime_family_and_supplied_relationships_only",
    });
  });
  it("preserves historical hashes and sourceCorrespondence classifications", () => {
    expect(specimens).toHaveLength(5);
    for (let i = 0; i < 3; i++) {
      expect(
        original.replay.samples[i].snapshots.every(
          (snapshot) => snapshot.tokenRuntimeHash === hashes[i],
        ),
      ).toBe(true);
      expect(historical.samples[i].analysis.originalRuntimeHash).toBe(hashes[i]);
      expect(historical.samples[i].analysis.sourceCorrespondence).toBe("unproven");
    }
    expect(specimens[3].input.runtime).toBe(r1.runtimeBytecode.onchainBytecode);
    expect(specimens[4].input.runtime).toBe(r2.runtimeBytecode.onchainBytecode);
  });
  it("accepts equivalent hex casing for runtime and relationship byte identities", () => {
    const input = {
      ...valid,
      runtime: `0x${(valid.runtime as string).slice(2).toUpperCase()}`,
      expectedRelationships: Object.fromEntries(
        Object.entries(valid.expectedRelationships).map(([k, v]) => [
          k,
          `0x${v.slice(2).toUpperCase()}`,
        ]),
      ) as Relationships,
    };
    expect(matchPonsV2Runtime(input)).toEqual(matchPonsV2Runtime(valid));
  });
  it.each([
    ["wrong chain", { ...valid, chainId: 1 }, "CHAIN_UNSUPPORTED"],
    ["string chain", { ...valid, chainId: "4663" }, "CHAIN_UNSUPPORTED"],
    ["unknown family", { ...valid, familyId: "unknown" }, "FAMILY_UNSUPPORTED"],
    ["null input", null, "INPUT_INVALID"],
    [
      "missing relationships",
      { ...valid, expectedRelationships: undefined },
      "RELATIONSHIPS_INVALID",
    ],
    ["null relationships", { ...valid, expectedRelationships: null }, "RELATIONSHIPS_INVALID"],
    ["empty relationships", { ...valid, expectedRelationships: {} }, "RELATIONSHIPS_INVALID"],
    ["empty code", { ...valid, runtime: "0x" }, "RUNTIME_LENGTH_INVALID"],
    [
      "short code",
      { ...valid, runtime: (valid.runtime as string).slice(0, -2) },
      "RUNTIME_LENGTH_INVALID",
    ],
    ["extra byte", { ...valid, runtime: valid.runtime + "00" }, "RUNTIME_TOO_LARGE"],
    ["oversized code", { ...valid, runtime: "0x" + "00".repeat(32769) }, "RUNTIME_TOO_LARGE"],
    ["unknown full runtime", { ...valid, runtime: "0x" + "00".repeat(3248) }, "RUNTIME_MISMATCH"],
    [
      "proxy code",
      {
        ...valid,
        runtime:
          "0x363d3d373d3d3d363d7311111111111111111111111111111111111111115af43d82803e903d91602b57fd5bf3",
      },
      "RUNTIME_LENGTH_INVALID",
    ],
    [
      "length padded proxy",
      {
        ...valid,
        runtime:
          "0x363d3d373d3d3d363d7311111111111111111111111111111111111111115af43d82803e903d91602b57fd5bf3".padEnd(
            6498,
            "0",
          ),
      },
      "RUNTIME_MISMATCH",
    ],
  ])("rejects %s", (_label, input, code) => rejected(input, code));
  it.each([
    undefined,
    null,
    7,
    {},
    new Uint8Array(3248),
    "",
    "1234",
    "0X00",
    "0x0",
    "0xgg",
    "0x 00",
    "0x00\n",
  ])("rejects malformed runtime case %#", (runtime) =>
    rejected({ ...valid, runtime }, "RUNTIME_HEX_INVALID"),
  );
  it.each(["deployer", "curve", "launchFactory"] as const)(
    "requires independently expected %s",
    (field) => {
      for (const value of [
        undefined,
        null,
        zeroAddress,
        "bad",
        "0x1",
        "0x" + "g".repeat(40),
        7,
        "0x" + "1".repeat(41),
      ])
        rejected(
          { ...valid, expectedRelationships: { ...valid.expectedRelationships, [field]: value } },
          "RELATIONSHIPS_INVALID",
        );
      rejected(
        { ...valid, expectedRelationships: { ...valid.expectedRelationships, [field]: other } },
        field === "launchFactory" ? "FACTORY_UNSUPPORTED" : "RUNTIME_MISMATCH",
      );
    },
  );
  it.each([
    0, 378, 379, 391, 410, 529, 541, 560, 1094, 1106, 1125, 1357, 1369, 1388, 3195, 3205, 3236,
    3246, 3247,
  ])("rejects immutable/padding/repeated word/opcode/CBOR/suffix mutation at %i", (offset) =>
    rejected({ ...valid, runtime: mutate(valid.runtime, offset) }, "RUNTIME_MISMATCH"),
  );
  it("rejects R2 recompiled CBOR even with correct independently supplied immutable words", () => {
    expect(keccak256(r2.runtimeBytecode.recompiledBytecode)).toBe(
      "0x0fa25b76db2f39476428c66f8945b171bed84fe88a11433dacecc235529b95bf",
    );
    // Retain R2 deployed immutable words, replace only its trailer with R2 compiler
    // CBOR. No production reconstruction function establishes expected outcomes.
    const variant =
      r2.runtimeBytecode.onchainBytecode.slice(0, 2 + 3195 * 2) +
      r2.runtimeBytecode.recompiledBytecode.slice(2 + 3195 * 2);
    rejected({ ...specimens[4].input, runtime: variant }, "RUNTIME_MISMATCH");
  });
  it("rejects all 16,240 single-byte perturbations across five full retained runtimes", () => {
    for (const { input, label } of specimens) {
      const accepted: number[] = [];
      for (let offset = 0; offset < 3248; offset++) {
        const result = matchPonsV2Runtime({ ...input, runtime: mutate(input.runtime, offset) });
        if (result.code !== "RUNTIME_MISMATCH") accepted.push(offset);
      }
      expect(accepted, label).toEqual([]);
    }
  });
  it("fails closed before inspecting candidate input if bundled descriptor integrity fails", async () => {
    vi.resetModules();
    vi.doMock("./ponsV2RuntimeDescriptor.js", () => ({
      ponsV2RuntimeDescriptor: descriptor,
      validatePonsV2RuntimeDescriptor: () => false,
    }));
    try {
      const { matchPonsV2Runtime: isolated } = await import("./ponsV2RuntimeMatcher.js");
      expect(isolated(valid)).toEqual({
        status: "rejected",
        code: "DESCRIPTOR_INTEGRITY_INVALID",
        retryable: false,
      });
    } finally {
      vi.doUnmock("./ponsV2RuntimeDescriptor.js");
      vi.resetModules();
    }
  });
});
