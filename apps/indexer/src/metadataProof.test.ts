import { describe, expect, it, vi } from "vitest";
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionResult,
  encodeEventTopics,
  getAddress,
  keccak256,
  parseAbi,
  toHex,
  zeroAddress,
  type Abi,
  type Hex,
} from "viem";

// Same explicitly simulated factory fingerprint mapping as the existing chain
// tests. Offline success must never be described as live verification.
vi.mock("viem", async (importOriginal) => {
  const actual = await importOriginal<typeof import("viem")>();
  return {
    ...actual,
    keccak256: (code: Hex) => {
      const observedMocks: Record<string, Hex> = {
        "0x6000": "0x89a27da6f703e0a7cdd4f233e7cb57604ff75b164530962d3ff7cf8483a67d84",
        "0x600100": "0x2974dcc959078eb17197774b50632dc14aa6ff7aaedb2c06eef8fecc9a5bfd52",
        "0x600200": "0xb400bfa948cb686666d40acd0994b2147197009679b31d3431fabe027595d0b3",
        "0x600300": "0xe0fb6cbbdf03162ca1f044bb4d294b20a122b75aca26107a09b081a16950e5d9",
      };
      return observedMocks[code] ?? actual.keccak256(code);
    },
  };
});
import { ponsV2Deployment, ponsV2Event, ponsV2AbiFragmentPayload } from "@market-pigeon/chain";
import * as chain from "@market-pigeon/chain";
import {
  decodeMetadata,
  inspectString,
  metadataCandidates,
  MetadataFailure,
  type Getter,
} from "./metadataAbi.js";
import { createMetadataRpc, metadataLimits } from "./metadataRpc.js";
import * as metadataRpc from "./metadataRpc.js";
import {
  createMetadataDiagnosticContext,
  formatMetadataReport,
  inspectRuntime,
  metadataSampleAnchors,
  runMetadataProof,
} from "./metadataProof.js";
import * as metadataProof from "./metadataProof.js";
import { metadataCliFailure, metadataProofMain } from "./metadataProofCli.js";
import { compareRuntime } from "./metadataRuntime.js";
import * as metadataRuntime from "./metadataRuntime.js";

function encoded(getter: Getter, result: unknown): Hex {
  const abi: Abi = parseAbi([metadataCandidates[getter]]);
  return encodeFunctionResult({ abi, functionName: getter, result });
}
function replaceWord(raw: Hex, offset: number, word: Hex): Hex {
  return `${raw.slice(0, 2 + offset * 2)}${word.slice(2)}${raw.slice(2 + offset * 2 + 64)}` as Hex;
}

function expectDiagnosticContext(report: Record<string, unknown>) {
  expect(report.runId).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  expect(report).toMatchObject({
    chainId: 4663,
    source: "pons-v2",
    factory: ponsV2Deployment.factory,
    adapterVersion: ponsV2Deployment.adapterVersion,
    proofVersion: "mp-007a-2",
    providerAlias: "configured-rpc",
    sampleContext: { maxSamples: 3, startedSamples: expect.any(Number) },
    rangeContext: {
      comparisonBlockNumber: expect.toSatisfy(
        (value: unknown) => value === null || typeof value === "string",
      ),
      comparisonBlockHash: expect.toSatisfy(
        (value: unknown) => value === null || typeof value === "string",
      ),
    },
    retryable: false,
  });
}

function expectRuntimeUnavailable(report: Record<string, unknown>) {
  expect(report).toMatchObject({
    runtimeComparison: "unavailable",
    relationshipMaskedRuntimeComparison: "unavailable",
    runtimeDifferences: [],
  });
}

describe("candidate ABI validation (simulated bytes only)", () => {
  it("decodes exact combined tuple and social ordering without normalizing", () => {
    const socials = { twitter: "t", telegram: "g", discord: "d", website: "w", farcaster: "f" };
    const raw = encoded("getTokenInfo", [ponsV2Deployment.factory, "logo", "desc", socials]);
    const result = decodeMetadata("getTokenInfo", raw);
    expect(result.value).toEqual([ponsV2Deployment.factory, "logo", "desc", socials]);
    expect(result.rawHash).toBe(keccak256(raw));
    expect(decodeMetadata("socials", encoded("socials", Object.values(socials))).value).toEqual([
      "t",
      "g",
      "d",
      "w",
      "f",
    ]);
  });
  it.each([
    "",
    "e\u0301",
    "a\0\u202e\u200b",
    "https://127.0.0.1/",
    "@anything",
    "\u0430pple",
    "x".repeat(4096),
  ])("preserves untrusted string evidence %j", (value) => {
    expect(decodeMetadata("name", encoded("name", value)).value).toBe(value);
  });
  it("evaluates empty, Unicode, NUL, control, bidi and formatting flags", () => {
    expect(inspectString("").empty).toBe(true);
    expect(inspectString("e\u0301").nfcDiffers).toBe(true);
    expect(inspectString("\0\u202e\u200b")).toMatchObject({
      control: true,
      nul: true,
      bidi: true,
      invisible: true,
    });
  });
  it.each([
    ["0x", "GETTER_ZERO_DATA"],
    ["0x0", "RETURN_HEX_INVALID"],
    [`0x${"00".repeat(16385)}`, "RETURN_TOO_LARGE"],
    [replaceWord(encoded("name", "x"), 0, toHex(33, { size: 32 })), "ABI_LAYOUT_INVALID"],
    [replaceWord(encoded("name", "x"), 0, toHex(0, { size: 32 })), "ABI_LAYOUT_INVALID"],
    [replaceWord(encoded("name", "x"), 32, `0x${"ff".repeat(32)}`), "ABI_LAYOUT_INVALID"],
    [encoded("name", "x").slice(0, -2), "ABI_LAYOUT_INVALID"],
    [encoded("name", "x".repeat(4097)), "STRING_TOO_LARGE"],
    [`${encoded("name", "x")}00`, "ABI_LAYOUT_INVALID"],
  ])("rejects malformed data with %s", (raw, code) => {
    expect(() => decodeMetadata("name", raw)).toThrow(code);
  });
  it("rejects nonzero padding and malformed UTF-8", () => {
    const raw = encoded("name", "x");
    expect(() => decodeMetadata("name", `${raw.slice(0, -2)}01`)).toThrow("ABI_LAYOUT_INVALID");
    const badUtf8 = `${raw.slice(0, 130)}ff${raw.slice(132)}`;
    expect(() => decodeMetadata("name", badUtf8)).toThrow("STRING_UTF8_INVALID");
  });
  it("rejects incorrect tuple nesting and aliases", () => {
    const raw = encoded("getTokenInfo", [
      ponsV2Deployment.factory,
      "l",
      "d",
      { twitter: "t", telegram: "g", discord: "d", website: "w", farcaster: "f" },
    ]);
    expect(() =>
      decodeMetadata("getTokenInfo", replaceWord(raw, 96, toHex(32, { size: 32 }))),
    ).toThrow("ABI_LAYOUT_INVALID");
  });
});

const factoryAbi = parseAbi([
  "function getLaunchedToken(address token) view returns ((address token, address curve, address deployer, address creatorFeeRecipient, address pairToken, uint256 graduationThreshold, uint24 poolFee, int24 tickSpacing, uint16 creatorTaxBps, bool buybackEnabled, uint8 phase, uint256 sweptQuote, uint256 sweptTokens, uint256 sweptAt, bool exists))",
]);
const curveAbi = parseAbi([
  "function token() view returns (address)",
  "function pairToken() view returns (address)",
]);
const tokenAbi = parseAbi(Object.values(metadataCandidates));
const blockHash = ponsV2Deployment.knownLaunch.blockHash;
const fixtures = metadataSampleAnchors.map((anchor, index) => ({
  anchor,
  token: anchor.token,
  curve: getAddress(`0x${String(index + 1).padStart(40, "2")}`),
  deployer: getAddress(`0x${String(index + 1).padStart(40, "3")}`),
}));
function launchLog(fixture: (typeof fixtures)[number]) {
  return {
    address: ponsV2Deployment.factory.toLowerCase(),
    blockNumber: toHex(fixture.anchor.blockNumber),
    blockHash: fixture.anchor.blockHash,
    transactionHash: fixture.anchor.transactionHash,
    logIndex: toHex(fixture.anchor.logIndex),
    removed: false,
    topics: encodeEventTopics({
      abi: [ponsV2Event],
      eventName: "TokenLaunched",
      args: { token: fixture.token, curve: fixture.curve, deployer: fixture.deployer },
    }),
    data: encodeAbiParameters(
      [{ type: "address" }, { type: "uint256" }, { type: "uint256" }],
      [zeroAddress, 0n, 4200000000000000000n],
    ),
  };
}

