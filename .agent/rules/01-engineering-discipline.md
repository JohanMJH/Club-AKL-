---
trigger: always_on
---
# Core Engineering Discipline (Club AKL)

- ALWAYS read `ARCHITECTURE.md` at the project root before proposing or making structural edits.
- ALWAYS present a concise step-by-step plan and the exact list of files to modify BEFORE editing code on multi-file tasks.
- NEVER leave hardcoded mock/dummy states (e.g., fake XP `2.840`, fake streak `14 Hari`, fake freeze `2`, or static timestamp `13:45:00`) in production components. Unauthenticated users (`session === null`) MUST see an explicit Login/Landing state.
- NEVER break the Keep List: PWA installability/manifest, minimalist monochrome dark-mode UI aesthetic, dual-navigation architecture (desktop sidebar + mobile bottom bar), and Admin CMS & Parser workflow.
- ALWAYS keep edits strictly scoped to the active task. Do not refactor unrelated modules or rename existing exports unless explicitly requested.
- ALWAYS run typecheck and production build verification (e.g., `npm run build`) and resolve all errors before declaring a task complete.
