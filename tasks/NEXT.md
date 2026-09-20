# Next actions

Updated: 2026-09-20

## Now

1. Review and merge the MP-002A completion and MP-003 staging documentation PR.
2. Create a new implementation branch and a fresh Codex context for MP-003A.
3. Implement only the finite, single-worker Pons V2 backfill defined in
   `tasks/MP-003.md`.
4. Add the minimum persistence model, versioned stream claim/checkpoint,
   source-ingress provenance gate, hard per-run limits, and detection-only
   canonicality checks.
5. Verify with offline tests, an opt-in PostgreSQL integration test, and one
   opt-in archive-RPC smoke run over a small explicit range.
6. Review the implementation PR before planning any live polling.

## After MP-003A

1. MP-003B: design and review a single-worker live indexer with an isolated live
   cursor, persistent daily cap/alerts, circuit breaking, and bounded automatic
   reorg reconciliation.
2. MP-003C: only when measured load requires it, design concurrent workers,
   provider fallback, response compression, and shared multi-scope budgets.
3. Expose a minimal token directory and Passport data path after persisted
   canonical data is reliable.
4. Evaluate Pons V1 historical coverage as a separate adapter.
5. Perform `MP-R-001` source discovery without blocking the V2 product slice.
6. Add metadata only after a dedicated SSRF/content-safety design and review.

## Do not do yet

- run a scheduler or unattended continuous indexer;
- implement MP-003B/MP-003C behavior inside MP-003A;
- contact Pons for a launch whitelist without a concrete launch/demo need;
- decide `$PIGEON` utility or deploy a token;
- fetch arbitrary token metadata URLs;
- implement signing, trading, or transaction submission;
- build reviews or Proof of Pigeon;
- pay for production hosting before measured usage justifies it.

## Contact-Pons trigger

Contact Pons when:

- a demonstrable Pigeon Passport/X-Ray slice exists;
- Market Pigeon positioning is stable;
- a real product link or demo can be shared;
- launch access or collaboration is relevant.

Earlier technical contact is justified only when required to confirm a deployed
ABI or obtain testnet access.
