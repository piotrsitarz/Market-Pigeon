import React from "react";

import { getDiscovery } from "../../lib/discovery/discovery.server";
import { PigeonShell } from "../components/PigeonShell";
import { DiscoveryPageContent } from "./DiscoveryPageContent";

// Like X-Ray, read the selected database at request time, never during the build.
export const dynamic = "force-dynamic";

type DiscoveryPageProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function DiscoveryPage({ searchParams }: DiscoveryPageProps) {
  const { cursor } = await searchParams;
  // Pass repeated/empty parameters through unchanged for the contract to reject.
  const result = await getDiscovery({ cursor });

  return (
    <PigeonShell activeItem="discovery">
      <DiscoveryPageContent result={result} cursorPresent={cursor !== undefined} />
    </PigeonShell>
  );
}
