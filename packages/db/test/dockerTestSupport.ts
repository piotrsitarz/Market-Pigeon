// Verification-only Docker boundary. Never exposes subprocess errors or diagnostics.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
export type Operation =
  "context" | "provision" | "inspect" | "version" | "lookup" | "remove" | "stats";
type Execution = { file: string; args: string[]; env: NodeJS.ProcessEnv; timeout: number };
export type Executor = (request: Execution) => Promise<string>;
const operationNames: Record<Operation, string> = {
  context: "CONTEXT",
  provision: "PROVISION",
  inspect: "INSPECT",
  version: "VERSION",
  lookup: "LOOKUP",
  remove: "REMOVE",
  stats: "STATS",
};

export class DockerFailure extends Error {
  constructor(
    operation: Operation,
    code: "FAILED" | "TIMEOUT" | "DENIED" | "UNAVAILABLE" | "INVALID_OUTPUT",
  ) {
    super(`B2BA_DOCKER_${operationNames[operation]}_${code}`);
    this.name = "DockerFailure";
  }
}

export function toolEnvironment(source = process.env): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const key of [
    "PATH",
    "Path",
    "SystemRoot",
    "SYSTEMROOT",
    "WINDIR",
    "ComSpec",
    "PATHEXT",
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "TEMP",
    "TMP",
    "XDG_RUNTIME_DIR",
    "DOCKER_CONFIG",
  ])
    if (source[key] !== undefined) result[key] = source[key];
  return result;
}

const defaultExecutor: Executor = async ({ file, args, env, timeout }) => {
  const result = await exec(file, args, {
    env,
    timeout,
    encoding: "utf8",
    maxBuffer: 524_288,
    windowsHide: true,
    killSignal: "SIGKILL",
  }); // execFile always captures both output streams.
  return result.stdout;
};

async function safeExecute(
  operation: Operation,
  request: Execution,
  executor: Executor,
): Promise<string> {
  try {
    return await executor(request);
  } catch (error) {
    // Inspect only controlled primitive error fields, then discard the original object completely.
    let code: "FAILED" | "TIMEOUT" | "DENIED" | "UNAVAILABLE" = "FAILED";
    try {
      const value =
        error && typeof error === "object" ? (error as { code?: unknown; killed?: unknown }) : {};
      code =
        value.code === "EACCES" || value.code === "EPERM"
          ? "DENIED"
          : value.code === "ENOENT"
            ? "UNAVAILABLE"
            : value.code === "ETIMEDOUT" || value.killed === true
              ? "TIMEOUT"
              : "FAILED";
    } catch {
      /* Even hostile accessor failures are discarded. */
    }
    throw new DockerFailure(operation, code);
  }
}

export function parseDockerJson<T>(text: string, operation: Operation): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new DockerFailure(operation, "INVALID_OUTPUT");
  }
}

export function validateLocalEndpoint(endpoint: string, platform = process.platform): string {
  if (typeof endpoint !== "string") throw new Error("B2BA_LOCAL_DOCKER_ENDPOINT_REQUIRED");
  const windows = /^npipe:\/{4}\.\/pipe\/[A-Za-z0-9_.-]{1,100}$/.test(endpoint);
  const unix =
    /^unix:\/\/\/[^\s\\\0]+\.sock$/.test(endpoint) && !endpoint.split("/").includes("..");
  if (endpoint.length > 256 || !(platform === "win32" ? windows : unix))
    throw new Error("B2BA_LOCAL_DOCKER_ENDPOINT_REQUIRED");
  return endpoint;
}

