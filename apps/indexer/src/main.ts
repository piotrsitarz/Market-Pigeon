import { createRobinhoodPublicClient, robinhoodChain } from "@market-pigeon/chain";
import { getEnv } from "@market-pigeon/config";

const env = getEnv();
const publicClient = createRobinhoodPublicClient(env.ROBINHOOD_RPC_URL);

let heartbeat: NodeJS.Timeout | undefined;
let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  console.log(`[indexer] received ${signal}, shutting down`);

  if (heartbeat) {
    clearInterval(heartbeat);
    heartbeat = undefined;
  }

  console.log("[indexer] shutdown complete");
  process.exit(0);
}

function main(): void {
  console.log("[indexer] starting");
  console.log(`[indexer] chainId=${robinhoodChain.id}`);
  console.log(`[indexer] clientChainId=${publicClient.chain?.id ?? robinhoodChain.id}`);
  console.log("[indexer] RPC configured");

  heartbeat = setInterval(() => {
    // Keeps process alive until SIGINT/SIGTERM for MP-001 lifecycle verification.
  }, 60_000);

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });

  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  console.log("[indexer] started");
}

main();
