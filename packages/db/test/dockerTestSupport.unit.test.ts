import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { inspect } from "node:util";
import { pathToFileURL } from "node:url";
import {
  cleanupOwned,
  localDocker,
  parseDockerJson,
  resolveLocalEndpoint,
  toolEnvironment,
  validateLocalEndpoint,
  type Executor,
} from "./dockerTestSupport.js";

const endpoint = "unix:///var/run/docker.sock";
const runId = "b".repeat(32);
const name = `mp-b2ba-${runId}`;
const image = "reviewed-image";
const id = "a".repeat(64);
const fakeSecret = "B2BA_SYNTHETIC_SECRET_MUST_NEVER_REACH_REPORTER";
const vitestRequire = createRequire(createRequire(import.meta.url).resolve("vitest/package.json"));
const { serializeError } = (await import(
  pathToFileURL(vitestRequire.resolve("@vitest/utils/error")).href
)) as {
  serializeError: (error: unknown) => unknown;
};

describe("sanitized Docker diagnostics", () => {
  it.each(["EACCES", "EPERM", "ETIMEDOUT", "ENOENT", "unknown"])(
    "discards all captured %s error fields",
    async (code) => {
      const raw = Object.assign(new Error(fakeSecret), {
        code,
        stdout: fakeSecret,
        stderr: fakeSecret,
        output: [fakeSecret],
        env: { password: fakeSecret },
        spawnargs: [fakeSecret],
      });
      Object.defineProperty(raw, "cause", { value: { password: fakeSecret }, enumerable: false });
      const execute: Executor = async () => {
        throw raw;
      };
      const error = await localDocker(endpoint, execute, "linux")
        .run("inspect", ["inspect", id])
        .catch((value: unknown) => value);
      expect(error).toBeInstanceOf(Error);
      expect(error === raw).toBe(false);
      expect(inspect(error, { showHidden: true, depth: 10 }).includes(fakeSecret)).toBe(false);
      expect(JSON.stringify(serializeError(error)).includes(fakeSecret)).toBe(false);
      for (const key of ["stdout", "stderr", "output", "env", "cause", "spawnargs"])
        expect(Object.hasOwn(error as object, key)).toBe(false);
    },
  );
  it("sanitizes hostile accessors as well as ordinary subprocess failures", async () => {
    const error = await localDocker(
      endpoint,
      async () => {
        throw Object.defineProperty({}, "code", {
          get() {
            throw new Error(fakeSecret);
          },
        });
      },
      "linux",
    )
      .run("inspect", ["inspect", id])
      .catch((value: unknown) => value);
    expect(JSON.stringify(serializeError(error)).includes(fakeSecret)).toBe(false);
  });
  it("does not expose malformed inspection payloads through JSON parser errors", () => {
    let error: unknown;
    try {
      parseDockerJson(`invalid ${fakeSecret}`, "inspect");
    } catch (value) {
      error = value;
    }
    expect(error).toBeInstanceOf(Error);
    expect(JSON.stringify(serializeError(error)).includes(fakeSecret)).toBe(false);
  });
  it("passes no unrelated secret or Docker override through the allowlisted environment", () => {
    const env = toolEnvironment({
      PATH: "tools",
      DOCKER_HOST: "remote",
      DOCKER_CONTEXT: "remote",
      DATABASE_URL: fakeSecret,
      PROVIDER_KEY: fakeSecret,
    });
    expect(Object.keys(env)).toEqual(["PATH"]);
  });
});