export async function resolveLocalEndpoint(
  source = process.env,
  executor = defaultExecutor,
  platform = process.platform,
): Promise<string> {
  if (source.DOCKER_HOST && source.DOCKER_CONTEXT)
    throw new Error("B2BA_DOCKER_CONFIGURATION_CONFLICT");
  if (source.DOCKER_HOST) return validateLocalEndpoint(source.DOCKER_HOST, platform);
  const discover = (args: string[]) =>
    safeExecute(
      "context",
      { file: "docker", args, env: toolEnvironment(source), timeout: 5_000 },
      executor,
    );
  const context = source.DOCKER_CONTEXT || (await discover(["context", "show"])).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(context))
    throw new Error("B2BA_INVALID_DOCKER_CONTEXT");
  const encoded = await discover([
    "context",
    "inspect",
    "--format",
    "{{json .Endpoints.docker.Host}}",
    context,
  ]);
  const endpoint = parseDockerJson<unknown>(encoded, "context");
  if (typeof endpoint !== "string") throw new Error("B2BA_LOCAL_DOCKER_ENDPOINT_REQUIRED");
  return validateLocalEndpoint(endpoint, platform);
}

export function localDocker(
  endpoint: string,
  executor = defaultExecutor,
  platform = process.platform,
) {
  validateLocalEndpoint(endpoint, platform);
  return {
    endpoint,
    run: (operation: Operation, args: string[], password?: string) =>
      safeExecute(
        operation,
        {
          file: "docker",
          args: ["--host", endpoint, ...args],
          timeout: operation === "provision" ? 30_000 : 5_000,
          env: {
            ...toolEnvironment(),
            ...(password === undefined ? {} : { POSTGRES_PASSWORD: password }),
          },
        },
        executor,
      ),
  };
}
export type LocalDocker = ReturnType<typeof localDocker>;

export type Cleanup = {
  state: "absent" | "removed" | "uncertain";
  containerName: string;
  reason?:
    | "lookup_unavailable"
    | "inspection_unavailable"
    | "ownership_mismatch"
    | "removal_failed"
    | "confirmation_unavailable"
    | "still_present";
};
export async function cleanupOwned(
  docker: LocalDocker,
  containerName: string,
  runId: string,
  image: string,
): Promise<Cleanup> {
  if (containerName !== `mp-b2ba-${runId}` || !/^[0-9a-f]{32}$/.test(runId))
    throw new Error("B2BA_INVALID_CLEANUP_IDENTITY");
  // Successful list with no exact match proves absence. An inspect error proves nothing.
  const find = async () => {
    const output = await docker.run("lookup", [
      "ps",
      "--all",
      "--filter",
      `name=^/${containerName}$`,
      "--format",
      "{{.ID}}",
    ]);
    const ids = output.trim() ? output.trim().split(/\r?\n/) : [];
    if (ids.length > 1 || ids.some((id) => !/^[0-9a-f]{12,64}$/.test(id)))
      throw new DockerFailure("lookup", "INVALID_OUTPUT");
    return ids[0];
  };
  let stage: "lookup" | "inspect" | "remove" | "confirmation" = "lookup";
  try {
    const id = await find();
    if (!id) return { state: "absent", containerName };
    stage = "inspect";
    const info = parseDockerJson<
      Array<{ Id: string; Name: string; Config: { Image: string; Labels: Record<string, string> } }>
    >(await docker.run("inspect", ["inspect", id]), "inspect")[0];
    if (
      !info ||
      !/^[0-9a-f]{64}$/.test(info.Id) ||
      !info.Id.startsWith(id) ||
      info.Name !== `/${containerName}` ||
      info.Config.Image !== image ||
      info.Config.Labels?.["market-pigeon.b2ba"] !== runId
    )
      return { state: "uncertain", containerName, reason: "ownership_mismatch" };
    stage = "remove";
    await docker.run("remove", ["rm", "--force", "--volumes", info.Id]);
    stage = "confirmation";
    return (await find())
      ? { state: "uncertain", containerName, reason: "still_present" }
      : { state: "removed", containerName };
  } catch {
    return {
      state: "uncertain",
      containerName,
      reason:
        stage === "lookup"
          ? "lookup_unavailable"
          : stage === "inspect"
            ? "inspection_unavailable"
            : stage === "remove"
              ? "removal_failed"
              : "confirmation_unavailable",
    };
  }
}
