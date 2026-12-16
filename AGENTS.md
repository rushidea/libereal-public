# Public engineering workspace

This repository is rushidea/libereal-public. Develop generic application code, promotion/pricing engines, schemas and synthetic tests here.

Never import legacy Git history, old branches/tags, private business configuration, supplier-specific formulas, real SKU/price/discount rules, supplier documents, real customer/order data, databases, secrets or deployment assets.

Public CI must run independently on GitHub-hosted runners without private repository checkout or commercial secrets. Use the Owner-approved Node 26.13.0 version pinned in .node-version and .github/workflows/ci.yml.

Feature changes enter main through pull requests and require the catalog/search/filter/promotion validation gate before merging. Keep experimental or unready work on short-lived feature branches rather than a long-lived staging-main branch. Production deployment is a separate private operation with an explicit human decision gate.

## UI & Design Standards

Before creating, modifying, or auditing any storefront or admin page, card, filter, table, modal, or promotion hub, read [docs/design/README.md](docs/design/README.md) and activate the [.agents/skills/libereal-design/SKILL.md](.agents/skills/libereal-design/SKILL.md) skill. Follow [docs/design/copywriting-and-typography-guidelines.md](docs/design/copywriting-and-typography-guidelines.md), [docs/design/editorial-design-principles.md](docs/design/editorial-design-principles.md), [docs/design/design-vocabulary.md](docs/design/design-vocabulary.md), and [docs/design/promotion-catalog-guidelines.md](docs/design/promotion-catalog-guidelines.md) for copywriting/typography hierarchy, copy restraint, 50/50 left-copy/right-packshot card structure, product-first search, color tokens (`--brand-color-primary`, `uiSurfaces.*`), day/night parity, and mobile (`>=44px`) touch targets.

Private data and internal operations belong in rushidea/libereal-private. Do not use the legacy rushidea/libereal repository as the default development target.
