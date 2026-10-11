import { keccak256, type Address, type Hex } from "viem";

import { byteData } from "./metadataAbi.js";

/** A length/map-byte candidate only. Not a CBOR decoder or an unreachable-code proof. */
function auxiliaryDataCandidate(bytes: Buffer) {
  if (bytes.length < 3) return undefined;
  const length = bytes.readUInt16BE(bytes.length - 2);
  const start = bytes.length - length - 2;
  if (length === 0 || start < 0 || (bytes[start]! & 0xe0) !== 0xa0) return undefined;
  return {
    byteOffset: start,
    bytes: length,
    lengthSuffixBytes: 2,
    hash: keccak256(`0x${bytes.subarray(start).toString("hex")}`),
    assurance: "possible_cbor_trailer_not_parsed_or_proven_unreachable",
  };
}

/** Linear scan skips PUSH data. Dead code/trailers may still look like instructions. */
export function inspectRuntime(code: Hex, relationships: Record<string, Address> = {}) {
  const bytes = Buffer.from(byteData(code, 32_768).slice(2), "hex");
  const possibleAuxiliaryData = auxiliaryDataCandidate(bytes);
  const opcodes: number[] = [];
  const masked = Buffer.from(bytes);
  const relationshipPush32References: { field: string; byteOffset: number }[] = [];
  const selectorEqualityComparisons: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const opcode = bytes[i]!;
    opcodes.push(opcode);
    if (opcode === 0x63 && bytes[i + 5] === 0x14)
      selectorEqualityComparisons.push(`0x${bytes.subarray(i + 1, i + 5).toString("hex")}`);
    // Never mask a partial word or any possible compiler-data trailer.
    if (opcode === 0x7f && i + 33 <= (possibleAuxiliaryData?.byteOffset ?? bytes.length)) {
      const word = bytes.subarray(i + 1, i + 33).toString("hex");
      for (const [field, address] of Object.entries(relationships)) {
        if (word === address.toLowerCase().slice(2).padStart(64, "0")) {
          relationshipPush32References.push({ field, byteOffset: i + 1 });
          masked.fill(0, i + 1, i + 33);
        }
      }
    }
    if (opcode >= 0x60 && opcode <= 0x7f) i += opcode - 0x5f;
  }
  return {
    bytes: bytes.length,
    originalRuntimeHash: keccak256(code),
    possibleAuxiliaryData,
    scanAssurance: "linear_full_blob_presence_only_not_reachability_or_semantic_equivalence",
    delegatecallObserved: opcodes.includes(0xf4),
    callcodeObserved: opcodes.includes(0xf2),
    storageWriteObserved: opcodes.includes(0x55),
    minimalProxyPattern: /^0x363d3d373d3d3d363d73[0-9a-f]{40}5af43d82803e903d91602b57fd5bf3$/i.test(
      code,
    ),
    proxyBeaconUpgradeability: "inconclusive_requires_reviewed_runtime_and_storage_analysis",
    sourceCorrespondence: "unproven",
    relationshipPush32References,
    relationshipMaskedHash: keccak256(`0x${masked.toString("hex")}`),
    selectorEqualityComparisons: selectorEqualityComparisons.slice(0, 64),
  };
}

/** Full-byte differences are retained; only field-and-offset matched words are masked. */
export function compareRuntime(
  left: Hex,
  leftRelationships: Record<string, Address>,
  right: Hex,
  rightRelationships: Record<string, Address>,
) {
  const leftAnalysis = inspectRuntime(left, leftRelationships);
  const rightAnalysis = inspectRuntime(right, rightRelationships);
  const a = Buffer.from(left.slice(2), "hex");
  const b = Buffer.from(right.slice(2), "hex");
  const matched = leftAnalysis.relationshipPush32References.filter((item) =>
    rightAnalysis.relationshipPush32References.some(
      (other) => other.field === item.field && other.byteOffset === item.byteOffset,
    ),
  );
  const regions: { start: number; endInclusive: number; classification: string }[] = [];
  let differingBytes = 0;
  for (let offset = 0; offset < Math.max(a.length, b.length); offset++) {
    if (a[offset] === b[offset]) continue;
    differingBytes++;
    const reference = matched.find(
      (item) => offset >= item.byteOffset && offset < item.byteOffset + 32,
    );
    const inTrailer = [leftAnalysis, rightAnalysis].some(
      (item) => item.possibleAuxiliaryData && offset >= item.possibleAuxiliaryData.byteOffset,
    );
    const classification = reference
      ? `verified_relationship_push32_data:${reference.field}`
      : inTrailer
        ? "possible_auxiliary_data_or_length_suffix_not_excluded"
        : "unclassified_opcode_or_data_requires_review";
    const previous = regions.at(-1);
    if (
      previous &&
      previous.endInclusive === offset - 1 &&
      previous.classification === classification
    )
      previous.endInclusive = offset;
    else regions.push({ start: offset, endInclusive: offset, classification });
  }
  const maskedA = Buffer.from(a);
  const maskedB = Buffer.from(b);
  for (const item of matched) {
    maskedA.fill(0, item.byteOffset, item.byteOffset + 32);
    maskedB.fill(0, item.byteOffset, item.byteOffset + 32);
  }
  return {
    leftRuntimeHash: leftAnalysis.originalRuntimeHash,
    rightRuntimeHash: rightAnalysis.originalRuntimeHash,
    leftBytes: a.length,
    rightBytes: b.length,
    differingBytes,
    differingRegions: regions.slice(0, 64),
    totalDifferingRegions: regions.length,
    regionsTruncated: regions.length > 64,
    matchedRelationshipWords: matched,
    equalAfterMatchedRelationshipMask: maskedA.equals(maskedB),
    leftPossibleAuxiliaryData: leftAnalysis.possibleAuxiliaryData,
    rightPossibleAuxiliaryData: rightAnalysis.possibleAuxiliaryData,
    semanticEquivalence: "unproven_address_data_can_affect_behavior",
  };
}
