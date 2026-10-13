import { decodeFunctionResult, encodeFunctionResult, keccak256, parseAbi, type Hex } from "viem";

// Candidate only: ponsdotdev/pons-labs @ 162310fbd1217717e2f5e4cde794d6a11322b469,
// contractsV2/src/v2/PonsV2LauncherToken.sol, reviewed 2026-10-11.
// Exact encoding observed for all nine getters in the bounded 2026-10-11 live
// proof; see tasks/MP-007.md. Bytecode-to-source correspondence remains unproven.
// These proof-private fragments are NOT part of the approved adapter or MP-003A ABI identity.
export const metadataCandidates = {
  name: "function name() view returns (string)",
  symbol: "function symbol() view returns (string)",
  getTokenInfo:
    "function getTokenInfo() view returns (address tokenDeployer, string tokenLogo, string tokenDescription, (string twitter, string telegram, string discord, string website, string farcaster) tokenSocials)",
  socials:
    "function socials() view returns (string twitter, string telegram, string discord, string website, string farcaster)",
  logo: "function logo() view returns (string)",
  description: "function description() view returns (string)",
  deployer: "function deployer() view returns (address)",
  launchFactory: "function launchFactory() view returns (address)",
  curve: "function curve() view returns (address)",
} as const;
export type Getter = keyof typeof metadataCandidates;
export const socialFields = ["twitter", "telegram", "discord", "website", "farcaster"] as const;
export const MAX_RETURN_BYTES = 16_384;
export const MAX_STRING_BYTES = 4_096;

export class MetadataFailure extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export function byteData(value: unknown, maxBytes = MAX_RETURN_BYTES): Hex {
  if (typeof value !== "string" || !/^0x(?:[0-9a-fA-F]{2})*$/.test(value))
    throw new MetadataFailure("RETURN_HEX_INVALID");
  if ((value.length - 2) / 2 > maxBytes) throw new MetadataFailure("RETURN_TOO_LARGE");
  return value as Hex;
}

export function inspectString(value: string) {
  return {
    bytes: Buffer.byteLength(value, "utf8"),
    codePoints: [...value].length,
    empty: value.length === 0,
    nfcDiffers: value.normalize("NFC") !== value,
    control: /[\u0000-\u001f\u007f-\u009f]/u.test(value),
    nul: value.includes("\0"),
    bidi: /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(value),
    invisible: /\p{Cf}/u.test(value),
    nonAscii: /[^\u0000-\u007f]/u.test(value),
    // Script mixing / homoglyph ownership cannot be determined by this proof.
    impersonationAssessment: "not_assessed",
  };
}

/** Validate lengths, offsets, nesting and UTF-8 BEFORE viem string decoding. */
export function decodeMetadata(getter: Getter, input: unknown) {
  const raw = byteData(input);
  if (raw === "0x") throw new MetadataFailure("GETTER_ZERO_DATA");
  const bytes = Buffer.from(raw.slice(2), "hex");
  const word = (offset: number): number => {
    if (offset < 0 || offset % 32 || offset + 32 > bytes.length)
      throw new MetadataFailure("ABI_LAYOUT_INVALID");
    const value = BigInt(`0x${bytes.subarray(offset, offset + 32).toString("hex")}`);
    if (value > BigInt(bytes.length)) throw new MetadataFailure("ABI_LAYOUT_INVALID");
    return Number(value);
  };
  const strings: string[] = [];
  const stringAt = (head: number, base: number, headSize: number) => {
    const relative = word(head);
    if (relative < headSize || relative % 32) throw new MetadataFailure("ABI_LAYOUT_INVALID");
    const start = base + relative;
    const length = word(start);
    if (length > MAX_STRING_BYTES) throw new MetadataFailure("STRING_TOO_LARGE");
    if (start + 32 + Math.ceil(length / 32) * 32 > bytes.length)
      throw new MetadataFailure("ABI_LAYOUT_INVALID");
    try {
      strings.push(
        new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
          bytes.subarray(start + 32, start + 32 + length),
        ),
      );
    } catch {
      throw new MetadataFailure("STRING_UTF8_INVALID");
    }
  };
  if (["name", "symbol", "logo", "description"].includes(getter)) stringAt(0, 0, 32);
  else if (getter === "socials") {
    for (let i = 0; i < 5; i++) stringAt(i * 32, 0, 160);
  } else if (getter === "getTokenInfo") {
    stringAt(32, 0, 128);
    stringAt(64, 0, 128);
    const base = word(96);
    if (base < 128 || base % 32) throw new MetadataFailure("ABI_LAYOUT_INVALID");
    for (let i = 0; i < 5; i++) stringAt(base + i * 32, base, 160);
  } else if (bytes.length !== 32) throw new MetadataFailure("ABI_LAYOUT_INVALID");
  const abi = parseAbi([metadataCandidates[getter]]);
  try {
    const value = decodeFunctionResult({ abi, functionName: getter, data: raw });
    // Reject aliasing, trailing bytes, nonzero padding, lossy UTF-8 and alternate layouts.
    const canonical = encodeFunctionResult({ abi, functionName: getter, result: value });
    if (canonical.toLowerCase() !== raw.toLowerCase()) throw new Error();
    return {
      value,
      rawBytes: bytes.length,
      rawHash: keccak256(raw),
      strings: strings.map(inspectString),
      returnShape: metadataCandidates[getter],
      assurance: "decoded_candidate_source_correspondence_unproven" as const,
    };
  } catch {
    throw new MetadataFailure("ABI_LAYOUT_INVALID");
  }
}
