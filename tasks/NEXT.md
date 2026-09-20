# Next actions

Updated: 2026-09-20

## Now

1. Review and merge the MP-002A completion documentation PR.
2. Start MP-003 from `tasks/MP-003.md` in a new implementation branch and Codex
   context.
3. Design the smallest persistent Pons V2 slice: run state, verified launch
   facts, checkpoints, quarantined evidence, and reorg handling.
4. Implement bounded backfill first, then bounded live ingestion.
5. Add structured diagnostics, metrics, retry policy, circuit breaking, and RPC
   budget enforcement before any continuous unattended run.
6. Verify the implementation with offline tests, a controlled database
   integration test, and an opt-in live smoke run.

## Planned after the persistent V2 foundation

- expose a minimal token directory and Passport data path;
- evaluate and implement Pons V1 historical coverage as a separate adapter;
- perform `MP-R-001` source discovery without blocking the V2 product slice;
- add metadata only after a dedicated SSRF/content-safety design and review.

## Do not do yet

- contact Pons for a launch whitelist without a concrete launch/demo need
- decide `$PIGEON` utility
- deploy a token
- fetch arbitrary token metadata URLs
- implement signing, trading, or transaction submission
- build reviews or Proof of Pigeon
- run an unbounded continuous indexer
- pay for production hosting before measured usage justifies it

## Contact-Pons trigger

Contact Pons when:

- a demonstrable Pigeon Passport/X-Ray slice exists;
- Market Pigeon positioning is stable;
- a real product link or demo can be shared;
- launch access or collaboration is relevant.

Earlier technical contact is justified only when required to confirm a deployed
ABI or obtain testnet access.
