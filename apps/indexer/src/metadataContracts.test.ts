import { describe, expect, it, vi } from "vitest";
import {
  canonicalInput,
  canonicalJson,
  contract,
  list,
  METADATA_LIMITS,
  parseCanonicalJson,
  record,
} from "./metadataContracts.js";

function wideObject(count: number): Record<string, unknown> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`key${String(i).padStart(4, "0")}`, "v"]),
  );
}

describe("canonical object processing resource bounds", () => {
  it.each([METADATA_LIMITS.entries, METADATA_LIMITS.entries + 1])(
    "rejects %i properties before sorting, membership checks or key serialization",
    (count) => {
      const input = wideObject(count);
      const sort = vi.spyOn(Array.prototype, "sort");
      const includes = vi.spyOn(Array.prototype, "includes");
      const stringify = vi.spyOn(JSON, "stringify");
      let result;
      let calls;
      try {
        sort.mockClear();
        includes.mockClear();
        stringify.mockClear();
        result = contract(() => canonicalJson(input, METADATA_LIMITS.snapshotBytes));
        calls = {
          sort: sort.mock.calls.length,
          includes: includes.mock.calls.length,
          stringify: stringify.mock.calls.length,
        };
      } finally {
        stringify.mockRestore();
        includes.mockRestore();
        sort.mockRestore();
      }
      expect(result).toEqual({ kind: "rejected", code: "INPUT_TOO_LARGE", retryable: false });
      expect(calls).toEqual({ sort: 0, includes: 0, stringify: 0 });
    },
  );

  it("counts the root object itself: 4,095 primitive properties fit, 4,096 do not", () => {
    const input = wideObject(METADATA_LIMITS.entries - 1);
    const json = canonicalJson(input, METADATA_LIMITS.assuranceBytes);
    const expected = `{${Object.keys(input)
      .map((key) => `"${key}":"v"`)
      .join(",")}}`;
    expect(json).toBe(expected);
    expect(
      canonicalJson(
        Object.fromEntries(Object.entries(input).reverse()),
        METADATA_LIMITS.assuranceBytes,
      ),
    ).toBe(json);
    expect(
      contract(() =>
        canonicalJson(wideObject(METADATA_LIMITS.entries), METADATA_LIMITS.assuranceBytes),
      ),
    ).toEqual({ kind: "rejected", code: "INPUT_TOO_LARGE", retryable: false });
  });

  it("uses the remaining global budget before sorting a nested object's keys", () => {
    // Root, preceding primitive and nested object consume three entries.
    const input = { a: "first", z: wideObject(METADATA_LIMITS.entries - 2) };
    const sort = vi.spyOn(Array.prototype, "sort");
    let result;
    let sorts;
    try {
      result = contract(() => canonicalJson(input, METADATA_LIMITS.snapshotBytes));
      sorts = sort.mock.calls.length;
    } finally {
      sort.mockRestore();
    }
    expect(result).toEqual({ kind: "rejected", code: "INPUT_TOO_LARGE", retryable: false });
    expect(sorts).toBe(1); // Only the admitted root object was sorted.
    expect(
      contract(() =>
        canonicalJson(
          { a: "first", z: wideObject(METADATA_LIMITS.entries - 3) },
          METADATA_LIMITS.snapshotBytes,
        ),
      ).kind,
    ).toBe("valid");
  });

  it("shares one structural budget between arrays, objects and primitive values", () => {
    // Root + array + two primitive elements + nested object = five entries.
    const within = { a: ["first", "second"], z: wideObject(METADATA_LIMITS.entries - 5) };
    const json = canonicalJson(within, METADATA_LIMITS.snapshotBytes);
    expect(json.startsWith('{"a":["first","second"],"z":{')).toBe(true);
    expect(
      contract(() =>
        canonicalJson(
          { ...within, z: wideObject(METADATA_LIMITS.entries - 4) },
          METADATA_LIMITS.snapshotBytes,
        ),
      ),
    ).toEqual({ kind: "rejected", code: "INPUT_TOO_LARGE", retryable: false });
  });

  it.each(["enumerable", "nonenumerable", "symbol"])(
    "counts all %s own properties before property validation",
    (kind) => {
      const input: Record<PropertyKey, unknown> = {};
      for (let i = 0; i <= METADATA_LIMITS.entries; i++) {
        Object.defineProperty(input, kind === "symbol" ? Symbol() : `key${i}`, {
          enumerable: kind !== "nonenumerable",
          value: "v",
        });
      }
      expect(contract(() => canonicalJson(input, METADATA_LIMITS.snapshotBytes))).toEqual({
        kind: "rejected",
        code: "INPUT_TOO_LARGE",
        retryable: false,
      });
    },
  );

  it("rejects large malformed objects without invoking getters or coercion callbacks", () => {
    let callbacks = 0;
    const input = wideObject(METADATA_LIMITS.entries + 1);
    Object.defineProperty(input, "Getter", {
      enumerable: true,
      get() {
        callbacks++;
        return "unsafe";
      },
    });
    input.Coercion = {
      toString() {
        callbacks++;
        return "unsafe";
      },
      toJSON() {
        callbacks++;
        return "unsafe";
      },
    };
    expect(contract(() => canonicalJson(input, METADATA_LIMITS.snapshotBytes))).toEqual({
      kind: "rejected",
      code: "INPUT_TOO_LARGE",
      retryable: false,
    });
    expect(callbacks).toBe(0);
  });

  it("applies the same rejection through canonicalInput and canonical-text parsing", () => {
    const input = wideObject(METADATA_LIMITS.entries + 1);
    const text = JSON.stringify(input);
    expect(Buffer.byteLength(text)).toBeLessThan(METADATA_LIMITS.snapshotBytes);
    for (const validate of [
      () => canonicalInput(input, METADATA_LIMITS.snapshotBytes),
      () => canonicalInput(text, METADATA_LIMITS.snapshotBytes),
      () => parseCanonicalJson(text, METADATA_LIMITS.snapshotBytes),
    ]) {
      expect(contract(validate)).toEqual({
        kind: "rejected",
        code: "INPUT_TOO_LARGE",
        retryable: false,
      });
    }
  });
});

