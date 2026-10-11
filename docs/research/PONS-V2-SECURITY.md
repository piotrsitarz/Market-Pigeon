# Pons V2 — Security / Admin Authority Research

- Status: Attributed research; no runtime capability or security verdict
- Reviewed: 2026-10-11
- Network: Robinhood Chain, chain ID `4663`

## Independent assessment and official audits

Source: [Hackerbane assessment HACK-AR-2026-PONS-FAMILY](https://hackerbane.com/reports/hackerbane-HACK-AR-2026-pons-family.html),
review conducted 2026-09-03–13; report dated 2026-09-13, revision 0.5 dated
2026-10-05. Scope spans live explorer-verified V1/V2 source, with storage sampled
2026-09-13. Counts cover both generations: 0 Critical, 2 High, 10 Medium,
16 Low, 12 Informational. No Foundry fuzzing or Slither run is attached.

Hackerbane is an independent assessment, not one of the three official Pons
audits. The [official V2 audit section](https://docs.ponsfamily.com/v2), reviewed
2026-10-11, lists SB Security, Dingbats, and Pashov Audit Group as in progress.
This is a dated documentation status, not deployment clearance.

## Material source-reported findings

The Hackerbane report describes:

- HACK-01 (High): owner can redirect creator fees after three days; creator
  handoff does not cancel the override; vault beneficiary follows.
- HACK-02 (High): unseedable swept graduation reserves can be sent to an arbitrary
  recipient after seven days, without enforced buyer redistribution.
- HACK-20 (Low): owner Safe also receives protocol fees and controls pair
  approvals, forwarder, future launch settings, and sweep operator.
- HACK-04/09 (Medium): curve/hook fees need not match; live trading lacks pause.
- HACK-16 (Low): native quote is omitted by pool-fee rescue.
- HACK-29 (Informational): reviewed Git HEAD `79e99ef` does not match the live V2
  build; no matching Git SHA identified.

Report remediation record: all 40 findings PENDING at 2026-09-13; no live-tree
patch or remediation plan included. Current remediation is not independently
confirmed by this documentation review.

## Contract / evidence references

The assessment's references are research coordinates, not new runtime registry
entries or blanket ABI approval:

| Surface                              | Evidence reference / contract                                                                                                                                                                                                            |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fee override and graduation recovery | [V2 factory verified source](https://robinhoodchain.blockscout.com/address/0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e?tab=contract); report sections 4.1–4.2: `setCreatorFeeRecipient`, `forceSweptGraduation`, `rescueSweptGraduation`. |
| Pool fee routing/operator            | [V2 hook verified source](https://robinhoodchain.blockscout.com/address/0xE5e702641Ea86F4ae6cC3cDaeD2B886f976Be044?tab=contract); report sections 4.16/4.20.                                                                             |
| Credit / claim evidence              | [Fee escrow](https://robinhoodchain.blockscout.com/address/0xd3AFEB2a57f70eF218Aa82451c51B2fb0416Ac9e?tab=contract); verify recipients, assets, and credit/claim events independently.                                                   |
| Buyback beneficiary                  | [Buyback vault](https://robinhoodchain.blockscout.com/address/0x42df2a798f82289E177311362e8f5ccC45c1219c?tab=contract); report section 4.1.                                                                                              |

The public docs frame fee override as community takeover/recovery and describe
delayed graduation recovery. Those stated purposes do not establish the actual
limits on authority. Resolve purpose versus enforced constraints using deployed
bytecode, anchored calls/state/events, then verified explorer source, official
documentation, and repository candidate source, in that order. Relevant review
anchors, hashes, and exact fragments must be verified before a new capability.

## Market Pigeon product implications

`Protocol / admin authority` is a future Rich X-Ray intelligence category, not
implemented by this update. Present who can act, the affected value flow, limits,
timelocks, observed state, deployment/version, and evidence date. Keep launch-time
policy separate from mutable administration and historical recipient changes.

Treat report severity as an attributed assessment. Individual authority/control
facts must not become SAFE / UNSAFE verdicts or a single unexplained safety score.
An audit engagement, liquidity lock, or protocol-authoritative relationship does
not establish general token safety or external identity ownership.

Fresh deployment evidence is needed before displaying these controls as verified
runtime facts. Pending findings are review inputs for the separate `$PIGEON`
launch gate, not proof of current remediation or permission to deploy. Maintain
the existing ADR-002/003/004 boundaries; no new ADR or implementation is required.
