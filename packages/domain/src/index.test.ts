import { describe, expect, it } from "vitest";

import { DOMAIN_BOUNDARY } from "./index.js";

describe("domain package boundary", () => {
  it("exports the package marker", () => {
    expect(DOMAIN_BOUNDARY).toBe("@market-pigeon/domain");
  });
});
