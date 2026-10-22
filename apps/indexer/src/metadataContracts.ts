import { getAddress, keccak256, toHex, zeroAddress, type Hex } from "viem";

export const METADATA_LIMITS = Object.freeze({
  assuranceBytes: 65_536,
  snapshotBytes: 131_072,
  projectionBytes: 65_536,
  depth: 16,
  entries: 4_096,
  bigint: 9_223_372_036_854_775_807n,
  logIndex: 2_147_483_647n,
});

export const METADATA_HOLD_CODES = [
  "source_incident",
  "canonicality_mismatch",
  "anchor_invalidated",
  "assurance_revoked",
  "relationship_contradiction",
  "provenance_conflict",
  "superseded",
  "state_conflict",
] as const;
export type MetadataHoldCode = (typeof METADATA_HOLD_CODES)[number];

export type MetadataContractCode =
  | "INPUT_INVALID"
  | "INPUT_TOO_LARGE"
  | "CANONICAL_ENCODING_INVALID"
  | "UNICODE_INVALID"
  | "INTEGER_INVALID"
  | "ADDRESS_INVALID"
  | "HASH_INVALID"
  | "ASSURANCE_INVALID"
  | "ASSURANCE_HASH_MISMATCH"
  | "ASSURANCE_CONFLICT"
  | "ASSURANCE_NOT_APPROVED"
  | "ASSET_INELIGIBLE"
  | "LAUNCH_AMBIGUOUS"
  | "SOURCE_IDENTITY_MISMATCH"
  | "PROCESSING_IDENTITY_MISMATCH"
  | "ABI_IDENTITY_MISMATCH"
  | "PROVENANCE_INVALID"
  | "RELATIONSHIP_CONTRADICTION"
  | "QUOTE_INVALID"
  | "STREAM_INVALID"
  | "SOURCE_STREAM_BLOCKED"
  | "INGESTION_ACTIVE"
  | "METADATA_HELD"
  | "ASSURANCE_REVOKED"
  | "ANCHOR_CONTRADICTION"
  | "INCIDENT_COVERAGE_UNAVAILABLE"
  | "SNAPSHOT_INVALID"
  | "SNAPSHOT_HASH_MISMATCH"
  | "METADATA_SNAPSHOT_CONFLICT"
  | "STATE_INVALID"
  | "STATE_IDENTITY_MISMATCH"
  | "STATE_OWNER_MISMATCH"
  | "STATE_GENERATION_MISMATCH"
  | "STATE_REVISION_MISMATCH"
  | "STATE_PHASE_MISMATCH"
  | "STATE_ORDINAL_MISMATCH"
  | "STATE_LEASE_MISMATCH"
  | "STATE_LEASE_PRECONDITION"
  | "STATE_ORDINAL_EXHAUSTED"
  | "STATE_TRANSITION_FORBIDDEN";

export type ContractResult<T> =
  | Readonly<{ kind: "valid"; value: T }>
  | Readonly<{ kind: "rejected"; code: MetadataContractCode; retryable: false }>;

class ContractFailure extends Error {
  constructor(readonly code: MetadataContractCode) {
    super(code);
  }
}

export function requireContract(
  condition: unknown,
  code: MetadataContractCode = "INPUT_INVALID",
): asserts condition {
  if (!condition) throw new ContractFailure(code);
}

/** Only stable codes escape. No caller/provider strings or exception text. */
export function contract<T>(validate: () => T): ContractResult<T> {
  try {
    return { kind: "valid", value: validate() };
  } catch (error) {
    return {
      kind: "rejected",
      code: error instanceof ContractFailure ? error.code : "INPUT_INVALID",
      retryable: false,
    };
  }
}