type Request = { id: number; method: string; params: unknown[] };
type Override = (request: Request) => unknown;
function transport(override?: Override) {
  return vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as Request;
    const custom = override?.(request);
    if (custom instanceof Response) return custom;
    let result: unknown = custom;
    const params = request.params;
    if (result === undefined) {
      if (request.method === "eth_chainId") result = toHex(4663);
      else if (request.method === "eth_blockNumber") result = toHex(70_000_000);
      else if (request.method === "eth_getBlockByNumber")
        result = {
          number: params[0],
          hash:
            metadataSampleAnchors.find((anchor) => toHex(anchor.blockNumber) === params[0])
              ?.blockHash ?? blockHash,
        };
      else if (request.method === "eth_getCode")
        result =
          String(params[0]).toLowerCase() === ponsV2Deployment.factory.toLowerCase()
            ? "0x6000"
            : fixtures.some(
                  (fixture) => fixture.token.toLowerCase() === String(params[0]).toLowerCase(),
                )
              ? `0x600${fixtures.findIndex((fixture) => fixture.token.toLowerCase() === String(params[0]).toLowerCase()) + 1}00`
              : "0x600160005500";
      else if (request.method === "eth_getLogs") {
        const filter = params[0] as { fromBlock: string };
        const fixture = fixtures.find(
          (item) => toHex(item.anchor.blockNumber) === filter.fromBlock,
        )!;
        result = [launchLog(fixture)];
      } else if (request.method === "eth_call") {
        const call = params[0] as { to: string; data: Hex };
        if (call.to.toLowerCase() === ponsV2Deployment.factory.toLowerCase()) {
          const decoded = decodeFunctionData({ abi: factoryAbi, data: call.data });
          const fixture = fixtures.find(
            (item) => item.token.toLowerCase() === decoded.args![0].toLowerCase(),
          )!;
          result = encodeFunctionResult({
            abi: factoryAbi,
            functionName: "getLaunchedToken",
            result: {
              token: fixture.token,
              curve: fixture.curve,
              deployer: fixture.deployer,
              creatorFeeRecipient: fixture.deployer,
              pairToken: zeroAddress,
              graduationThreshold: 4200000000000000000n,
              poolFee: 0,
              tickSpacing: 0,
              creatorTaxBps: 0,
              buybackEnabled: false,
              phase: 0,
              sweptQuote: 0n,
              sweptTokens: 0n,
              sweptAt: 0n,
              exists: true,
            },
          });
        } else {
          const curve = fixtures.find((item) => item.curve.toLowerCase() === call.to.toLowerCase());
          if (curve) {
            const decoded = decodeFunctionData({ abi: curveAbi, data: call.data });
            result = encodeFunctionResult({
              abi: curveAbi,
              functionName: decoded.functionName,
              result: decoded.functionName === "token" ? curve.token : zeroAddress,
            });
          } else {
            const fixture = fixtures.find(
              (item) => item.token.toLowerCase() === call.to.toLowerCase(),
            )!;
            const getter = decodeFunctionData({ abi: tokenAbi, data: call.data })
              .functionName as Getter;
            const socials = {
              twitter: "t",
              telegram: "g",
              discord: "d",
              website: "https://127.0.0.1/",
              farcaster: "f",
            };
            const values: Record<Getter, unknown> = {
              name: "e\u0301\u202e",
              symbol: "MOCK",
              logo: "ipfs://untrusted",
              description: "",
              socials: Object.values(socials),
              getTokenInfo: [fixture.deployer, "ipfs://untrusted", "", socials],
              deployer: fixture.deployer,
              curve: fixture.curve,
              launchFactory: ponsV2Deployment.factory,
            };
            result = encoded(getter, values[getter]);
          }
        }
      }
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }));
  });
}
function rpcError(request: Request, code: number) {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id: request.id,
      error: { code, message: "private-rpc-key-secret", data: "private-revert" },
    }),
  );
}

