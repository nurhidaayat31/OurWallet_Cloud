# Graph Report - OurWallet_Cloud  (2026-12-25)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 466 nodes · 1270 edges · 17 communities (14 shown, 3 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 32 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `99845866`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- api.js
- app.js
- esc
- email.js
- ref_node_test
- db.js
- ref_node_assert
- gmail-setup.test.js
- diagnostik.js
- diagnostics-ui.test.js
- filter-template-ui.test.js
- multi-family.test.js
- startup-ui.test.js
- integrations/gmail/appsscript.json
- public/gmail/appsscript.json
- audit-regressions.test.js
- email-import.test.js

## God Nodes (most connected - your core abstractions)
1. `makeApi()` - 70 edges
2. `esc()` - 32 edges
3. `request()` - 31 edges
4. `bindEvents()` - 30 edges
5. `makeEmailApi()` - 29 edges
6. `rupiah()` - 24 edges
7. `dashboard()` - 23 edges
8. `toast()` - 22 edges
9. `localAdapter()` - 22 edges
10. `render()` - 21 edges

## Surprising Connections (you probably didn't know these)
- `call()` --indirect_call--> `cookie()`  [INFERRED]
  test/budget-goals.test.js → src/google.js
- `call()` --indirect_call--> `cookie()`  [INFERRED]
  test/budgets-goals.test.js → src/google.js
- `call()` --indirect_call--> `cookie()`  [INFERRED]
  test/couple-budget.test.js → src/google.js
- `call()` --indirect_call--> `cookie()`  [INFERRED]
  test/family-budget.test.js → src/google.js
- `call()` --indirect_call--> `cookie()`  [INFERRED]
  test/receipt.test.js → src/google.js

## Import Cycles
- None detected.

## Communities (17 total, 3 thin omitted)

### Community 0 - "api.js"
Cohesion: 0.05
Nodes (79): accountAfter(), accountBalanceExcluding(), accountFromText(), accountMentions(), bad(), body(), budgetCadence, budgetGroups (+71 more)

### Community 1 - "app.js"
Cohesion: 0.07
Nodes (79): applyFeatureResults(), applyFontSize(), applyTheme(), archiveAccount(), bindEmailEvents(), bindEvents(), bindFeatureRetry(), bindShortcutTokenEvents() (+71 more)

### Community 2 - "esc"
Cohesion: 0.07
Nodes (77): accountById(), accountsPage(), active(), activityRow(), assignedBudgetItem(), bankAccountsAll(), bucketStats(), budgetFamilyCard() (+69 more)

### Community 3 - "email.js"
Cohesion: 0.07
Nodes (50): incomeCategoryFromText(), incomeCategoryFromText(), bad(), body(), emailExpenseCategory(), emailNote(), emailTitle(), encoder (+42 more)

### Community 4 - "ref_node_test"
Cohesion: 0.17
Nodes (11): cookie(), call(), call(), call(), call(), localAdapter(), fixture(), call() (+3 more)

### Community 5 - "db.js"
Cohesion: 0.17
Nodes (14): financeReady(), ready(), addColumn(), addColumns(), columns(), coreSchema, financeSchema, init() (+6 more)

### Community 6 - "ref_node_assert"
Cohesion: 0.11
Nodes (12): appPath, cssPath, appPath, cssPath, app, css, html, css (+4 more)

### Community 8 - "diagnostik.js"
Cohesion: 0.26
Nodes (12): buildReport(), checkVersion(), diagnose(), probe(), results, runChecks(), safeTrace(), showResult() (+4 more)

### Community 9 - "diagnostics-ui.test.js"
Cohesion: 0.20
Nodes (3): appSource, diagnostics(), source

### Community 11 - "multi-family.test.js"
Cohesion: 0.39
Nodes (6): cookies(), env, jwt(), setup(), google(), join()

### Community 12 - "startup-ui.test.js"
Cohesion: 0.25
Nodes (3): dashboardData, featureData, source

### Community 13 - "integrations/gmail/appsscript.json"
Cohesion: 0.29
Nodes (6): dependencies, enabledAdvancedServices, exceptionLogging, oauthScopes, runtimeVersion, timeZone

### Community 14 - "public/gmail/appsscript.json"
Cohesion: 0.29
Nodes (6): dependencies, enabledAdvancedServices, exceptionLogging, oauthScopes, runtimeVersion, timeZone

### Community 15 - "audit-regressions.test.js"
Cohesion: 0.40
Nodes (3): env, fixture(), source

## Knowledge Gaps
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `makeApi()` connect `api.js` to `email.js`, `ref_node_test`, `db.js`, `gmail-setup.test.js`, `multi-family.test.js`, `audit-regressions.test.js`, `email-import.test.js`?**
  _High betweenness centrality (0.064) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `makeApi()` (e.g. with `isBankAccount()` and `nonNegativeMoney()`) actually correct?**
  _`makeApi()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **Should `api.js` be split into smaller, more focused modules?**
  _Cohesion score 0.052184769038701624 - nodes in this community are weakly interconnected._
- **Why does `makeEmailApi()` connect `email.js` to `api.js`?**
  _High betweenness centrality (0.029) - this node is a cross-community bridge._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.07405063291139241 - nodes in this community are weakly interconnected._
- **Why does `parseBcaEmail()` connect `email.js` to `email-import.test.js`?**
  _High betweenness centrality (0.009) - this node is a cross-community bridge._
- **Should `esc` be split into smaller, more focused modules?**
  _Cohesion score 0.07245386192754613 - nodes in this community are weakly interconnected._