export function textValue(value: unknown, maxBytes = 4096): string {
  requireContract(typeof value === "string");
  requireContract(
    value.length <= maxBytes && Buffer.byteLength(value, "utf8") <= maxBytes,
    "INPUT_TOO_LARGE",
  );
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    requireContract(unit !== 0, "UNICODE_INVALID");
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++i);
      requireContract(next >= 0xdc00 && next <= 0xdfff, "UNICODE_INVALID");
    } else requireContract(unit < 0xdc00 || unit > 0xdfff, "UNICODE_INVALID");
  }
  return value;
}

export function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
  requireContract(value !== null && typeof value === "object" && !Array.isArray(value));
  requireContract(
    Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null,
  );
  requireContract(keys.length <= METADATA_LIMITS.entries, "INPUT_TOO_LARGE");
  const names = Reflect.ownKeys(value);
  requireContract(names.length <= METADATA_LIMITS.entries, "INPUT_TOO_LARGE");
  requireContract(names.length === keys.length);
  const maxKeyLength = keys.reduce((max, key) => Math.max(max, key.length), 0);
  const allowed = new Set(keys);
  requireContract(
    allowed.size === keys.length &&
      names.every(
        (key) => typeof key === "string" && key.length <= maxKeyLength && allowed.has(key),
      ),
  );
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(value, name)!;
    requireContract("value" in descriptor && descriptor.enumerable === true);
  }
  return value as Record<string, unknown>;
}

export function list(value: unknown, max: number): unknown[] {
  requireContract(Array.isArray(value) && value.length <= max);
  // Reject sparse arrays, accessors and extra properties before visiting items.
  requireContract(Reflect.ownKeys(value).length === value.length + 1);
  for (let i = 0; i < value.length; i++)
    requireContract("value" in (Object.getOwnPropertyDescriptor(value, String(i)) ?? {}));
  return value;
}

export function decimal(value: unknown, max: bigint = METADATA_LIMITS.bigint): bigint {
  requireContract(
    typeof value === "string" && /^(0|[1-9][0-9]{0,77})$/.test(value),
    "INTEGER_INVALID",
  );
  const parsed = BigInt(value);
  requireContract(parsed <= max, "INTEGER_INVALID");
  return parsed;
}

export function identifier(value: unknown, max = 128): string {
  const text = textValue(value, max);
  requireContract(/^[A-Za-z0-9][A-Za-z0-9:_-]*$/.test(text));
  return text;
}

export function hashValue(value: unknown): Hex {
  requireContract(typeof value === "string" && /^0x[0-9a-f]{64}$/.test(value), "HASH_INVALID");
  return value as Hex;
}

export function addressValue(value: unknown, allowZero = false): Hex {
  requireContract(
    typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value),
    "ADDRESS_INVALID",
  );
  const normalized = getAddress(value.toLowerCase()).toLowerCase() as Hex;
  requireContract(allowZero || normalized !== zeroAddress, "ADDRESS_INVALID");
  return normalized;
}

export function timestamp(value: unknown): string {
  const text = textValue(value, 24);
  requireContract(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(text) && new Date(text).toISOString() === text,
  );
  return text;
}

export function uuid(value: unknown): string {
  const text = textValue(value, 36);
  requireContract(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(text));
  return text;
}

export type CanonicalValue =
  null | boolean | string | CanonicalValue[] | { [key: string]: CanonicalValue };

