// Existing project evidence: docs/research/PONS-V1-V2.md, Primary sources.
// Chain 4663 explorer confirmed at https://docs.robinhood.com/chain/connecting/.
const robinhoodExplorer = "https://robinhoodchain.blockscout.com";

export function evidenceExplorerUrl(
  chainId: number,
  kind: "address" | "tx" | "block",
  value: string,
): string | undefined {
  if (chainId !== 4663) return undefined;
  const format = kind === "address" ? /^0x[\da-f]{40}$/i : /^0x[\da-f]{64}$/i;
  if (!format.test(value)) return undefined;
  return `${robinhoodExplorer}/${kind}/${encodeURIComponent(value)}`;
}
