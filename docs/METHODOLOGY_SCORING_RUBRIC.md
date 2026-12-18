# Methodology Scoring Rubric

> **Rubric version:** v1.1 · **Criteria last changed:** v1.0 (April 2026) · **Next scheduled review:** April 2027
>
> Changes to this rubric follow the [review process](#review-process-for-rubric-changes) and must add an entry to the [Changelog](#changelog). CI (`node scripts/check-docs.mjs`) checks that the version above matches the newest changelog entry.

## Overview
All carbon projects registered on CarbonLedger must achieve a minimum score of **70 out of 100** on the methodology assessment. Projects scoring below 70 are automatically rejected during registration.

## Scoring Framework

Projects are evaluated across five key dimensions:

### 1. Additionality (0-30 points)

The project must demonstrate that carbon removal/avoidance would not have occurred without the carbon credit financing.

**Excellent (25-30):**
- Clear financial additionality demonstrated with third-party validation
- Technology or approach is innovative and not widely adopted
- Strong counterfactual analysis showing no alternative revenue streams
- Independent audit of additionality claims

**Good (20-24):**
- Demonstrated financial barriers partially overcome by carbon revenue
- Some innovation but with established precedents
- Basic counterfactual analysis provided
- Internal verification of additionality

**Fair (15-19):**
- Minimal additionality; project likely viable without carbon revenue
- Conventional approach with limited innovation
- Weak or no counterfactual analysis
- Reliance on common practice baselines

**Poor (0-14):**
- No demonstrable additionality
- Business-as-usual activities
- Cannot pass regulatory additionality standards (e.g., CDM, VCS)

> **Rationale — Additionality (30 pts, the largest weight).** A credit that pays for an outcome that would have happened anyway causes no change in emissions, so the credit is worthless however well it is measured. Additionality is the first test in VCS, Gold Standard and the CDM additionality tool, and it is the most common reason credits are later found to be invalid. It therefore carries the most weight. Weak additionality is hard to offset with strength elsewhere: a project at the top of the Poor band (14) needs 56 of the remaining 70 points (80%) to reach the threshold. See the [known gap](#thresholds) below.

### 2. Quantification & Monitoring (0-25 points)

Rigorous measurement, reporting, and verification of carbon impacts.

**Excellent (22-25):**
- High-precision quantification using multiple independent methods
- Continuous monitoring with real-time data feeds
- Satellite/GIS verification with Planet Labs or similar
- Uncertainty quantification < 10%
- Third-party verification (e.g., Verra, Gold Standard)

**Good (17-21):**
- Robust quantification using established methodologies
- Periodic monitoring with field sampling
- Satellite imagery verification
- Uncertainty quantification 10-20%
- Independent third-party verification

**Fair (12-16):**
- Standard quantification using published methodologies
- Annual or biennial monitoring
- Basic satellite data usage
- Uncertainty quantification 20-30%
- Limited verification history

**Poor (0-11):**
- Ad-hoc or inconsistent quantification
- No systematic monitoring
- No satellite verification
- Uncertainty > 30%
- Self-reported claims only

> **Rationale — Quantification & Monitoring (25 pts).** Every tonne minted on-chain is a claim about a measured quantity. If that measurement is uncertain, the credit supply is over-issued at the source, and no later control can fix it. The uncertainty bands (< 10%, 10–20%, 20–30%, > 30%) follow the discount ranges that registries commonly apply to uncertain estimates. Satellite verification is rewarded because CarbonLedger's oracle can check it independently ([Oracle Verification](#oracle-verification)), rather than relying on the developer's self-report.

### 3. Permanence & Risk Management (0-20 points)

Strategies to ensure long-term carbon storage and manage reversal risks.

**Excellent (17-20):**
- 100+ year permanence or equivalent buffer pool contributions
- Comprehensive risk mitigation (fire, disease, climate change)
- Buffer reserve ≥ 20% of total credits issued
- Insurance or financial mechanisms for reversals
- Regular risk assessments with adaptive management

**Good (14-16):**
- 50+ year permanence or significant buffer pool
- Documented risk mitigation strategies
- Buffer reserve 10-20%
- Planned insurance/financial mechanisms
- Periodic risk assessments

**Fair (10-13):**
- 10-50 year permanence with buffer pool
- Basic risk mitigation identified
- Buffer reserve 5-10%
- Ad-hoc risk management
- Limited assessment frequency

**Poor (0-9):**
- Temporary storage only (< 10 years)
- No documented risk mitigation
- No buffer pool
- No insurance or financial backing
- No formal risk assessment

> **Rationale — Permanence & Risk Management (20 pts).** A retired credit is permanent on-chain, but the carbon it represents can be released again, for example by fire, disease or land-use change. Permanence covers that gap between the ledger and the physical world. The buffer-pool bands (≥ 20%, 10–20%, 5–10%) bracket the non-permanence buffer contributions that major registries require from nature-based projects. It is weighted below quantification because buffer pools and insurance can partly compensate for reversals after the fact; over-issuance cannot be compensated.

### 4. Leakage & Co-Benefits (0-15 points)

Addressing potential displacement of emissions and delivering additional benefits.

**Excellent (13-15):**
- Comprehensive leakage analysis with mitigation
- Quantified and verified beyond-carbon co-benefits
- UN SDG alignment with 5+ goals
- Strong community engagement and benefit-sharing
- Positive biodiversity impact

**Good (10-12):**
- Documented leakage assessment
- Verified co-benefits in 2-3 areas
- UN SDG alignment with 3-4 goals
- Community consultation documented
- Neutral or positive biodiversity impact

**Fair (7-9):**
- Basic leakage considerations
- Noted co-benefits without full verification
- UN SDG alignment with 1-2 goals
- Limited community engagement
- Mixed biodiversity impact

**Poor (0-6):**
- No leakage analysis
- No verified co-benefits
- No SDG alignment
- No community engagement
- Negative biodiversity impact

> **Rationale — Leakage & Co-Benefits (15 pts).** Leakage, meaning emissions displaced outside the project boundary, reduces the project's net impact, so it is scored. Co-benefits (SDGs, community, biodiversity) do not change the tonne count, but buyers price them and they guard against projects that cause social or ecological harm. The two are combined, and given a lower weight than the three carbon-integrity criteria, so that a strong co-benefits story cannot make up for weak carbon integrity.

### 5. Governance & Transparency (0-10 points)

Project governance, stakeholder engagement, and data transparency.

**Excellent (9-10):**
- Independent governance board with stakeholders
- 100% transparent data (on-chain + public documentation)
- Regular independent audits
- Clear grievance mechanisms
- Full supply chain traceability

**Good (7-8):**
- Multi-stakeholder governance structure
- Public documentation of all claims
- Annual independent audits
- Documented grievance process
- Good supply chain visibility

**Fair (5-6):**
- Basic governance structure
- Selective data disclosure
- Biennial audits
- Informal grievance handling
- Limited supply chain visibility

**Poor (0-4):**
- No formal governance
- Opaque data and claims
- No independent audits
- No grievance mechanism
- Opaque supply chain

> **Rationale — Governance & Transparency (10 pts, the smallest weight).** Good governance makes the other four scores easier to trust and to audit later, but it does not by itself create or measure carbon impact. It has the smallest weight because CarbonLedger already provides baseline transparency: the on-chain record, IPFS metadata and the oracle audit chain. This criterion rewards governance beyond that baseline.

## Scoring Methodology

### Total Score Calculation
```
Total Score = Additionality + Quantification + Permanence + Leakage + Governance
```

### Thresholds
- **90-100:** Exceptional (Premium tier pricing)
- **80-89:** Strong (Standard tier)
- **70-79:** Acceptable (Entry tier) ← Minimum threshold for registration
- **<70:** Rejected

> **Rationale — 70-point threshold.** 70 is the point at which a project must
> be clearly better than average on the rubric as a whole. A project rated
> Fair on every criterion scores at most 63 (19 + 16 + 13 + 9 + 6) and fails.
> A project needs roughly Good on every criterion (Good range: 68–81) to pass.
> The threshold is enforced on-chain in `carbon_registry::register_project`
> (`CarbonError::MethodologyScoreLow`) and monitored by `carbon_oracle`.
> Changing it therefore needs a contract change as well as a rubric change
> (see [review process](#review-process-for-rubric-changes)).
>
> **Known gap:** the threshold applies to the total only. The four
> non-additionality criteria add up to exactly 70, so in theory a project
> with a perfect score everywhere else passes with 0 for Additionality.
> Verifiers should treat a Poor additionality score as grounds for
> rejection. A per-criterion minimum would need a contract change and is
> flagged for the April 2027 review.
>
> **Rationale — tier boundaries.** *Exceptional* (90+) is only reachable
> with Excellent on nearly every criterion: the Excellent band minimums add up
> to 86. *Strong* (80–89) starts where the Good range tops out (81),
> so it needs some Excellent scores. *Acceptable* (70–79) is a solid Good. The frontend badge uses
> the same 70 and 80 boundaries.

### Registration Process
1. Developer submits project with self-assessment score
2. Oracle satellite monitoring verifies key quantifications
3. Independent verifier validates full assessment
4. On-chain registration requires score ≥ 70
5. Score stored immutably with project record
6. Annual reassessment required, score updates on-chain

## Implementation on CarbonLedger

### Smart Contract Enforcement
- `carbon_registry::register_project()` validates `methodology_score >= 70`
- Rejection with clear error if threshold not met
- Score stored in `CarbonProject` struct permanently

### Oracle Verification
- Satellite monitoring (Planet Labs / Google Earth Engine) validates quantification
- Oracle submits `methodology_score` with each monitoring period
- On-chain warning event if score drops below 70 after registration

### Frontend Display
- Score prominently displayed on project detail page
- Color-coded badge: Green (≥80), Yellow (70-79), Red (<70)
- Full rubric available in project documentation

## Appeals & Reassessment

Projects may appeal scoring decisions with:
1. Additional documentation/evidence
2. Third-party expert review
3. On-chain vote by staked verifiers
4. Updated score after 90-day period

Reassessment triggers:
- Annual review (automatic)
- Significant project modifications
- Monitoring data indicating score degradation
- Stakeholder petition with 500+ signed verifications

## Review Process for Rubric Changes

Changes to the rubric affect which projects can register and how credits are
priced, so they are governed changes, not routine doc edits.

1. **Proposal.** Open a GitHub issue labelled `methodology-rubric` that
   describes the change: the criterion, point range or threshold affected,
   the evidence behind it (registry standard update, ICVCM/CCP guidance,
   appeal outcomes, monitoring data), and the expected effect on existing
   projects.
2. **Impact analysis.** For any change to points, bands or thresholds, list the
   registered projects whose score or tier would change. A threshold change
   also needs the matching change to `carbon_registry` and `carbon_oracle`,
   their tests, and a contract upgrade plan ([Upgrade Guide](UPGRADE_GUIDE.md)).
3. **Pull request.** One PR updates this document. It must:
   - update the rationale block of every criterion it changes;
   - bump the **Rubric version** in the header (major for threshold or weight
     changes, minor for band or wording changes, patch for clarifications);
   - add a [Changelog](#changelog) entry with the date, the change, the reason
     and the issue number;
   - use a commit message of the form
     `docs(rubric): vX.Y — <summary> (closes #NNN)`, so the reason is also
     recorded in Git history.
4. **Approval.** At least two maintainer approvals are required, one of them
   from someone with carbon-methodology expertise (a verifier-domain reviewer).
   A threshold or weight change also needs approval from a smart-contract
   maintainer.
5. **Notice.** Changes that lower a registered project's tier, or make it fail,
   take effect at that project's next annual reassessment, not immediately.
   Affected developers are notified when the PR merges.

### Review Cadence

- **Scheduled:** the rubric is reviewed once a year, in **April** (the
  anniversary of v1.0). The review is recorded in the changelog even when
  nothing changes ("Annual review — no changes").
- **Triggered:** a review starts outside the schedule when any of these happens:
  - VCS, Gold Standard, CDM/Article 6.4 or ICVCM Core Carbon Principles
    publish a change to additionality, quantification or permanence
    requirements;
  - three or more scoring appeals in 12 months succeed on the same criterion;
  - oracle monitoring shows systematic score degradation after registration,
    across several projects of the same type;
  - a change to the on-chain threshold is proposed.

## Changelog

Newest first. Every change to criteria, point ranges, bands, thresholds or
rationale must add an entry here (see [review process](#review-process-for-rubric-changes)).

| Version | Date | Change | Reason | Ref |
|---------|------|--------|--------|-----|
| v1.1 | December 2026 | Added inline rationale for each criterion, the 70-point threshold and the tier boundaries. Added the review process, review cadence and this changelog. **No change to criteria, points or thresholds.** | Earlier edits to the rubric left no record of why criteria changed (Git history shows only the final state). The rationale was reconstructed from the v1.0 sources below and should be confirmed at the April 2027 review. | #1718 |
| v1.0 | April 2026 | Initial rubric: five criteria (30/25/20/15/10), 70-point registration threshold, three pricing tiers. | Based on the VCS, Gold Standard and CDM methodologies. Intermediate edits before v1.1 were not recorded. | — |