/** Explicit key emission avoids JS integer-key enumeration and locale sorting. */
export function canonicalJson(input: unknown, maxBytes: number): string {
  let entries = 0;
  let bytes = 0;
  const parts: string[] = [];
  const emit = (part: string) => {
    bytes += Buffer.byteLength(part, "utf8");
    requireContract(bytes <= maxBytes, "INPUT_TOO_LARGE");
    parts.push(part);
  };
  const visit = (value: unknown, depth: number): void => {
    requireContract(
      depth <= METADATA_LIMITS.depth && ++entries <= METADATA_LIMITS.entries,
      "INPUT_TOO_LARGE",
    );
    if (value === null || typeof value === "boolean") emit(String(value));
    else if (typeof value === "string") {
      const remaining = maxBytes - bytes;
      // Bound raw length before any scan; count exact JSON escaping before allocation.
      const text = textValue(value, remaining - 2);
      let encodedBytes = 2 + Buffer.byteLength(text, "utf8");
      for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        if (unit < 0x20)
          encodedBytes +=
            unit === 8 || unit === 9 || unit === 10 || unit === 12 || unit === 13 ? 1 : 5;
        else if (unit === 0x22 || unit === 0x5c) encodedBytes++;
        requireContract(encodedBytes <= remaining, "INPUT_TOO_LARGE");
      }
      emit(JSON.stringify(text));
    } else if (Array.isArray(value)) {
      const items = list(value, METADATA_LIMITS.entries);
      emit("[");
      for (let i = 0; i < items.length; i++) {
        if (i) emit(",");
        visit(items[i], depth + 1);
      }
      emit("]");
    } else {
      requireContract(value !== null && typeof value === "object", "CANONICAL_ENCODING_INVALID");
      const prototype = Object.getPrototypeOf(value);
      requireContract(prototype === Object.prototype || prototype === null);
      // Native enumeration still allocates O(own keys) memory. Admit the count
      // before sorting, membership/descriptor checks, key emission or children.
      // visit() already charged this object; every property needs >= 1 more entry.
      const keys = Reflect.ownKeys(value);
      requireContract(keys.length <= METADATA_LIMITS.entries - entries, "INPUT_TOO_LARGE");
      requireContract(keys.every((key): key is string => typeof key === "string"));
      // Valid ASCII names need no escaping: two braces, two quotes and a colon
      // per key, plus commas. This exact syntax/key lower bound excludes values.
      let remaining = maxBytes - bytes - 2 - 3 * keys.length - Math.max(0, keys.length - 1);
      requireContract(remaining >= 0, "INPUT_TOO_LARGE");
      for (const key of keys) {
        requireContract(key.length <= remaining, "INPUT_TOO_LARGE");
        remaining -= key.length;
      }
      // Only scan names once their combined lengths have been admitted.
      for (const key of keys)
        requireContract(/^[A-Za-z][A-Za-z0-9]*$/.test(key), "CANONICAL_ENCODING_INVALID");
      const object = record(value, keys);
      keys.sort();
      emit("{");
      keys.forEach((key, i) => {
        if (i) emit(",");
        emit(JSON.stringify(key));
        emit(":");
        visit(object[key], depth + 1);
      });
      emit("}");
    }
  };
  visit(input, 1);
  return parts.join("");
}

/** Bound nesting before JSON.parse. Exact re-encoding also rejects duplicate keys. */
export function parseCanonicalJson(input: unknown, maxBytes: number): unknown {
  const source = textValue(input, maxBytes);
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (const char of source) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{" || char === "[")
      requireContract(++depth <= METADATA_LIMITS.depth, "INPUT_TOO_LARGE");
    else if (char === "}" || char === "]") depth--;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    requireContract(false, "CANONICAL_ENCODING_INVALID");
  }
  requireContract(canonicalJson(parsed, maxBytes) === source, "CANONICAL_ENCODING_INVALID");
  return parsed;
}

export function canonicalInput(input: unknown, maxBytes: number): { value: unknown; json: string } {
  const value = typeof input === "string" ? parseCanonicalJson(input, maxBytes) : input;
  const json = canonicalJson(value, maxBytes);
  // Return detached data: subsequent mutation of caller objects changes no receipt.
  return { value: JSON.parse(json) as unknown, json };
}

export function contentIdentity(
  domain: "assurance" | "snapshot" | "eligibility",
  json: string,
): Hex {
  return keccak256(toHex(`market-pigeon:metadata-${domain}:v1\n${json}`));
}

export function freezeContract<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) freezeContract(child);
    Object.freeze(value);
  }
  return value;
}
