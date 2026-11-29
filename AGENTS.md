# Public engineering workspace

This repository is rushidea/libereal-public. Develop generic application code, promotion/pricing engines, schemas and synthetic tests here.

Use the local .agents/skills/astra-orchestrator/SKILL.md for complex tasks when its trigger conditions match.

For Harness or BoardUI work, first read `docs/boardui-source-review.md` and the preparation/continuation section of `docs/harness-workspace.md`, then the scoped AGENTS files. Check existing upstream capabilities and record a reuse decision before implementing an equivalent component or runtime mechanism.

Never import legacy Git history, old branches/tags, private business configuration, supplier-specific formulas, real SKU/price/discount rules, supplier documents, real customer/order data, databases, secrets or deployment assets.

Public CI must run independently on GitHub-hosted runners without private repository checkout or commercial secrets. Use the Owner-approved Node 26.13.0 version pinned in .node-version and .github/workflows/ci.yml.

Feature changes enter integration branches through pull requests. If staging-main is used, require the catalog/search/filter/promotion validation gate before merging. Production deployment is a separate private operation with an explicit human decision gate.

Private data and internal operations belong in rushidea/libereal-private. Do not use the legacy rushidea/libereal repository as the default development target.
