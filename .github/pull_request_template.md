## Description
A brief description of the changes in this PR.

<!--
Branch name check: your source branch must match
  <type>/<issue-number>-<short-description>
where <type> is feat, fix, chore or docs, e.g. fix/1622-marketplace-price-rounding.
CI fails PRs from branches that don't follow this convention.
See CONTRIBUTING.md#branch-naming-convention.
-->

## Type of Change
- [ ] Bug fix (non-breaking change which fixes an issue)
- [ ] New feature (non-breaking change which adds functionality)
- [ ] Breaking change (fix or feature that would cause existing functionality to change)
- [ ] Documentation update
- [ ] DevOps / Infrastructure change
- [ ] Dependency update

## Related Issues
Closes #(issue number)

## Testing Done
Describe the tests you ran and how to reproduce them:
- [ ] Unit tests pass
- [ ] Integration tests pass
- [ ] E2E tests pass (if applicable)
- [ ] Manual testing completed

## Translation review checklist (i18n PRs)
- [ ] All new or changed user-facing strings have keys in `frontend/public/locales/en/common.json`
- [ ] Matching entries added or updated in `es/common.json` and `pt/common.json`
- [ ] Carbon-market terms (vintage, retirement, tonne, methodology) reviewed for accuracy in es/pt
- [ ] Pluralization and ICU placeholders (`{name}`, `{count}`) work in all locales
- [ ] Language switcher / locale persistence tested manually if UI locale behavior changed
- [ ] Jest i18n or component locale tests pass (`npm test -- --testPathPattern=i18n`)

## Checklist
- [ ] My branch name follows the [branch naming convention](https://github.com/Carbon-Ledger-stellar/carbonledger/blob/main/CONTRIBUTING.md#branch-naming-convention) (`feat/`, `fix/`, `chore/` or `docs/` + issue number)
- [ ] My code follows the project's style guidelines
- [ ] I have performed a self-review of my own code
- [ ] I have commented my code, particularly in hard-to-understand areas
- [ ] I have made corresponding changes to the documentation
- [ ] My changes generate no new warnings
- [ ] I have added tests that prove my fix is effective or that my feature works
- [ ] New and existing unit tests passed locally with my changes
- [ ] Any dependent changes have been merged and published
- [ ] If I added a new top-level directory, I have updated `docs/folder-structure.md` and the README "Project Structure" section to include it

## Screenshots (if applicable)
Add screenshots for UI changes.

## Notes
Any additional notes for reviewers.