describe("bounded read-only metadata proof", () => {
  it("reverifies three exact reviewed records, compares coherent snapshots, and never promotes candidate ABI", async () => {
    const fetchFn = transport();
    const rpc = createMetadataRpc("https://rpc.invalid/private-key", fetchFn);
    const originalAbiIdentity = ponsV2AbiFragmentPayload;
    const report = await runMetadataProof(rpc);
    expect(report.successfullyProcessed).toBe(3);
    expect(
      report.samples.every(
        (sample) => sample.sourceStatus === "canonical_launch_reverified_metadata_independent",
      ),
    ).toBe(true);
    expect(report.samples[0].snapshots[0].consistency).toEqual([
      "logo:equal",
      "description:equal",
      "socials:equal",
    ]);
    for (const sample of report.samples) {
      for (const snapshot of sample.snapshots) {
        expect(snapshot.getters.map((item) => item.getter)).toEqual(
          Object.keys(metadataCandidates),
        );
        expect(new Set(snapshot.getters.map((item) => item.getter)).size).toBe(
          snapshot.getters.length,
        );
        expect(
          snapshot.getters.every(
            (item) => item.status === "observed_live_candidate_shape" && item.decoded && !item.code,
          ),
        ).toBe(true);
      }
    }
    expect(report.liveRecommendation).toBe("NO-GO");
    expect(report.runtimeComparison).toBe(
      "different_observed_bytes_requires_implementation_or_immutable_reference_review",
    );
    expect(report.runtimeDifferences).toHaveLength(2);
    expect(report.runtimeDifferences.map((item) => item.rightRuntimeHash)).toEqual(
      metadataSampleAnchors.slice(1).map((anchor) => anchor.observedTokenRuntimeHash),
    );
    expect(report.samples.every((sample) => sample.immutability === "inconclusive")).toBe(true);
    expect(ponsV2AbiFragmentPayload).toBe(originalAbiIdentity);
    expect(rpc.metrics.logicalOperations).toBe(rpc.metrics.physicalAttempts);
    expect(rpc.metrics.responseBytes).toBeGreaterThan(0);
    expect(fetchFn.mock.calls.every(([url]) => url === "https://rpc.invalid/private-key")).toBe(
      true,
    );
    const output = formatMetadataReport(report);
    expect(output).not.toContain("private-key");
    expect(output).not.toContain("\u202e");
    expect(output).toContain("\\u202e");
  });
  it.each([0, 3])(
    "preserves partial name/symbol observations with getTokenInfo failure %i",
    async (code) => {
      const fetchFn = transport((request) => {
        if (request.method === "eth_call") {
          const call = request.params[0] as { to: string; data: Hex };
          if (
            fixtures.some((item) => item.token.toLowerCase() === call.to.toLowerCase()) &&
            decodeFunctionData({ abi: tokenAbi, data: call.data }).functionName === "getTokenInfo"
          )
            return code ? rpcError(request, code) : "0x";
        }
      });
      const report = await runMetadataProof(createMetadataRpc("https://rpc.invalid", fetchFn));
      const snapshot = report.samples[0].snapshots[0];
      expect(snapshot.getters.find((item) => item.getter === "name")?.decoded).toBeDefined();
      expect(snapshot.getters.find((item) => item.getter === "getTokenInfo")?.code).toBe(
        code ? "GETTER_REVERTED" : "GETTER_ZERO_DATA",
      );
      expect(report.samples[0].sourceStatus).toBe(
        "canonical_launch_reverified_metadata_independent",
      );
      expect(report.executionStatus).toBe("succeeded");
      expect(report.sourceOrCanonicalityFailures).toBe(0);
      expect(report.completeCandidateInterfaceObservations).toBe(0);
      expect(report.metadataFailures).toBe(6);
      for (const [index, sample] of report.samples.entries()) {
        expect(sample.token).toBe(fixtures[index].token);
        for (const observation of sample.snapshots) {
          expect(observation.canonicality).toBe("header_verified_before_and_after");
          expect(observation.getters.map((item) => item.getter)).toEqual(
            Object.keys(metadataCandidates),
          );
          expect(new Set(observation.getters.map((item) => item.getter)).size).toBe(
            observation.getters.length,
          );
          const failed = observation.getters.filter((item) => item.getter === "getTokenInfo");
          expect(failed).toHaveLength(1);
          expect(failed[0]).toEqual({
            getter: "getTokenInfo",
            status: "failed_or_unavailable",
            code: code ? "GETTER_REVERTED" : "GETTER_ZERO_DATA",
          });
          expect(observation.getters.filter((item) => item.decoded)).toHaveLength(8);
        }
      }
      expect(formatMetadataReport(report)).not.toContain("private-revert");
    },
  );
  it("rejects wrong chain before source reads", async () => {
    const fetchFn = transport(() => "0x1");
    expect((await runMetadataProof(createMetadataRpc("https://rpc.invalid", fetchFn))).code).toBe(
      "CHAIN_ID_MISMATCH",
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it("fails closed on factory runtime mismatch", async () => {
    const report = await runMetadataProof(
      createMetadataRpc(
        "https://rpc.invalid",
        transport((request) => (request.method === "eth_getCode" ? "0x6001" : undefined)),
      ),
    );
    expect(report.samples[0].code).toBe("DEPLOYMENT_CODE_MISMATCH");
    expect(report.samples[0].snapshots).toHaveLength(0);
  });
  it.each([
    ["lowercase", "lowercase"],
    ["uppercase", "lowercase"],
    ["lowercase", "checksum"],
    ["mixed", "checksum"],
  ] as const)(
    "accepts %s hash digits and %s emitters with normalized provenance",
    async (hashCase, emitterCase) => {
      const fetchFn = transport((request) => {
        if (request.method !== "eth_getLogs") return;
        const filter = request.params[0] as { fromBlock: string };
        const fixture = fixtures.find(
          (item) => toHex(item.anchor.blockNumber) === filter.fromBlock,
        )!;
        const log = launchLog(fixture);
        return [
          {
            ...log,
            blockHash:
              hashCase === "uppercase"
                ? `0x${log.blockHash.slice(2).toUpperCase()}`
                : hashCase === "mixed"
                  ? log.blockHash.replace(/[a-f]/g, (digit, offset: number) =>
                      offset % 2 ? digit.toUpperCase() : digit,
                    )
                  : log.blockHash,
            address: emitterCase === "checksum" ? ponsV2Deployment.factory : log.address,
            topics: [`0x${log.topics[0]!.slice(2).toUpperCase()}`, ...log.topics.slice(1)],
            transactionHash:
              hashCase === "mixed"
                ? log.transactionHash.replace(/[a-f]/g, (digit, offset: number) =>
                    offset % 2 ? digit.toUpperCase() : digit,
                  )
                : `0x${log.transactionHash.slice(2).toUpperCase()}`,
          },
        ];
      });
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
        [],
        fetchFn,
      );
      expect(result.exitCode).toBe(0);
      const report = JSON.parse(result.output);
      expect(report).toMatchObject({
        executionStatus: "succeeded",
        liveRecommendation: "NO-GO",
        successfullyProcessed: 3,
      });
      for (const [index, sample] of report.samples.entries()) {
        expect(sample).toMatchObject({
          transactionHash: fixtures[index].anchor.transactionHash,
          launchBlockHash: fixtures[index].anchor.blockHash,
          anchor: {
            blockNumber: fixtures[index].anchor.blockNumber.toString(),
            logIndex: fixtures[index].anchor.logIndex,
          },
        });
        expect(sample.snapshots[0].blockHash).toBe(fixtures[index].anchor.blockHash);
      }
    },
  );
  it.each([
    ["blockHash", `0x${"f".repeat(64)}`, "RPC_PROVENANCE_INVALID"],
    ["address", fixtures[0].token, "RPC_PROVENANCE_INVALID"],
    ["blockHash", null, "RPC_PROVENANCE_INVALID"],
    ["blockHash", 123, "RPC_PROVENANCE_INVALID"],
    ["blockHash", `0x${"g".repeat(64)}`, "RPC_PROVENANCE_INVALID"],
    ["blockHash", `0x${"a".repeat(63)}`, "RPC_PROVENANCE_INVALID"],
    ["blockHash", `0x${"a".repeat(65)}`, "RPC_PROVENANCE_INVALID"],
    ["address", null, "RPC_PROVENANCE_INVALID"],
    ["address", 123, "RPC_PROVENANCE_INVALID"],
    ["address", `0x${"g".repeat(40)}`, "RPC_PROVENANCE_INVALID"],
    ["address", `0x${"a".repeat(39)}`, "RPC_PROVENANCE_INVALID"],
    ["address", `0x${"a".repeat(41)}`, "RPC_PROVENANCE_INVALID"],
    ["transactionHash", `0x${"f".repeat(64)}`, "RPC_PROVENANCE_INVALID"],
    ["transactionHash", `0x${"a".repeat(63)}`, "RPC_PROVENANCE_INVALID"],
    ["transactionHash", undefined, "RPC_PROVENANCE_INVALID"],
    ["transactionHash", `0x${"g".repeat(64)}`, "RPC_PROVENANCE_INVALID"],
    ["logIndex", "0x9", "RPC_PROVENANCE_INVALID"],
    ["logIndex", null, "RPC_PROVENANCE_INVALID"],
    ["blockNumber", "0x1", "RPC_PROVENANCE_INVALID"],
    ["blockNumber", "0x00", "RPC_PROVENANCE_INVALID"],
    ["removed", true, "RPC_PROVENANCE_INVALID"],
  ] as const)(
    "rejects malformed or conflicting %s %j without source reads",
    async (field, value, code) => {
      const fetchFn = transport((request) => {
        if (request.method !== "eth_getLogs") return;
        const filter = request.params[0] as { fromBlock: string };
        const fixture = fixtures.find(
          (item) => toHex(item.anchor.blockNumber) === filter.fromBlock,
        )!;
        return [{ ...launchLog(fixture), [field]: value }];
      });
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
        [],
        fetchFn,
      );
      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.output);
      expectDiagnosticContext(report);
      expect(report).toMatchObject({
        executionStatus: "failed",
        executionCode: code,
        stage: "rpc",
        liveRecommendation: "BLOCKED",
        successfullyProcessed: 0,
      });
      expect(
        report.samples.every(
          (sample: { code: string; snapshots: unknown[] }) =>
            sample.code === code && sample.snapshots.length === 0,
        ),
      ).toBe(true);
      const methods = fetchFn.mock.calls.map(
        ([, init]) => (JSON.parse(String(init?.body)) as Request).method,
      );
      expect(methods).not.toContain("eth_call");
      expect(methods).not.toContain("eth_getCode");
    },
  );
  it.each([
    ["different signature", [`0x${"f".repeat(64)}`, ...launchLog(fixtures[0]).topics.slice(1)]],
    ["missing signature", [null, ...launchLog(fixtures[0]).topics.slice(1)]],
    ["malformed signature", ["0x00", ...launchLog(fixtures[0]).topics.slice(1)]],
    ["nonhex signature", [`0x${"g".repeat(64)}`, ...launchLog(fixtures[0]).topics.slice(1)]],
    ["missing topics", undefined],
    ["too few topics", launchLog(fixtures[0]).topics.slice(0, 3)],
    ["too many topics", [...launchLog(fixtures[0]).topics, blockHash]],
  ])("rejects %s before adapter verification or metadata reads", async (_case, topics) => {
    const verify = vi.spyOn(chain, "verifyPonsV2Launch");
    try {
      const fetchFn = transport((request) => {
        if (request.method !== "eth_getLogs") return;
        const filter = request.params[0] as { fromBlock: string };
        const fixture = fixtures.find(
          (item) => toHex(item.anchor.blockNumber) === filter.fromBlock,
        )!;
        return [{ ...launchLog(fixture), topics }];
      });
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid/private-key" },
        [],
        fetchFn,
      );
      const report = JSON.parse(result.output);
      expect(result.exitCode).toBe(1);
      expectDiagnosticContext(report);
      expect(report).toMatchObject({
        executionStatus: "failed",
        executionCode: "RPC_PROVENANCE_INVALID",
        stage: "rpc",
        retryable: false,
        liveRecommendation: "BLOCKED",
        successfullyProcessed: 0,
      });
      for (const sample of report.samples) {
        expect(sample.sourceStatus).toBe("blocked");
        expect(sample.token).toBeUndefined();
        expect(sample.transactionHash).toBeUndefined();
        expect(sample.snapshots).toEqual([]);
      }
      expect(verify).not.toHaveBeenCalled();
      const methods = fetchFn.mock.calls.map(
        ([, init]) => (JSON.parse(String(init?.body)) as Request).method,
      );
      expect(methods).not.toContain("eth_call");
      expect(methods).not.toContain("eth_getCode");
      expect(result.output).not.toContain("private-key");
      expectRuntimeUnavailable(report);
    } finally {
      verify.mockRestore();
    }
  });
  it("compares equal runtimes only with the complete canonical reviewed population", async () => {
    // Explicitly simulated identical runtime pins; never change the reviewed file.
    const anchors = metadataSampleAnchors as unknown as { observedTokenRuntimeHash: Hex }[];
    const original = anchors.map((anchor) => anchor.observedTokenRuntimeHash);
    anchors.forEach((anchor) => {
      anchor.observedTokenRuntimeHash = original[0];
    });
    try {
      const report = await runMetadataProof(
        createMetadataRpc(
          "https://rpc.invalid",
          transport((request) => {
            if (
              request.method === "eth_getCode" &&
              fixtures.some(
                (fixture) =>
                  fixture.token.toLowerCase() === String(request.params[0]).toLowerCase(),
              )
            )
              return "0x600100";
          }),
        ),
      );
      expect(report.executionStatus).toBe("succeeded");
      expect(report.successfullyProcessed).toBe(3);
      expect(report.runtimeComparison).toBe("equal_observed_bytes_semantics_unreviewed");
      expect(report.relationshipMaskedRuntimeComparison).toBe(
        "equal_after_masking_only_verified_relationship_push32_words_not_source_equivalence",
      );
      expect(report.runtimeDifferences).toHaveLength(2);
      expect(report.runtimeDifferences.every((item) => item.differingBytes === 0)).toBe(true);
      expect(report.liveRecommendation).toBe("NO-GO");
    } finally {
      anchors.forEach((anchor, index) => {
        anchor.observedTokenRuntimeHash = original[index];
      });
    }
  });
  it.each([1, 2])(
    "does not compare an incomplete population of %i canonical samples",
    async (count) => {
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
        [],
        transport((request) => {
          if (
            request.method === "eth_getLogs" &&
            metadataSampleAnchors
              .slice(count)
              .some(
                (anchor) =>
                  toHex(anchor.blockNumber) ===
                  (request.params[0] as { fromBlock: string }).fromBlock,
              )
          )
            return [];
        }),
      );
      const report = JSON.parse(result.output);
      expect(result.exitCode).toBe(1);
      expect(report.successfullyProcessed).toBe(count);
      expect(report.executionStatus).toBe("failed");
      expect(report.liveRecommendation).toBe("BLOCKED");
      expectRuntimeUnavailable(report);
    },
  );
  it.each([undefined, "0x00"])(
    "does not claim masked equality with a missing/invalid masked hash %s",
    async (hash) => {
      const inspect = metadataRuntime.inspectRuntime;
      const spy = vi
        .spyOn(metadataRuntime, "inspectRuntime")
        .mockImplementationOnce((code, relationships) => ({
          ...inspect(code, relationships),
          relationshipMaskedHash: hash as Hex,
        }));
      try {
        const report = await runMetadataProof(
          createMetadataRpc("https://rpc.invalid", transport()),
        );
        expect(report.executionStatus).toBe("succeeded");
        expect(report.runtimeComparison).toBe(
          "different_observed_bytes_requires_implementation_or_immutable_reference_review",
        );
        expect(report.relationshipMaskedRuntimeComparison).toBe("unavailable");
        expect(report.runtimeDifferences).toEqual([]);
      } finally {
        spy.mockRestore();
      }
    },
  );
  it("excludes malformed runtime analysis from cross-token comparisons", async () => {
    const inspect = metadataRuntime.inspectRuntime;
    const spy = vi
      .spyOn(metadataRuntime, "inspectRuntime")
      .mockImplementationOnce((code, relationships) => ({
        ...inspect(code, relationships),
        originalRuntimeHash: "0x00",
        relationshipPush32References: [{ field: "deployer", byteOffset: 1 }],
      }));
    try {
      const report = await runMetadataProof(createMetadataRpc("https://rpc.invalid", transport()));
      expect(report.samples[0].snapshots[0].tokenRuntimeHash).toBe(
        metadataSampleAnchors[0].observedTokenRuntimeHash,
      );
      expectRuntimeUnavailable(report);
    } finally {
      spy.mockRestore();
    }
  });
  it.each([null, { number: "0x1", hash: blockHash }, { number: toHex(69_999_980), hash: "0x00" }])(
    "attributes malformed or conflicting provider headers %j to RPC provenance",
    async (header) => {
      const fetchFn = transport((request) =>
        request.method === "eth_getBlockByNumber" ? header : undefined,
      );
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
        [],
        fetchFn,
      );
      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.output);
      expectDiagnosticContext(report);
      expect(report).toMatchObject({
        executionStatus: "failed",
        executionCode: "RPC_PROVENANCE_INVALID",
        stage: "rpc",
        liveRecommendation: "BLOCKED",
        sampleContext: { startedSamples: 0 },
      });
      expect(fetchFn.mock.calls).toHaveLength(3);
    },
  );
  it("distinguishes malformed log-list responses from unavailable reviewed samples", async () => {
    for (const logs of [null, []]) {
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
        [],
        transport((request) => (request.method === "eth_getLogs" ? logs : undefined)),
      );
      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.output);
      expectDiagnosticContext(report);
      expect(report).toMatchObject({
        executionStatus: "failed",
        liveRecommendation: "BLOCKED",
        executionCode: logs === null ? "RPC_PROVENANCE_INVALID" : "REVIEWED_SAMPLE_UNAVAILABLE",
        stage: logs === null ? "rpc" : "metadata_proof",
      });
      expect(
        report.samples.every((sample: { snapshots: unknown[] }) => sample.snapshots.length === 0),
      ).toBe(true);
    }
  });
  it("rejects an invalid expected comparison anchor without blaming provider provenance", async () => {
    const report = await runMetadataProof(createMetadataRpc("https://rpc.invalid", transport()), {
      blockNumber: 68_000_000n,
      blockHash: "0x00",
    });
    expectDiagnosticContext(report);
    expect(report).toMatchObject({
      executionCode: "CANONICAL_ANCHOR_INVALID",
      stage: "metadata_proof",
      executionStatus: "failed",
      liveRecommendation: "BLOCKED",
      sampleContext: { startedSamples: 0 },
    });
    expect(report.metrics.logicalMethods.eth_getBlockByNumber).toBeUndefined();
  });
  it("rejects a malformed reviewed transaction anchor before requesting its log", async () => {
    const anchor = metadataSampleAnchors[0] as unknown as { transactionHash: string };
    const original = anchor.transactionHash;
    anchor.transactionHash = "0x00";
    try {
      const fetchFn = transport();
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
        [],
        fetchFn,
      );
      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.output);
      expectDiagnosticContext(report);
      expect(report).toMatchObject({
        executionStatus: "failed",
        executionCode: "CANONICAL_ANCHOR_INVALID",
        stage: "metadata_proof",
        liveRecommendation: "BLOCKED",
      });
      expect(report.samples[0].snapshots).toHaveLength(0);
      expect(
        fetchFn.mock.calls.some(([, init]) => {
          const request = JSON.parse(String(init?.body)) as Request;
          return (
            request.method === "eth_getLogs" &&
            (request.params[0] as { fromBlock: string }).fromBlock ===
              toHex(metadataSampleAnchors[0].blockNumber)
          );
        }),
      ).toBe(false);
    } finally {
      anchor.transactionHash = original;
    }
  });
  it("fails the pinned historical hash", async () => {
    const report = await runMetadataProof(
      createMetadataRpc(
        "https://rpc.invalid",
        transport((request) =>
          request.method === "eth_getBlockByNumber"
            ? { number: request.params[0], hash: `0x${"f".repeat(64)}` }
            : undefined,
        ),
      ),
    );
    expect(report.samples[0].code).toBe("CANONICALITY_MISMATCH");
  });
  it.each(["historical", "later"])(
    "retains partial getter observations but rejects a changed %s closing header",
    async (observation) => {
      let historicalHeaders = 0;
      const report = await runMetadataProof(
        createMetadataRpc(
          "https://rpc.invalid",
          transport((request) => {
            if (
              request.method === "eth_getBlockByNumber" &&
              request.params[0] ===
                toHex(
                  observation === "historical" ? metadataSampleAnchors[0].blockNumber : 69_999_980n,
                ) &&
              ++historicalHeaders === (observation === "historical" ? 4 : 3)
            )
              return { number: request.params[0], hash: `0x${"f".repeat(64)}` };
          }),
        ),
      );
      const snapshot = report.samples[0].snapshots[observation === "historical" ? 0 : 1];
      expect(snapshot.canonicality).toBe("CANONICALITY_MISMATCH");
      expect(snapshot.getters).toHaveLength(9);
      expect(snapshot.tokenRuntimeHash).toBe(metadataSampleAnchors[0].observedTokenRuntimeHash);
      expectRuntimeUnavailable(report);
    },
  );
  it.each(["normalized undefined", "literal empty hex", "oversized hex"])(
    "rejects token snapshot code %s with its stable contract-state classification",
    async (kind) => {
      const comparisonBlock = toHex(69_999_980);
      const expectedCode = kind === "oversized hex" ? "RETURN_TOO_LARGE" : "CONTRACT_CODE_MISSING";
      const fetchFn = transport((request) => {
        if (
          request.method === "eth_getCode" &&
          request.params[1] === comparisonBlock &&
          fixtures.some(
            (fixture) => fixture.token.toLowerCase() === String(request.params[0]).toLowerCase(),
          )
        )
          return kind === "oversized hex" ? `0x${"00".repeat(32_769)}` : "0x";
      });
      const rpc = createMetadataRpc("https://rpc.invalid/private-key", fetchFn);
      const getCode = rpc.client.getCode.bind(rpc.client);
      const codeSpy = vi.spyOn(rpc.client, "getCode").mockImplementation((args) => {
        if (
          kind === "literal empty hex" &&
          args.blockNumber === 69_999_980n &&
          fixtures.some((fixture) => fixture.token === args.address)
        )
          return Promise.resolve("0x");
        return getCode(args);
      });
      const createSpy = vi.spyOn(metadataRpc, "createMetadataRpc").mockReturnValueOnce(rpc);
      try {
        const result = await metadataProofMain(
          { ROBINHOOD_RPC_URL: "https://rpc.invalid/private-key" },
          [],
          fetchFn,
        );
        const report = JSON.parse(result.output);
        expect(result.exitCode).toBe(1);
        expectDiagnosticContext(report);
        expect(report).toMatchObject({
          executionStatus: "failed",
          executionCode: expectedCode,
          stage: "metadata_proof",
          retryable: false,
          liveRecommendation: "BLOCKED",
          successfullyProcessed: 0,
        });
        expectRuntimeUnavailable(report);
        for (const [index, sample] of report.samples.entries()) {
          expect(sample.sourceStatus).toBe("canonical_launch_reverified_metadata_independent");
          expect(sample.snapshots[0].canonicality).toBe("header_verified_before_and_after");
          expect(sample.snapshots[0].tokenRuntimeHash).toBe(
            metadataSampleAnchors[index].observedTokenRuntimeHash,
          );
          expect(sample.snapshots[0].getters).toHaveLength(9);
          expect(sample.snapshots[1]).toMatchObject({ canonicality: expectedCode, getters: [] });
          expect(sample.snapshots[1].tokenRuntimeHash).toBeUndefined();
          expect(sample.snapshots[1].runtimeAnalysis).toBeUndefined();
        }
        const tokenComparisonCalls = codeSpy.mock.calls.flatMap(([args], index) =>
          args.blockNumber === 69_999_980n &&
          fixtures.some((fixture) => fixture.token === args.address)
            ? [codeSpy.mock.results[index].value]
            : [],
        );
        expect(tokenComparisonCalls).toHaveLength(3);
        if (kind !== "oversized hex")
          expect(await Promise.all(tokenComparisonCalls)).toEqual(
            Array(3).fill(kind === "normalized undefined" ? undefined : "0x"),
          );
        expect(
          fetchFn.mock.calls.some(([, init]) => {
            const request = JSON.parse(String(init?.body)) as Request;
            return (
              request.method === "eth_call" &&
              request.params[1] === comparisonBlock &&
              fixtures.some(
                (fixture) =>
                  fixture.token.toLowerCase() ===
                  (request.params[0] as { to: string }).to.toLowerCase(),
              )
            );
          }),
        ).toBe(false);
        expect(result.output).not.toContain("private-key");
      } finally {
        createSpy.mockRestore();
        codeSpy.mockRestore();
      }
    },
  );
  it("makes a token runtime change a visible implementation blocker", async () => {
    const report = await runMetadataProof(
      createMetadataRpc(
        "https://rpc.invalid",
        transport((request) => {
          if (
            request.method === "eth_getCode" &&
            request.params[1] === toHex(69_999_980) &&
            fixtures.some(
              (fixture) => fixture.token.toLowerCase() === String(request.params[0]).toLowerCase(),
            )
          )
            return "0x61ffff00";
        }),
      ),
    );
    expect(report.samples[0].code).toBe("TOKEN_RUNTIME_OBSERVATION_MISMATCH");
    expect(report.samples[0].immutability).toBe("unsupported_implementation");
    expect(report.liveRecommendation).toBe("BLOCKED");
    expectRuntimeUnavailable(report);
  });
  it("replays a pinned comparison block and rejects unconfirmed comparison state", async () => {
    const anchor = { blockNumber: 68_000_000n, blockHash };
    const report = await runMetadataProof(
      createMetadataRpc("https://rpc.invalid", transport()),
      anchor,
    );
    expect(report.samples[0].snapshots[1].blockNumber).toBe("68000000");
    expect(
      (
        await runMetadataProof(createMetadataRpc("https://rpc.invalid", transport()), {
          ...anchor,
          blockNumber: 70_000_000n,
        })
      ).code,
    ).toBe("RANGE_NOT_CONFIRMED");
  });
  it("reports getter disagreement without promoting interface support", async () => {
    const report = await runMetadataProof(
      createMetadataRpc(
        "https://rpc.invalid",
        transport((request) => {
          if (request.method !== "eth_call") return;
          const call = request.params[0] as { to: string; data: Hex };
          if (
            fixtures.some((fixture) => fixture.token.toLowerCase() === call.to.toLowerCase()) &&
            decodeFunctionData({ abi: tokenAbi, data: call.data }).functionName === "logo"
          )
            return encoded("logo", "different");
        }),
      ),
    );
    expect(report.samples[0].snapshots[0].consistency).toContain("logo:mismatch");
    expect(report.completeCandidateInterfaceObservations).toBe(0);
  });
  it.each(
    (["deployer", "launchFactory", "curve", "getTokenInfo"] as const).flatMap((getter) =>
      [zeroAddress, fixtures[0].token].map((invalidAddress) => [getter, invalidAddress] as const),
    ),
  )(
    "records only a failure and aborts on mismatched %s returning %s",
    async (getter, invalidAddress) => {
      const report = await runMetadataProof(
        createMetadataRpc(
          "https://rpc.invalid",
          transport((request) => {
            if (request.method !== "eth_call") return;
            const call = request.params[0] as { to: string; data: Hex };
            if (
              fixtures.some((item) => item.token.toLowerCase() === call.to.toLowerCase()) &&
              decodeFunctionData({ abi: tokenAbi, data: call.data }).functionName === getter
            )
              return encoded(
                getter,
                getter === "getTokenInfo"
                  ? [
                      invalidAddress,
                      "ipfs://untrusted",
                      "",
                      {
                        twitter: "t",
                        telegram: "g",
                        discord: "d",
                        website: "https://127.0.0.1/",
                        farcaster: "f",
                      },
                    ]
                  : invalidAddress,
              );
          }),
        ),
      );
      expect(report.samples[0].snapshots[0].canonicality).toBe("TOKEN_RELATIONSHIP_MISMATCH");
      expect(report.successfullyProcessed).toBe(0);
      expect(report.completeCandidateInterfaceObservations).toBe(0);
      expect(report.executionStatus).toBe("failed");
      expect(report.executionCode).toBe("TOKEN_RELATIONSHIP_MISMATCH");
      expect(report.interfaceEvidenceStatus).toBe("incomplete_required_observations");
      expect(report.liveRecommendation).toBe("BLOCKED");
      expect(report.sourceOrCanonicalityFailures).toBe(3);
      expect(report.metadataFailures).toBe(6);
      for (const [index, sample] of report.samples.entries()) {
        expect(sample.code).toBe("TOKEN_RELATIONSHIP_MISMATCH");
        expect(sample.sourceStatus).toBe("canonical_launch_reverified_metadata_independent");
        expect(sample.token).toBe(fixtures[index].token);
        expect(sample.curve).toBe(fixtures[index].curve);
        expect(sample.deployer).toBe(fixtures[index].deployer);
        for (const snapshot of sample.snapshots) {
          expect(snapshot.canonicality).toBe("TOKEN_RELATIONSHIP_MISMATCH");
          expect(snapshot.getters.map((item) => item.getter)).toEqual(
            Object.keys(metadataCandidates).slice(
              0,
              Object.keys(metadataCandidates).indexOf(getter) + 1,
            ),
          );
          expect(new Set(snapshot.getters.map((item) => item.getter)).size).toBe(
            snapshot.getters.length,
          );
          const mismatched = snapshot.getters.filter((item) => item.getter === getter);
          expect(mismatched).toEqual([
            { getter, status: "failed_or_unavailable", code: "TOKEN_RELATIONSHIP_MISMATCH" },
          ]);
          expect(snapshot.getters.filter((item) => item.decoded)).toHaveLength(
            snapshot.getters.length - 1,
          );
        }
      }
    },
  );
  it("records one failed getter before retaining a terminal partial snapshot", async () => {
    const fetchFn = transport((request) => {
      if (request.method !== "eth_call") return;
      const call = request.params[0] as { to: string; data: Hex };
      if (
        fixtures.some((item) => item.token.toLowerCase() === call.to.toLowerCase()) &&
        decodeFunctionData({ abi: tokenAbi, data: call.data }).functionName === "symbol"
      )
        return new Response("x".repeat(metadataLimits.maxResponseBytes + 1));
    });
    const report = await runMetadataProof(createMetadataRpc("https://rpc.invalid", fetchFn));
    expect(report.executionStatus).toBe("failed");
    expect(report.executionCode).toBe("RPC_RESPONSE_TOO_LARGE");
    expect(report.samples).toHaveLength(1);
    expect(report.samples[0].snapshots).toHaveLength(1);
    const snapshot = report.samples[0].snapshots[0];
    expect(snapshot.canonicality).toBe("RPC_RESPONSE_TOO_LARGE");
    expect(snapshot.getters.map((item) => item.getter)).toEqual(["name", "symbol"]);
    expect(snapshot.getters[0]).toMatchObject({
      getter: "name",
      status: "observed_live_candidate_shape",
    });
    expect(snapshot.getters[1]).toEqual({
      getter: "symbol",
      status: "failed_or_unavailable",
      code: "RPC_RESPONSE_TOO_LARGE",
    });
    expect(report.metadataFailures).toBe(1);
    expect(snapshot.tokenRuntimeHash).toBe(metadataSampleAnchors[0].observedTokenRuntimeHash);
    expectRuntimeUnavailable(report);
  });
  it("reports unavailable historical state separately from ABI failures, never substitutes latest", async () => {
    const fetchFn = transport((request) =>
      request.method === "eth_getCode" ? rpcError(request, -32000) : undefined,
    );
    const report = await runMetadataProof(createMetadataRpc("https://rpc.invalid", fetchFn));
    expect(report.samples[0].code).toBe("RPC_JSONRPC_DETERMINISTIC");
    expect(report.archiveSupport).toBe("unavailable_or_inconclusive_no_latest_substitution");
    expect(fetchFn.mock.calls.some(([, init]) => String(init?.body).includes('"latest"'))).toBe(
      false,
    );
  });
  it("classifies an explicit archive-state denial without leaking the provider message", async () => {
    const fetchFn = transport((request) =>
      request.method === "eth_getCode"
        ? new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: request.id,
              error: { code: -32000, message: "historical state unavailable: private-rpc-key" },
            }),
          )
        : undefined,
    );
    const report = await runMetadataProof(
      createMetadataRpc("https://rpc.invalid/private-key", fetchFn),
    );
    expect(report.samples[0].code).toBe("ARCHIVE_STATE_UNAVAILABLE");
    expect(formatMetadataReport(report)).not.toContain("private-rpc-key");
    expect(formatMetadataReport(report)).not.toContain("rpc.invalid");
  });
  it("bounds diagnostic output", () => {
    const failed = formatMetadataReport({ huge: "x".repeat(1000) }, 128);
    expect(Buffer.byteLength(failed)).toBeLessThanOrEqual(128);
    expect(JSON.parse(failed)).toMatchObject({
      executionStatus: "failed",
      executionCode: "DIAGNOSTIC_LIMIT_EXCEEDED",
      outputStatus: "failed",
      liveRecommendation: "NO-GO",
    });
    expect(formatMetadataReport({ value: "x".repeat(1000), rawHash: blockHash }, 256)).toContain(
      "omittedForOutputBound",
    );
  });
  it("marks value omission explicitly while preserving hashes and provenance", () => {
    const output = formatMetadataReport(
      {
        executionStatus: "succeeded",
        value: "\u202e".repeat(4096),
        rawHash: blockHash,
        blockNumber: "67363698",
      },
      512,
    );
    expect(Buffer.byteLength(output)).toBeLessThanOrEqual(512);
    expect(JSON.parse(output)).toMatchObject({
      outputStatus: "decoded_values_omitted",
      value: { omittedForOutputBound: true },
      rawHash: blockHash,
      blockNumber: "67363698",
    });
  });
  it("returns CLI success for complete negative recommendations and expected getter findings", async () => {
    for (const fetchFn of [
      transport(),
      transport((request) =>
        request.method === "eth_call" &&
        (request.params[0] as { data: string }).data === "0x06fdde03"
          ? "0x"
          : undefined,
      ),
    ]) {
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid/private-key" },
        [],
        fetchFn,
      );
      expect(result.exitCode).toBe(0);
      expectDiagnosticContext(JSON.parse(result.output));
      expect(JSON.parse(result.output)).toMatchObject({
        stage: "metadata_proof",
        sampleContext: { startedSamples: 3 },
        rangeContext: { comparisonBlockNumber: "69999980", comparisonBlockHash: blockHash },
      });
      expect(JSON.parse(result.output)).toMatchObject({
        executionStatus: "succeeded",
        executionCode: "PROOF_COMPLETED",
        outputStatus: "complete",
        liveRecommendation: "NO-GO",
      });
    }
  });
  it.each(["source", "canonicality", "transport", "unexpected_return"])(
    "keeps CLI failures nonzero for %s",
    async (kind) => {
      const fetchFn = transport((request) => {
        if (kind === "source" && request.method === "eth_getCode") return "0x6001";
        if (kind === "canonicality" && request.method === "eth_getBlockByNumber")
          return { number: request.params[0], hash: `0x${"11".repeat(32)}` };
        if (kind === "transport" && request.method === "eth_chainId")
          return new Response("", { status: 400 });
        if (kind === "unexpected_return" && request.method === "eth_call") return "not hex";
      });
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
        [],
        fetchFn,
      );
      expect(result.exitCode).toBe(1);
      const diagnostic = JSON.parse(result.output);
      expectDiagnosticContext(diagnostic);
      expect(diagnostic).toMatchObject({
        executionStatus: "failed",
        liveRecommendation: "BLOCKED",
        stage: kind === "transport" || kind === "unexpected_return" ? "rpc" : "metadata_proof",
      });
      if (kind === "unexpected_return") {
        expect(diagnostic.executionCode).toBe("RETURN_HEX_INVALID");
        expect(diagnostic.completeCandidateInterfaceObservations).toBe(0);
      }
    },
  );
  it.each(
    (["token_getter", "factory_code", "snapshot_code"] as const).flatMap((target) =>
      ["provider-body-private-key", "0x0"].map((raw) => [target, raw] as const),
    ),
  )(
    "rejects malformed %s result %j as an RPC failure without decoding evidence",
    async (target, raw) => {
      const codeReads = new Map<string, number>();
      const fetchFn = transport((request) => {
        if (request.method === "eth_getCode") {
          const address = String(request.params[0]).toLowerCase();
          if (target === "factory_code" && address === ponsV2Deployment.factory.toLowerCase())
            return raw;
          if (
            target === "snapshot_code" &&
            fixtures.some((item) => item.token.toLowerCase() === address)
          ) {
            const count = (codeReads.get(address) ?? 0) + 1;
            codeReads.set(address, count);
            // Odd reads verify canonical launches; even reads are metadata snapshots.
            if (count % 2 === 0) return raw;
          }
        }
        if (target === "token_getter" && request.method === "eth_call") {
          const call = request.params[0] as { to: string; data: Hex };
          if (
            fixtures.some((item) => item.token.toLowerCase() === call.to.toLowerCase()) &&
            decodeFunctionData({ abi: tokenAbi, data: call.data }).functionName === "name"
          )
            return raw;
        }
      });
      const context = createMetadataDiagnosticContext();
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid/private-key" },
        [],
        fetchFn,
        context,
      );
      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.output);
      expectDiagnosticContext(report);
      expect(report).toMatchObject({
        runId: context.runId,
        executionStatus: "failed",
        executionCode: "RETURN_HEX_INVALID",
        stage: "rpc",
        liveRecommendation: "BLOCKED",
        completeCandidateInterfaceObservations: 0,
      });
      expect(result.output).not.toContain("private-key");
      expect(result.output).not.toContain("provider-body");
      for (const sample of report.samples) {
        if (target === "factory_code") expect(sample.snapshots).toHaveLength(0);
        else {
          expect(sample.sourceStatus).toBe("canonical_launch_reverified_metadata_independent");
          expect(sample.snapshots).toHaveLength(2);
          for (const snapshot of sample.snapshots) {
            if (target === "token_getter") {
              expect(
                snapshot.getters.filter((item: { getter: string }) => item.getter === "name"),
              ).toEqual([
                { getter: "name", status: "failed_or_unavailable", code: "RETURN_HEX_INVALID" },
              ]);
              expect(
                snapshot.getters.filter((item: { decoded?: unknown }) => item.decoded),
              ).toHaveLength(8);
            } else {
              expect(snapshot.canonicality).toBe("RETURN_HEX_INVALID");
              expect(snapshot.getters).toHaveLength(0);
              expect(snapshot.tokenRuntimeHash).toBeUndefined();
            }
          }
        }
      }
    },
  );
  it("makes output compaction a nonzero CLI result even after complete observations", async () => {
    const large = "\u202e".repeat(1365); // 4,095 UTF-8 bytes, within each field cap.
    const fetchFn = transport((request) => {
      if (request.method !== "eth_call") return;
      const call = request.params[0] as { to: string; data: Hex };
      const fixture = fixtures.find((item) => item.token.toLowerCase() === call.to.toLowerCase());
      if (!fixture) return;
      const getter = decodeFunctionData({ abi: tokenAbi, data: call.data }).functionName as Getter;
      if (["name", "symbol", "logo", "description"].includes(getter)) return encoded(getter, large);
      if (getter === "getTokenInfo")
        return encoded(getter, [
          fixture.deployer,
          large,
          large,
          {
            twitter: "t",
            telegram: "g",
            discord: "d",
            website: "https://127.0.0.1/",
            farcaster: "f",
          },
        ]);
    });
    const result = await metadataProofMain(
      { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
      [],
      fetchFn,
    );
    expect(result.exitCode).toBe(1);
    expect(Buffer.byteLength(result.output)).toBeLessThanOrEqual(metadataLimits.maxOutputBytes);
    expect(JSON.parse(result.output)).toMatchObject({
      executionStatus: "failed",
      executionCode: "DIAGNOSTIC_LIMIT_EXCEEDED",
      stage: "output",
      outputStatus: "decoded_values_omitted",
      liveRecommendation: "BLOCKED",
      sampleContext: { startedSamples: 3 },
      completeCandidateInterfaceObservations: 3,
    });
    expectDiagnosticContext(JSON.parse(result.output));
  });
  it("does not infer archive availability from later-only metadata observations", async () => {
    const fetchFn = transport((request) => {
      if (request.method !== "eth_call" || request.params[1] === toHex(69_999_980)) return;
      const call = request.params[0] as { to: string };
      if (!fixtures.some((item) => item.token.toLowerCase() === call.to.toLowerCase())) return;
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: request.id,
          error: { code: -32000, message: "missing trie node" },
        }),
      );
    });
    const report = await runMetadataProof(createMetadataRpc("https://rpc.invalid", fetchFn));
    expect(report.archiveSupport).toBe("unavailable_or_inconclusive_no_latest_substitution");
    expect(report.executionStatus).toBe("failed");
    expect(report.executionCode).toBe("ARCHIVE_STATE_UNAVAILABLE");
    expect(report.samples[0].snapshots[1].getters.every((item) => item.decoded)).toBe(true);
  });
  it("does not mistake PUSH data for delegatecall and qualifies proxy analysis", () => {
    expect(inspectRuntime("0x60f400").delegatecallObserved).toBe(false);
    expect(inspectRuntime("0xf4").delegatecallObserved).toBe(true);
    expect(
      inspectRuntime(
        "0x363d3d373d3d3d363d7311111111111111111111111111111111111111115af43d82803e903d91602b57fd5bf3",
      ).minimalProxyPattern,
    ).toBe(true);
    const code = `0x7f${fixtures[0].deployer.toLowerCase().slice(2).padStart(64, "0")}00` as Hex;
    expect(
      inspectRuntime(code, { deployer: fixtures[0].deployer }).relationshipPush32References,
    ).toEqual([{ field: "deployer", byteOffset: 1 }]);
  });
  it.each([
    [{}, [], "RPC_URL_MISSING", "rpc_configuration"],
    [{ ROBINHOOD_RPC_URL: "" }, [], "RPC_URL_MISSING", "rpc_configuration"],
    [{ ROBINHOOD_RPC_URL: "secret:private-key" }, [], "RPC_URL_INVALID", "rpc_configuration"],
    [
      { ROBINHOOD_RPC_URL: "https://user:private-key@" },
      [],
      "RPC_URL_INVALID",
      "rpc_configuration",
    ],
    [
      { ROBINHOOD_RPC_URL: "https://user:private-key@rpc.invalid/api-token?key=query-secret" },
      ["--scan", "argument-secret"],
      "CLI_ARGUMENTS_INVALID",
      "argument_validation",
    ],
  ] as const)(
    "includes invocation context for configuration failure %j %j",
    async (env, argv, code, stage) => {
      const fetchFn = transport();
      const result = await metadataProofMain(env, argv, fetchFn);
      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.output);
      expectDiagnosticContext(report);
      expect(report).toMatchObject({
        executionStatus: "failed",
        executionCode: code,
        code,
        stage,
        liveRecommendation: "BLOCKED",
        sampleContext: { maxSamples: 3, startedSamples: 0 },
        rangeContext: { comparisonBlockNumber: null, comparisonBlockHash: null },
      });
      expect(report.samples).toBeUndefined();
      expect(report.metrics).toBeUndefined();
      for (const secret of [
        "private-key",
        "api-token",
        "query-secret",
        "argument-secret",
        "rpc.invalid",
      ])
        expect(result.output).not.toContain(secret);
      expect(fetchFn).not.toHaveBeenCalled();
    },
  );
  it("creates a distinct valid run identity before validation for every invocation", async () => {
    const results = await Promise.all([metadataProofMain({}, []), metadataProofMain({}, [])]);
    const ids = results.map((result) => {
      const report = JSON.parse(result.output);
      expectDiagnosticContext(report);
      return report.runId;
    });
    expect(new Set(ids).size).toBe(2);
  });
  it("retains context for a sanitized provider failure without echoing credentials or provider text", async () => {
    const context = createMetadataDiagnosticContext();
    const result = await metadataProofMain(
      { ROBINHOOD_RPC_URL: "https://user:private-key@rpc.invalid/api-token?key=query-secret" },
      [],
      transport((request) => rpcError(request, -32000)),
      context,
    );
    expect(result.exitCode).toBe(1);
    const report = JSON.parse(result.output);
    expectDiagnosticContext(report);
    expect(report).toMatchObject({
      runId: context.runId,
      executionStatus: "failed",
      executionCode: "RPC_JSONRPC_DETERMINISTIC",
      stage: "rpc",
      liveRecommendation: "BLOCKED",
      sampleContext: { startedSamples: 0 },
      rangeContext: { comparisonBlockNumber: null, comparisonBlockHash: null },
    });
    for (const secret of [
      "private-key",
      "api-token",
      "query-secret",
      "private-revert",
      "rpc.invalid",
    ])
      expect(result.output).not.toContain(secret);
  });
  it("keeps the invocation identity when proof initialization unexpectedly throws", async () => {
    const context = createMetadataDiagnosticContext();
    const spy = vi
      .spyOn(metadataProof, "runMetadataProof")
      .mockRejectedValueOnce(new Error("private-key untrusted failure message"));
    try {
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
        [],
        transport(),
        context,
      );
      expect(spy).toHaveBeenCalledWith(expect.anything(), undefined, context);
      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.output);
      expectDiagnosticContext(report);
      expect(report).toMatchObject({
        runId: context.runId,
        executionCode: "PROOF_INTERNAL_FAILURE",
        stage: "metadata_proof",
        executionStatus: "failed",
        liveRecommendation: "BLOCKED",
      });
      expect(result.output).not.toContain("private-key");
      expect(result.output).not.toContain("untrusted failure message");
    } finally {
      spy.mockRestore();
    }
  });
  it("keeps full context and the same run ID when output formatting throws", async () => {
    const context = createMetadataDiagnosticContext();
    const spy = vi.spyOn(metadataProof, "formatMetadataReport").mockImplementationOnce(() => {
      throw new Error("private-key raw formatter error");
    });
    try {
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
        [],
        transport(),
        context,
      );
      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.output);
      expectDiagnosticContext(report);
      expect(report).toMatchObject({
        runId: context.runId,
        executionStatus: "failed",
        executionCode: "OUTPUT_FORMAT_FAILED",
        stage: "output",
        outputStatus: "failed",
        liveRecommendation: "BLOCKED",
        sampleContext: { startedSamples: 3 },
      });
      expect(result.output).not.toContain("private-key");
    } finally {
      spy.mockRestore();
    }
  });
  it("restores mandatory context when the formatter emits its minimal size-limit envelope", async () => {
    const context = createMetadataDiagnosticContext();
    const format = metadataProof.formatMetadataReport;
    const spy = vi
      .spyOn(metadataProof, "formatMetadataReport")
      .mockImplementationOnce((report, maxBytes) =>
        format({ ...report, huge: "x".repeat(metadataLimits.maxOutputBytes) }, maxBytes),
      );
    try {
      const result = await metadataProofMain(
        { ROBINHOOD_RPC_URL: "https://rpc.invalid" },
        [],
        transport(),
        context,
      );
      expect(result.exitCode).toBe(1);
      expect(Buffer.byteLength(result.output)).toBeLessThanOrEqual(metadataLimits.maxOutputBytes);
      const report = JSON.parse(result.output);
      expectDiagnosticContext(report);
      expect(report).toMatchObject({
        runId: context.runId,
        executionCode: "DIAGNOSTIC_LIMIT_EXCEEDED",
        executionStatus: "failed",
        stage: "output",
        outputStatus: "failed",
        liveRecommendation: "BLOCKED",
      });
    } finally {
      spy.mockRestore();
    }
  });
  it("uses the same complete context for stdout failure diagnostics", () => {
    const context = createMetadataDiagnosticContext();
    const result = metadataCliFailure(context, "OUTPUT_WRITE_FAILED", "output");
    expect(result.exitCode).toBe(1);
    const report = JSON.parse(result.output);
    expectDiagnosticContext(report);
    expect(report).toMatchObject({
      runId: context.runId,
      executionStatus: "failed",
      executionCode: "OUTPUT_WRITE_FAILED",
      stage: "output",
      outputStatus: "failed",
      liveRecommendation: "BLOCKED",
    });
  });
});

