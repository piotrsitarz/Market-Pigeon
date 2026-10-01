import { getTokenXRay } from "../../../../lib/token-xray/tokenXRay.server";
import { PigeonShell } from "../../../components/PigeonShell";
import { TokenXRayPageContent } from "./TokenXRayPageContent";

export const dynamic = "force-dynamic";

type TokenXRayPageProps = {
  params: Promise<{ chainId: string; address: string }>;
};

function parseChainIdParam(value: string): number | undefined {
  if (!/^(?:0|[1-9]\d*)$/.test(value)) return undefined;

  const chainId = Number(value);
  return Number.isSafeInteger(chainId) ? chainId : undefined;
}

export default async function TokenXRayPage({ params }: TokenXRayPageProps) {
  const { chainId: rawChainId, address } = await params;
  const result = await getTokenXRay({
    chainId: parseChainIdParam(rawChainId),
    tokenAddress: address,
  });

  return (
    <PigeonShell activeItem="xray">
      <TokenXRayPageContent result={result} />
    </PigeonShell>
  );
}
