// D1-D read-only verifier. No provisioning, fixture, suite or prepared resolution.
import { verifyPreparedTarget } from "../../packages/db/test/metadataPortableD1PreparedVerifier.ts";

void verifyPreparedTarget(process.argv.slice(2))
  .then((receipt) => console.info(JSON.stringify(receipt)))
  .catch(() => {
    console.error("D1D_READONLY_PREFLIGHT_FAILED");
    process.exitCode = 1;
  });