describe("runtime comparison retains full evidence", () => {
  const word = (address: string) => `7f${address.toLowerCase().slice(2).padStart(64, "0")}`;
  it("reports exact changed data offsets while preserving original hashes", () => {
    const left = `0x${word(fixtures[0].deployer)}00` as Hex;
    const right = `0x${word(fixtures[1].deployer)}00` as Hex;
    const result = compareRuntime(left, { deployer: fixtures[0].deployer }, right, {
      deployer: fixtures[1].deployer,
    });
    expect(result).toMatchObject({
      leftRuntimeHash: keccak256(left),
      rightRuntimeHash: keccak256(right),
      differingBytes: 1,
      differingRegions: [
        {
          start: 32,
          endInclusive: 32,
          classification: "verified_relationship_push32_data:deployer",
        },
      ],
      equalAfterMatchedRelationshipMask: true,
      semanticEquivalence: "unproven_address_data_can_affect_behavior",
    });
  });
  it("retains opcode differences outside address words", () => {
    const left = `0x${word(fixtures[0].deployer)}00` as Hex;
    const right = `0x${word(fixtures[1].deployer)}55` as Hex;
    const result = compareRuntime(left, { deployer: fixtures[0].deployer }, right, {
      deployer: fixtures[1].deployer,
    });
    expect(result.equalAfterMatchedRelationshipMask).toBe(false);
    expect(result.differingRegions.at(-1)).toMatchObject({
      start: 33,
      classification: "unclassified_opcode_or_data_requires_review",
    });
  });
  it("does not treat swapped relationship fields as equivalent", () => {
    const left = `0x${word(fixtures[0].deployer)}${word(fixtures[0].curve)}00` as Hex;
    const right = `0x${word(fixtures[1].curve)}${word(fixtures[1].deployer)}00` as Hex;
    const a = { deployer: fixtures[0].deployer, curve: fixtures[0].curve };
    const b = { deployer: fixtures[1].deployer, curve: fixtures[1].curve };
    expect(inspectRuntime(left, a).relationshipMaskedHash).toBe(
      inspectRuntime(right, b).relationshipMaskedHash,
    );
    expect(compareRuntime(left, a, right, b).equalAfterMatchedRelationshipMask).toBe(false);
  });
  it("does not mask or discard a possible auxiliary trailer", () => {
    // Deliberately not validated CBOR: map-byte/length candidates cannot establish semantics.
    const left = `0x00a1${word(fixtures[0].deployer)}0022` as Hex;
    const right = `0x00a1${word(fixtures[1].deployer)}0022` as Hex;
    const result = compareRuntime(left, { deployer: fixtures[0].deployer }, right, {
      deployer: fixtures[1].deployer,
    });
    expect(result.leftPossibleAuxiliaryData?.byteOffset).toBe(1);
    expect(result.matchedRelationshipWords).toEqual([]);
    expect(result.equalAfterMatchedRelationshipMask).toBe(false);
    expect(result.differingRegions[0].classification).toContain("possible_auxiliary_data");
  });
  it("bounds returned regions and rejects malformed/oversized runtime bytes", () => {
    const result = compareRuntime(`0x${"0000".repeat(100)}`, {}, `0x${"0100".repeat(100)}`, {});
    expect(result).toMatchObject({
      differingBytes: 100,
      totalDifferingRegions: 100,
      regionsTruncated: true,
    });
    expect(result.differingRegions).toHaveLength(64);
    expect(() => inspectRuntime("0x0")).toThrow("RETURN_HEX_INVALID");
    expect(() => inspectRuntime(`0x${"00".repeat(32769)}`)).toThrow("RETURN_TOO_LARGE");
  });
});

