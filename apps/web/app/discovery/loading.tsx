import React from "react";

import { PigeonShell } from "../components/PigeonShell";
import { DiscoveryPageContent } from "./DiscoveryPageContent";

export default function DiscoveryLoading() {
  return (
    <PigeonShell activeItem="discovery">
      <DiscoveryPageContent result={{ kind: "loading" }} />
    </PigeonShell>
  );
}