describe("bounded allowlisted record validation", () => {
  it("does not perform linear allowlist searches for every property", () => {
    const input = wideObject(512);
    const keys = Object.keys(input);
    const includes = vi.spyOn(keys, "includes");
    let result;
    let includesCalls;
    try {
      result = contract(() => record(input, keys));
      includesCalls = includes.mock.calls.length;
    } finally {
      includes.mockRestore();
    }
    expect(result?.kind).toBe("valid");
    expect(includesCalls).toBe(0);
  });

  it("rejects excessive record shapes before inspecting property descriptors", () => {
    const input = wideObject(METADATA_LIMITS.entries + 1);
    const keys = Object.keys(input);
    let descriptors = 0;
    const observed = new Proxy(input, {
      getOwnPropertyDescriptor(target, key) {
        descriptors++;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const result = contract(() => record(observed, keys));
    expect({ kind: result.kind, code: result.kind === "rejected" ? result.code : null }).toEqual({
      kind: "rejected",
      code: "INPUT_TOO_LARGE",
    });
    expect(descriptors).toBe(0);
  });

  it("retains exact shape, symbol, accessor, enumerability and prototype rejection", () => {
    let getters = 0;
    for (const input of [{}, { a: "v", extra: "v" }, { b: "v" }]) {
      expect(contract(() => record(input, ["a"]))).toEqual({
        kind: "rejected",
        code: "INPUT_INVALID",
        retryable: false,
      });
    }
    for (const input of [
      { a: "v", [Symbol()]: "v" },
      Object.create({ a: "v" }),
      Object.defineProperty({}, "a", { value: "v", enumerable: false }),
      Object.defineProperty({}, "a", {
        enumerable: true,
        get() {
          getters++;
          return "v";
        },
      }),
    ]) {
      expect(contract(() => record(input, ["a"]))).toEqual({
        kind: "rejected",
        code: "INPUT_INVALID",
        retryable: false,
      });
      expect(contract(() => canonicalJson(input, 1024)).kind).toBe("rejected");
    }
    expect(getters).toBe(0);
    expect(contract(() => record({ a: "v", b: "v" }, ["a", "a"])).kind).toBe("rejected");
    const nullPrototype = Object.assign(Object.create(null), { a: "v" });
    expect(record(nullPrototype, ["a"])).toBe(nullPrototype);
    expect(canonicalJson(nullPrototype, 1024)).toBe('{"a":"v"}');
  });

  it("retains list admission before own-key enumeration for oversized arrays", () => {
    const input = Array(METADATA_LIMITS.entries + 1).fill(null);
    const ownKeys = vi.spyOn(Reflect, "ownKeys");
    let result;
    let enumerations;
    try {
      result = contract(() => list(input, METADATA_LIMITS.entries));
      enumerations = ownKeys.mock.calls.length;
    } finally {
      ownKeys.mockRestore();
    }
    expect(result).toEqual({ kind: "rejected", code: "INPUT_INVALID", retryable: false });
    expect(enumerations).toBe(0);
  });
});