describe("transport resource admission", () => {
  it.each([
    "RUN_DEADLINE_EXCEEDED",
    "RPC_ATTEMPT_LIMIT_EXCEEDED",
    "RPC_OPERATION_LIMIT_EXCEEDED",
  ] as const)(
    "reports real admission rejection %s at RPC stage with complete CLI context",
    async (code) => {
      const fetchFn = transport();
      let now = 0;
      const context = createMetadataDiagnosticContext();
      const rpc = createMetadataRpc(
        "https://rpc.invalid/private-key",
        fetchFn,
        {
          ...metadataLimits,
          ...(code === "RPC_ATTEMPT_LIMIT_EXCEEDED" ? { maxAttempts: 0 } : {}),
          ...(code === "RPC_OPERATION_LIMIT_EXCEEDED" ? { maxLogicalOperations: 0 } : {}),
        },
        () => now,
      );
      if (code === "RUN_DEADLINE_EXCEEDED") now = metadataLimits.maxRuntimeMs;
      const spy = vi.spyOn(metadataRpc, "createMetadataRpc").mockReturnValueOnce(rpc);
      try {
        const result = await metadataProofMain(
          { ROBINHOOD_RPC_URL: "https://rpc.invalid/private-key" },
          [],
          fetchFn,
          context,
        );
        expect(result.exitCode).toBe(1);
        const report = JSON.parse(result.output);
        expectDiagnosticContext(report);
        expect(report).toMatchObject({
          runId: context.runId,
          executionStatus: "failed",
          executionCode: code,
          stage: "rpc",
          retryable: false,
          liveRecommendation: "BLOCKED",
          sampleContext: { startedSamples: 0 },
          rangeContext: { comparisonBlockNumber: null, comparisonBlockHash: null },
        });
        expect(result.output).not.toContain("private-key");
        expect(report.metrics.physicalAttempts).toBe(0);
        expect(fetchFn).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    },
  );
  it.each([
    "RPC_REQUEST_FAILED",
    "RPC_METHOD_FORBIDDEN",
    "RPC_TIMEOUT",
    "RPC_RATE_LIMITED",
    "RPC_JSONRPC_DETERMINISTIC",
    "RPC_RESPONSE_TOO_LARGE",
    "RPC_CONTENT_ENCODING_UNSUPPORTED",
    "RPC_PROVENANCE_INVALID",
    "RETURN_HEX_INVALID",
    "ARCHIVE_STATE_UNAVAILABLE",
  ])("retains RPC-stage classification and context for %s", async (code) => {
    const rpc = createMetadataRpc("https://rpc.invalid", transport());
    vi.spyOn(rpc, "request").mockRejectedValueOnce(new MetadataFailure(code));
    const report = await runMetadataProof(rpc);
    expectDiagnosticContext(report);
    expect(report).toMatchObject({
      executionCode: code,
      stage: "rpc",
      retryable: false,
      executionStatus: "failed",
      liveRecommendation: "BLOCKED",
    });
  });
  it("rejects transaction submission and invalid limits before dispatch", async () => {
    const fetchFn = transport();
    await expect(
      createMetadataRpc("https://rpc.invalid", fetchFn).request("eth_sendRawTransaction"),
    ).rejects.toThrow("RPC_METHOD_FORBIDDEN");
    expect(() =>
      createMetadataRpc("https://rpc.invalid", fetchFn, { ...metadataLimits, maxAttempts: 221 }),
    ).toThrow("CONFIG_INVALID");
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("bounds attempts and logical operations", async () => {
    const rpc = createMetadataRpc("https://rpc.invalid", transport(), {
      ...metadataLimits,
      maxAttempts: 1,
    });
    await rpc.request("eth_chainId");
    await expect(rpc.request("eth_chainId")).rejects.toThrow("RPC_ATTEMPT_LIMIT_EXCEEDED");
    const other = createMetadataRpc("https://rpc.invalid", transport(), {
      ...metadataLimits,
      maxLogicalOperations: 0,
    });
    await expect(other.request("eth_chainId")).rejects.toThrow("RPC_OPERATION_LIMIT_EXCEEDED");
  });
  it("uses one global retry budget for rate limit and measures physical attempts", async () => {
    let calls = 0;
    const rpc = createMetadataRpc(
      "https://rpc.invalid",
      transport(() =>
        ++calls === 1
          ? new Response(null, { status: 429, headers: { "retry-after": "0" } })
          : undefined,
      ),
    );
    await rpc.request("eth_chainId");
    expect(rpc.metrics).toMatchObject({ physicalAttempts: 2, logicalOperations: 1, retries: 1 });
  });
  it("does not retry an unadmittable Retry-After", async () => {
    const fetchFn = transport(
      () => new Response(null, { status: 429, headers: { "retry-after": "999" } }),
    );
    await expect(
      createMetadataRpc("https://rpc.invalid", fetchFn).request("eth_chainId"),
    ).rejects.toThrow("RPC_RATE_LIMITED");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it("does not reset attempts on retry or admit retry beyond the run deadline", async () => {
    const fetchFn = transport(
      () => new Response(null, { status: 429, headers: { "retry-after": "0" } }),
    );
    const rpc = createMetadataRpc("https://rpc.invalid", fetchFn, {
      ...metadataLimits,
      maxAttempts: 1,
    });
    await expect(rpc.request("eth_chainId")).rejects.toThrow("RPC_ATTEMPT_LIMIT_EXCEEDED");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    let now = 0;
    const timed = createMetadataRpc(
      "https://rpc.invalid",
      transport(() => {
        now = 200;
        return new Response(null, { status: 429 });
      }),
      { ...metadataLimits, maxRuntimeMs: 3000 },
      () => now,
    );
    await expect(timed.request("eth_chainId")).rejects.toThrow("RUN_DEADLINE_EXCEEDED");
  });
  it("stops before dispatch when a complete request does not fit", async () => {
    let now = 0;
    const fetchFn = transport();
    const rpc = createMetadataRpc(
      "https://rpc.invalid",
      fetchFn,
      { ...metadataLimits, maxRuntimeMs: 3000 },
      () => now,
    );
    now = 101;
    await expect(rpc.request("eth_chainId")).rejects.toThrow("RUN_DEADLINE_EXCEEDED");
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("actively aborts a timeout and bounds retries", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("private-key")), {
            once: true,
          });
        }),
    );
    const rpc = createMetadataRpc("https://rpc.invalid", fetchFn, {
      ...metadataLimits,
      requestTimeoutMs: 10,
      maxRetriesPerOperation: 0,
    });
    await expect(rpc.request("eth_chainId")).rejects.toThrow("RPC_TIMEOUT");
    expect(fetchFn.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
  it("enforces streamed response bytes before JSON decoding", async () => {
    const rpc = createMetadataRpc(
      "https://rpc.invalid",
      transport(() => new Response("x".repeat(1025))),
      { ...metadataLimits, maxResponseBytes: 1024 },
    );
    await expect(rpc.request("eth_chainId")).rejects.toThrow("RPC_RESPONSE_TOO_LARGE");
  });
});
