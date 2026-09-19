# Next actions

Updated: 2026-09-19

## Now

1. Review and merge the MP-002 documentation foundation.
2. Start MP-002A from `tasks/MP-002.md`.
3. Verify the Pons V2 deployment and minimal ABI against live chain evidence.
4. Implement the read-only connectivity proof in the existing indexer boundary.
5. Run the opt-in live smoke command only when `ROBINHOOD_RPC_URL` is available.
6. Review the implementation before starting persistence or MP-002B.

## Planned after MP-002A

- evaluate and implement Pons V1 historical coverage as a separate adapter;
- define the minimal persistent lifecycle indexer;
- perform `MP-R-001` source discovery without blocking the first V2 slice.

## Do not do yet

- contact Pons for a launch whitelist without a concrete launch/demo need
- decide `$PIGEON` utility
- deploy a token
- fetch arbitrary token metadata URLs
- implement signing, trading, or transaction submission
- build reviews or Proof of Pigeon
- pay for production hosting

## Contact-Pons trigger

Contact Pons when:

- a demonstrable Pigeon Passport/X-Ray slice exists;
- Market Pigeon positioning is stable;
- a real product link or demo can be shared;
- launch access or collaboration is relevant.

Earlier technical contact is justified only when required to confirm a deployed
ABI or obtain testnet access.
