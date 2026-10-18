import { getAddress, keccak256, zeroAddress, type Address, type Hex } from "viem";

import {
  ponsV2RuntimeDescriptor,
  validatePonsV2RuntimeDescriptor,
} from "./ponsV2RuntimeDescriptor.js";

// Safe to retain: the bundled descriptor is recursively frozen and has no IO.
const descriptorIntegrityValid = validatePonsV2RuntimeDescriptor();

export type PonsV2RuntimeMatchInput = Readonly<{
  chainId: number;
  familyId: string;
  runtime: unknown;
  /** Caller-verified launch evidence; this API cannot establish its independence. */
  expectedRelationships: Readonly<{
    deployer: Address;
    curve: Address;
    launchFactory: Address;
  }>;
}>;

export type PonsV2RuntimeFailureCode =
  | "DESCRIPTOR_INTEGRITY_INVALID"
  | "INPUT_INVALID"
  | "CHAIN_UNSUPPORTED"
  | "FAMILY_UNSUPPORTED"
  | "RUNTIME_TOO_LARGE"
  | "RUNTIME_HEX_INVALID"
  | "RUNTIME_LENGTH_INVALID"
  | "RELATIONSHIPS_INVALID"
  | "FACTORY_UNSUPPORTED"
  | "RUNTIME_MISMATCH";

export type PonsV2RuntimeMatchResult =
  | Readonly<{ status: "rejected"; code: PonsV2RuntimeFailureCode; retryable: false }>
  | Readonly<{
      status: "verified_family_match";
      code: "RUNTIME_FAMILY_MATCH";
      familyId: typeof ponsV2RuntimeDescriptor.id;
      descriptorFingerprint: Hex;
      templateHash: Hex;
      observedRuntimeHash: Hex;
      assuranceScope: typeof ponsV2RuntimeDescriptor.assurance.scope;
    }>;

function address(value: unknown): Address | undefined {
  if (typeof value !== "string" || value.length !== 42 || !/^0x[0-9a-fA-F]{40}$/.test(value))
    return undefined;
  // Byte identity is case-insensitive, including mixed casing; no checksum claim.
  const normalized = getAddress(value.toLowerCase());
  return normalized === zeroAddress ? undefined : normalized;
}

/** Pure Pons adapter boundary. No IO, masking, learning or fallback.
 * A match proves only full runtime equality with the supplied relationships.
 * B2 must independently verify those relationships and provenance before calling.
 */
export function matchPonsV2Runtime(input: PonsV2RuntimeMatchInput): PonsV2RuntimeMatchResult {
  const reject = (code: PonsV2RuntimeFailureCode): PonsV2RuntimeMatchResult => ({
    status: "rejected",
    code,
    retryable: false,
  });
  const descriptor = ponsV2RuntimeDescriptor;
  if (!descriptorIntegrityValid) return reject("DESCRIPTOR_INTEGRITY_INVALID");
  if (input === null || typeof input !== "object") return reject("INPUT_INVALID");
  if (input.chainId !== descriptor.chainId) return reject("CHAIN_UNSUPPORTED");
  if (input.familyId !== descriptor.id) return reject("FAMILY_UNSUPPORTED");
  const runtime = input.runtime;
  // Bound before regex, allocation, normalization or hashing.
  if (typeof runtime !== "string") return reject("RUNTIME_HEX_INVALID");
  if (runtime.length > 6498) return reject("RUNTIME_TOO_LARGE");
  if (!/^0x(?:[0-9a-fA-F]{2})*$/.test(runtime)) return reject("RUNTIME_HEX_INVALID");
  if (runtime.length !== 6498) return reject("RUNTIME_LENGTH_INVALID");
  const relationships = input.expectedRelationships;
  if (relationships === null || typeof relationships !== "object")
    return reject("RELATIONSHIPS_INVALID");
  const expected = {
    deployer: address(relationships.deployer),
    curve: address(relationships.curve),
    launchFactory: address(relationships.launchFactory),
  };
  if (!expected.deployer || !expected.curve || !expected.launchFactory)
    return reject("RELATIONSHIPS_INVALID");
  if (expected.launchFactory !== descriptor.requiredFactory) return reject("FACTORY_UNSUPPORTED");
  const reconstructed = Buffer.from(descriptor.template.slice(2), "hex");
  for (const reference of descriptor.immutableReferences) {
    const word = expected[reference.field]!.slice(2).toLowerCase().padStart(64, "0");
    reconstructed.set(Buffer.from(word, "hex"), reference.start);
  }
  const observed = Buffer.from(runtime.slice(2), "hex");
  if (!reconstructed.equals(observed)) return reject("RUNTIME_MISMATCH");
  return {
    status: "verified_family_match",
    code: "RUNTIME_FAMILY_MATCH",
    familyId: descriptor.id,
    descriptorFingerprint: descriptor.fingerprint,
    templateHash: descriptor.templateHash,
    observedRuntimeHash: keccak256(observed),
    assuranceScope: descriptor.assurance.scope,
  };
}
