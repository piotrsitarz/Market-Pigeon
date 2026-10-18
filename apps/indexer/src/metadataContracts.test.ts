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

function observeEncoding(input: unknown, maxBytes: number) {
  const sort = vi.spyOn(Array.prototype, "sort");
  const stringify = vi.spyOn(JSON, "stringify");
  const descriptors = vi.spyOn(Object, "getOwnPropertyDescriptor");
  const regex = vi.spyOn(RegExp.prototype, "test");
  try {
    sort.mockClear();
    stringify.mockClear();
    descriptors.mockClear();
    regex.mockClear();
    const result = contract(() => canonicalJson(input, maxBytes));
    return {
      result,
      calls: {
        sort: sort.mock.calls.length,
        stringify: stringify.mock.calls.length,
        descriptors: descriptors.mock.calls.length,
        regex: regex.mock.calls.length,
      },
    };
  } finally {
    regex.mockRestore();
    descriptors.mockRestore();
    stringify.mockRestore();
    sort.mockRestore();
  }
}

const tooLarge = { kind: "rejected", code: "INPUT_TOO_LARGE", retryable: false };

describe("canonical key-byte preflight", () => {
  it("rejects a multi-megabyte key before scanning, sorting, descriptors or child reads", () => {
    let childReads = 0;
    const input = new Proxy(
      { ["A".repeat(2 * 1024 * 1024)]: "unused" },
      {
        get() {
          childReads++;
          throw new Error("Child must not be read");
        },
      },
    );
    expect(observeEncoding(input, METADATA_LIMITS.snapshotBytes)).toEqual({
      result: tooLarge,
      calls: { sort: 0, stringify: 0, descriptors: 0, regex: 0 },
    });
    expect(childReads).toBe(0);
  });

  it("rejects long shared-prefix keys without sorting or serializing them", () => {
    // Each key fits individually; their combined lengths exceed the budget.
    const prefix = "A".repeat(80 * 1024);
    const input = { [`${prefix}Z`]: null, [`${prefix}A`]: null };
    expect(observeEncoding(input, METADATA_LIMITS.snapshotBytes)).toEqual({
      result: tooLarge,
      calls: { sort: 0, stringify: 0, descriptors: 0, regex: 0 },
    });
  });

  it.each([100, 1024, 4095])("bounds cumulative names for %i admitted properties", (count) => {
    const prefix = "A".repeat(Math.ceil(METADATA_LIMITS.assuranceBytes / count));
    const input = Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`${prefix}${i}`, ""]),
    );
    expect(observeEncoding(input, METADATA_LIMITS.assuranceBytes)).toEqual({
      result: tooLarge,
      calls: { sort: 0, stringify: 0, descriptors: 0, regex: 0 },
    });
  });

  it.each([
    { input: {}, maxBytes: 1 }, // Two braces.
    { input: { Ab: "" }, maxBytes: 6 }, // Braces, two quotes, colon, name: seven bytes.
    { input: { AA: "", B: "" }, maxBytes: 11 }, // Twelve bytes including the comma.
  ])(
    "includes exact unavoidable object syntax in preflight: $maxBytes bytes",
    ({ input, maxBytes }) => {
      expect(observeEncoding(input, maxBytes)).toEqual({
        result: tooLarge,
        calls: { sort: 0, stringify: 0, descriptors: 0, regex: 0 },
      });
    },
  );

  it("uses bytes already emitted before a later object, without invoking its getter", () => {
    let callbacks = 0;
    const nested = Object.defineProperty({}, "Z".repeat(20), {
      enumerable: true,
      get() {
        callbacks++;
        return {
          toJSON() {
            callbacks++;
            return "unsafe";
          },
        };
      },
    });
    expect(observeEncoding({ a: "x".repeat(40), z: nested }, 64)).toEqual({
      result: tooLarge,
      calls: { sort: 1, stringify: 3, descriptors: 2, regex: 2 },
    });
    expect(callbacks).toBe(0);
  });

  it("shares the byte budget through deep nesting", () => {
    let input: unknown = { ["Z".repeat(40)]: "" };
    for (let i = 0; i < 10; i++) input = { a: input };
    expect(observeEncoding(input, 80)).toEqual({
      result: tooLarge,
      calls: { sort: 10, stringify: 10, descriptors: 10, regex: 10 },
    });
  });

  it("includes bytes emitted by an array before admitting a nested object's keys", () => {
    expect(observeEncoding(["x".repeat(40), { ["Z".repeat(20)]: "" }], 64)).toEqual({
      result: tooLarge,
      calls: { sort: 0, stringify: 1, descriptors: 2, regex: 0 },
    });
  });

  it.each([
    { input: {}, json: "{}" },
    { input: { A: "" }, json: '{"A":""}' },
    { input: { a: "", AA: "", A: "", a0: "" }, json: '{"A":"","AA":"","a":"","a0":""}' },
    {
      input: { z: { C: "" }, a: [{ B: "€\n" }, "😀"] },
      json: '{"a":[{"B":"€\\n"},"😀"],"z":{"C":""}}',
    },
  ])("accepts the exact byte boundary and rejects one-byte overflow: $json", ({ input, json }) => {
    const bytes = Buffer.byteLength(json, "utf8");
    expect(canonicalJson(input, bytes)).toBe(json);
    expect(contract(() => canonicalJson(input, bytes - 1))).toEqual(tooLarge);
    expect(canonicalInput(input, bytes)).toEqual({ value: input, json });
    expect(parseCanonicalJson(json, bytes)).toEqual(input);
  });

  it.each(["", "0bad", "bad-key", 'bad"key', "bad\\key", "é", "A\u0000", "A\ud800"])(
    "rejects malformed canonical key %j before sorting or serializing",
    (key) => {
      const observed = observeEncoding({ [key]: "" }, 128);
      expect(observed.result).toEqual({
        kind: "rejected",
        code: "CANONICAL_ENCODING_INVALID",
        retryable: false,
      });
      expect(observed.calls.sort).toBe(0);
      expect(observed.calls.stringify).toBe(0);
    },
  );

  it("does not execute value coercion callbacks when combined key bytes exceed the budget", () => {
    let callbacks = 0;
    const value = {
      toString() {
        callbacks++;
        return "unsafe";
      },
      toJSON() {
        callbacks++;
        return "unsafe";
      },
    };
    const input = { ["A".repeat(40)]: value, ["B".repeat(40)]: value };
    expect(observeEncoding(input, 64)).toEqual({
      result: tooLarge,
      calls: { sort: 0, stringify: 0, descriptors: 0, regex: 0 },
    });
    expect(callbacks).toBe(0);
  });
});

