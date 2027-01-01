---
name: zametno-verify
description: Verify a requested Zametno fix, compare before and after across the original and neighboring CSS widths, «Проверь исправление», повтори проверку после правок.
---

# Reproduce, fix only when requested, verify

1. Obtain the current board ID and verified ready dimensions through launch-zametno or the correct audit IDs through responsive-audit. Pin the measured defect in the Inspector, “Запомнить дефект”, and ask the user to prepare, inspect, and separately authorize the packet. Only then call `take_live_selection({id})` once in the current consent window. Preserve the defect's measured rule, selector, original profile, neighboring widths, and (for scenarios) ID, revision, initial, observed final and profiles. Don't use screenshots or raw DOM as a workaround for denied/expired consent. A stale selection or unavailable board is a blocker for comparison, not confirmation.
2. A diagnosis is not permission to change source. If asked to fix, inspect the actual relevant application source, make the smallest compatible change, and run the project's targeted tests. Do not modify a different app or create synthetic product states merely to pass the check.
3. Reproduce in the same project and same starting state, route and conditions, on at least the original and neighboring CSS widths. For manual mode, the user repeats the safe original steps in disposable data, repins the same element, then selects “Подтверждаю повтор · сравнить”. For scenario mode, get a fresh separate grant for exactly the same revision and profiles via zametno-scenarios; repeat only after the user supplies the new code. A mismatched or unavailable initial state, revision, final observed state, selector, width, or expired memory means unverified, even if an image happens to look better.
4. Request a separate current Inspector transmission consent and consume a fresh `take_live_selection` packet. Check its `verification` field, before/after measured widths, rule results, and each `after[].newRules`; `fixed` applies only to checked rules, `unresolved` means remaining defect, `regression` means new issue. If there is no verification field, no confirmed comparison is available.
5. For static audits compare compatible completed runs with `compare_reports`; use the visual consent workflow in responsive-audit, never raw image transfer without permission. Compare same route/state, engine, theme, motion setting and matching width and height. Stable pixel differences alone prove no bug.

Report each verified width and numerical result, remaining defects/new rules, and the states you could not verify. Do not claim physical phone equivalence or complete accessibility compliance. No publication or changes outside the authorized current project.
