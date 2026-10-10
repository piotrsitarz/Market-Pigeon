export function sourceProtocolLabel(protocol: string): string {
  return protocol === "pons" ? "Pons" : protocol;
}

export function sourceGenerationLabel(generation: string): string {
  return generation === "pons-v2" || generation === "v2" ? "V2" : generation;
}