describe("related serialization admission boundaries", () => {
  it.each([
    { input: "\u0001".repeat(256), maxBytes: 1024 },
    { input: "\n".repeat(256), maxBytes: 513 },
    { input: '"'.repeat(256), maxBytes: 513 },
    { input: "\\".repeat(256), maxBytes: 513 },
    { input: "😀".repeat(200), maxBytes: 801 },
  ])(
    "bounds escaped UTF-8 string output before allocating it: $maxBytes",
    ({ input, maxBytes }) => {
      const observed = observeEncoding(input, maxBytes);
      expect(observed.result).toEqual(tooLarge);
      expect(observed.calls.stringify).toBe(0);
    },
  );

  it("checks string output against the remaining shared byte budget", () => {
    const observed = observeEncoding({ a: "x".repeat(40), z: "y".repeat(40) }, 64);
    expect(observed.result).toEqual(tooLarge);
    expect(observed.calls.stringify).toBe(3); // Two keys and only the first value.
  });

  it.each(["\b\t\n\f\r\u0001\u001f", '"\\', "é€😀"])(
    "keeps exact escaping and UTF-8 byte boundaries for %j",
    (input) => {
      const json = JSON.stringify(input);
      const bytes = Buffer.byteLength(json, "utf8");
      expect(canonicalJson(input, bytes)).toBe(json);
      expect(contract(() => canonicalJson(input, bytes - 1))).toEqual(tooLarge);
    },
  );

  it.each(["\u0000", "\ud800", "\udc00"])("retains malformed Unicode rejection for %j", (input) => {
    expect(observeEncoding(input, 128).result).toEqual({
      kind: "rejected",
      code: "UNICODE_INVALID",
      retryable: false,
    });
  });

  it("does not hash an oversized unexpected record key", () => {
    const input = { ["A".repeat(2 * 1024 * 1024)]: "" };
    const has = vi.spyOn(Set.prototype, "has");
    let result;
    let calls;
    try {
      result = contract(() => record(input, ["payload"]));
      calls = has.mock.calls.length;
    } finally {
      has.mockRestore();
    }
    expect(result).toEqual({ kind: "rejected", code: "INPUT_INVALID", retryable: false });
    expect(calls).toBe(0);
  });

  it("does not dispatch an inherited array traversal getter", () => {
    let callbacks = 0;
    const input = ["ok"];
    Object.setPrototypeOf(
      input,
      Object.create(Array.prototype, {
        forEach: {
          get() {
            callbacks++;
            throw new Error("Untrusted callback");
          },
        },
      }),
    );
    expect(contract(() => canonicalJson(input, 64))).toEqual({ kind: "valid", value: '["ok"]' });
    expect(callbacks).toBe(0);
  });

  it("retains depth/entry termination for cyclic objects and arrays", () => {
    const object: Record<string, unknown> = {};
    object.a = object;
    const array: unknown[] = [];
    array.push(array);
    for (const input of [object, array])
      expect(contract(() => canonicalJson(input, 1024))).toEqual(tooLarge);
  });
});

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
