import { keccak256, toHex, type Hex } from "viem";

import { ponsV2RuntimeTemplate } from "./ponsV2RuntimeTemplate.js";

// Only bundled, reviewed data enters this helper. No descriptor loading/registry.
function freeze<T extends object>(value: T): Readonly<T> {
  for (const item of Object.values(value)) {
    if (item !== null && typeof item === "object") freeze(item);
  }
  return Object.freeze(value);
}

const metadataPayload = {
  id: "pons-v2-launcher-token-metadata-abi-v1",
  signatures: [
    "function name() view returns (string)",
    "function symbol() view returns (string)",
    "function getTokenInfo() view returns (address tokenDeployer, string tokenLogo, string tokenDescription, (string twitter, string telegram, string discord, string website, string farcaster) tokenSocials)",
  ],
} as const;

/** ABI identity only; no field decoder, transport or ingestion ProcessingIdentity. */
export const ponsV2MetadataAbiDescriptor = freeze({
  ...metadataPayload,
  fingerprint: keccak256(toHex(JSON.stringify(metadataPayload))),
});

const payload = {
  id: "pons-v2-launcher-token-family-v1",
  matcherVersion: "pons-v2-exact-runtime-v1",
  chainId: 4663,
  requiredFactory: "0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e",
  runtimeBytes: 3248,
  templateHash: "0xfaa55f9f9b0db66181468400d0609ed9b9499520e5c0dbb04561042781ef391f",
  template: ponsV2RuntimeTemplate,
  immutableReferences: [
    { field: "deployer", compilerId: "857", start: 379, length: 32 },
    { field: "deployer", compilerId: "857", start: 529, length: 32 },
    { field: "curve", compilerId: "861", start: 1094, length: 32 },
    { field: "launchFactory", compilerId: "859", start: 1357, length: 32 },
  ],
  metadataAbiFingerprint: ponsV2MetadataAbiDescriptor.fingerprint,
  provenance: {
    evidenceRoot: "docs/research/evidence/MP-007A.1-2026-10-17/",
    templateArtifact: "0x7163aE1B5AeA2f09EBc609C52b4dcAc0a7a4bC2d.sourcify.json",
    templateArtifactSha256: "1616018d7dd7d909c338d0becadf31ab7ee65273f330653cf3f3f096e88236fa",
    templateJsonField: "runtimeBytecode.recompiledBytecode",
    compiler: "solc 0.8.35+commit.47b9dedd",
    settings: "compilation.compilerSettings in the SHA-256-pinned R1 artifact",
    source: "contracts/src/v2/PonsV2LauncherToken.sol:PonsV2LauncherToken",
    sourceHash: "0x359186341ce52e257ebb10c015bcd388e7ac6b9b79913bbd4325fe0a3c0b1acc",
    analysisVersion: "mp-007a.1-research-v1",
    comparisonArtifact: "offline-comparison.json",
    comparisonSha256: "f7471685ac40be62f6273f81c705758820531ccbc0079021d60d677ba83d3309",
    closureArtifact: "closure-review.json",
    closureSha256: "4b006a4f2b43a272475a5f77ae9be92bda238b0c12bcc6dfbad848e37858b946",
    manifest: "manifest.json",
    observationBlock: "85768689",
    observationBlockHash: "0x560173abfd33d4b92365691e2c8c7587be92f5e3ca9ef07d17bfa618fa654890",
  },
  assurance: {
    scope: "exact_direct_runtime_family_and_supplied_relationships_only",
    mutationAnalysis: "effective_write_once_metadata_for_this_family_manual_review",
    limitations: [
      "Expected relationships must come from independent verified launch evidence, never candidate code.",
      "No creation-bytecode equivalence, constructor history or independent local compiler reproduction.",
      "No current canonicality, launch membership, metadata truthfulness or external ownership proof.",
      "R1 transformation IDs differ from compiler IDs; reviewed offsets and values agree; cause unproven.",
      "R2 deployed code matches R1; R2 recompiled CBOR is not an accepted template.",
      "No assurance for other runtime variants, proxies, Pons V1 or other sources.",
    ],
  },
} as const;

// Keccak256 of UTF-8 JSON.stringify(payload), in the declared property order,
// without whitespace/newline. Covers template bytes and all assurance/provenance.
// Independently pinned, not recomputed as an automatically accepted baseline.
const descriptorFingerprint: Hex =
  "0x8651ff0d3dc1c731a67300b9b506c8c1d425a20b2a14f4cad9f81d3daed554ec";

export const ponsV2RuntimeDescriptor = freeze({ ...payload, fingerprint: descriptorFingerprint });
export type PonsV2RuntimeDescriptor = typeof ponsV2RuntimeDescriptor;

/** Audits a bundled descriptor copy; does not authorize alternate descriptors. */
export function validatePonsV2RuntimeDescriptor(
  descriptor: PonsV2RuntimeDescriptor = ponsV2RuntimeDescriptor,
): boolean {
  const { fingerprint, ...content } = descriptor;
  if (fingerprint !== descriptorFingerprint) return false;
  if (
    content.runtimeBytes !== 3248 ||
    typeof content.template !== "string" ||
    content.template.length !== 6498 ||
    !/^0x[0-9a-f]{6496}$/.test(content.template) ||
    keccak256(content.template) !== content.templateHash
  )
    return false;
  // Descriptor copies are trusted local data, never provider/configuration input.
  return keccak256(toHex(JSON.stringify(content))) === descriptorFingerprint;
}