describe("local Docker endpoint binding", () => {
  it.each([
    "tcp://127.0.0.1:2375",
    "tcp://remote:2376",
    "ssh://remote",
    "http://remote",
    "unix://remote/docker.sock",
    "unix:///tmp/../docker.sock",
  ])("rejects remote/unsafe endpoint %s before execution", async (host) => {
    let calls = 0;
    await expect(
      resolveLocalEndpoint(
        { DOCKER_HOST: host },
        async () => {
          calls++;
          return "";
        },
        "linux",
      ),
    ).rejects.toThrow("B2BA_LOCAL_DOCKER_ENDPOINT_REQUIRED");
    expect(calls).toBe(0);
  });
  it("rejects conflicting explicit host and context without consulting a daemon", async () => {
    await expect(
      resolveLocalEndpoint(
        { DOCKER_HOST: endpoint, DOCKER_CONTEXT: "remote" },
        async () => {
          throw new Error("must not execute");
        },
        "linux",
      ),
    ).rejects.toThrow("B2BA_DOCKER_CONFIGURATION_CONFLICT");
  });
  it("rejects a remote endpoint obtained from a named context", async () => {
    const calls: string[][] = [];
    await expect(
      resolveLocalEndpoint(
        { DOCKER_CONTEXT: "remote" },
        async (request) => {
          calls.push(request.args);
          return JSON.stringify("ssh://remote");
        },
        "linux",
      ),
    ).rejects.toThrow("B2BA_LOCAL_DOCKER_ENDPOINT_REQUIRED");
    expect(calls.map((args) => args.slice(0, 2))).toEqual([["context", "inspect"]]);
  });
  it("fails closed when current-context resolution is unavailable", async () => {
    await expect(
      resolveLocalEndpoint(
        {},
        async () => {
          throw new Error(fakeSecret);
        },
        "linux",
      ),
    ).rejects.toThrow("B2BA_DOCKER_CONTEXT_FAILED");
  });
  it("binds every daemon call to the resolved Unix socket", async () => {
    const calls: string[][] = [];
    const execute: Executor = async ({ args }) => {
      calls.push(args);
      return args[0] === "context" && args[1] === "show" ? "default\n" : JSON.stringify(endpoint);
    };
    const selected = await resolveLocalEndpoint({}, execute, "linux");
    await localDocker(selected, execute, "linux").run("inspect", ["inspect", id]);
    expect(calls.at(-1)).toEqual(["--host", endpoint, "inspect", id]);
  });
  it("accepts Docker Desktop named pipes and rejects the wrong platform transport", () => {
    expect(validateLocalEndpoint("npipe:////./pipe/docker_engine", "win32")).toContain("npipe:");
    expect(() => validateLocalEndpoint(endpoint, "win32")).toThrow();
    expect(() => validateLocalEndpoint("npipe:////./pipe/docker_engine", "linux")).toThrow();
  });
});

describe("task-owned cleanup after partial provisioning", () => {
  const info = {
    Id: id,
    Name: `/${name}`,
    Config: { Image: image, Labels: { "market-pigeon.b2ba": runId } },
  };
  it("proves absence only from a successful exact-name lookup", async () => {
    const calls: string[][] = [];
    const docker = localDocker(
      endpoint,
      async ({ args }) => {
        calls.push(args);
        return "";
      },
      "linux",
    );
    expect((await cleanupOwned(docker, name, runId, image)).state).toBe("absent");
    expect(calls).toHaveLength(1);
  });
  it("recovers a created container without receiving its ID and verifies removal", async () => {
    let found = true;
    const calls: string[][] = [];
    const docker = localDocker(
      endpoint,
      async ({ args }) => {
        calls.push(args);
        if (args[2] === "ps") return found ? id.slice(0, 12) : "";
        if (args[2] === "inspect") return JSON.stringify([info]);
        if (args[2] === "rm") {
          found = false;
          return id;
        }
        throw new Error("unexpected operation");
      },
      "linux",
    );
    expect((await cleanupOwned(docker, name, runId, image)).state).toBe("removed");
    expect(calls.find((args) => args[2] === "rm")?.at(-1)).toBe(id);
    expect((await cleanupOwned(docker, name, runId, image)).state).toBe("absent");
  });
  it.each(["lookup", "inspect", "remove", "confirmation"])(
    "reports %s failure as uncertain, never absent or removed",
    async (stage) => {
      let listed = 0;
      const docker = localDocker(
        endpoint,
        async ({ args }) => {
          const op = args[2];
          if (
            (stage === "lookup" && op === "ps") ||
            (stage === "inspect" && op === "inspect") ||
            (stage === "remove" && op === "rm") ||
            (stage === "confirmation" && op === "ps" && listed > 0)
          )
            throw new Error(fakeSecret);
          if (op === "ps") {
            listed++;
            return id;
          }
          return op === "inspect" ? JSON.stringify([info]) : id;
        },
        "linux",
      );
      expect(await cleanupOwned(docker, name, runId, image)).toEqual({
        state: "uncertain",
        containerName: name,
        reason:
          stage === "lookup"
            ? "lookup_unavailable"
            : stage === "inspect"
              ? "inspection_unavailable"
              : stage === "remove"
                ? "removal_failed"
                : "confirmation_unavailable",
      });
    },
  );
  it("does not remove a container with mismatched ownership", async () => {
    let removed = false;
    const docker = localDocker(
      endpoint,
      async ({ args }) => {
        if (args[2] === "ps") return id;
        if (args[2] === "rm") removed = true;
        return JSON.stringify([{ ...info, Config: { ...info.Config, Labels: {} } }]);
      },
      "linux",
    );
    expect((await cleanupOwned(docker, name, runId, image)).state).toBe("uncertain");
    expect(removed).toBe(false);
  });
});
