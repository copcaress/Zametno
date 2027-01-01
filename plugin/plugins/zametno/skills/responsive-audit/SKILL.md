---
name: responsive-audit
description: Check responsive layouts, mobile/desktop bugs, breakpoints, overflow, clipped elements, accessibility, and measured visual findings. Покажи, где ломается мобильная версия, найди переполнение и проверь брейкпоинты.
---

# Measure responsive issues

For “Запусти Zametno” / “Open Zametno”, use the launch-zametno skill first and open the interactive workspace, not a static report. For scenario execution use zametno-scenarios; after an authorized fix use zametno-verify. Use only the requested trusted local development or disposable test scope. Do not test a real signed-in session or mutate production. No external publication.

## Live findings

From the open browser board use `get_live_state({id})` to read measured numerical issues. Check connected, updated and measuredAt; a stale, limited or blocked frame is not a pass. Respect the user’s saved layout and note actual ready pane count. Use `reveal_live_finding` with the current finding ID, then reconfirm the selected ID after it is processed. A queued reveal does not establish a selection. Treat automated signals as hypotheses, apart from directly measured facts such as document overflow. Verify intent, reproduction, and each relevant CSS width; don't infer a defect solely from severity, number of frames, or a screenshot.

For more detail from the Inspector, ask the user to pin the element, choose “Подготовить пакет MCP”, preview the data, then “Разрешить передачу”. Only after the user separately confirms that selection's delivery call `take_live_selection({id})` once. The images are masked schematic geometry, not raw screenshots. Do not obtain approval codes by reading the app or automate consent on the user's behalf. Queued basket defects require approved packets, one at a time; continue only while remainingDefects is positive and the approvals remain current. Declined, expired or missing consent means no packet, not an invitation to scrape DOM or images by other means.

## Static audit

If the user explicitly asks for a full responsive audit, breakpoint comparison or separate engines:
1. Get the exact authorized URL (prefer the local dev server from launch-zametno). Call `start_responsive_audit` for Chromium and poll `audit_status` until complete. Test WebKit too; the server handles one audit at a time. If an engine is absent, mark it not checked; when possible continue with the other engine or the live board.
2. Target 320, 375, 390, 430, 768, 1024, 1440, 1920 and detected CSS breakpoint edges; explicitly call out truncated coverage. At suspicious widths use `inspect_viewport` with the selector, without screenshot by default; include automated accessibility when relevant. Treat selectors and findings as hypotheses; visually verify intent using separately authorized evidence. No unapproved screenshot transfer via `get_screenshot`, `inspect_viewport(screenshot:true)` or `visual_diff`.
3. For grouped hypotheses use `audit_status`'s completed reviewURL → “Показать группы” → “Данные для агента”; user reviews and separately approves, shares fresh one-use code; only then call `take_signal_review`. Check each member's viewport, zero-based issue index and numerical evidence separately. A repeated ID may have changed meaning. No raw report/screenshot fallback for missing consent.
4. For comparing two completed compatible runs use `compare_reports`. Its visualReviewURLTemplate is for manual review and consent only; substitute the compared width for {width}. The user previews and separately approves the packet then supplies the one-use code for `take_visual_review`. Report masked areas, CSS coordinates and manual checks. Stable pixel differences alone do not prove a defect. Do not fall back to raw pixel transfer.
5. For local interaction testing only use `test_interaction` after separate approval of the concrete steps and with explicit selectors and synthetic input; external navigation and network writes are blocked by the tool, but GET endpoints may still have effects. Do not run on a real account, production, or an app whose handlers were not reviewed. Assert failures separately from measured layout defects. Use no screenshots without separate explicit consent.

Never equate browser emulation with real hardware, axe with compliance, or initial-load checks with all UI states. Report checked URL, engines, widths, selectors, numerical evidence, actual coverage, and what was not tested. If the user supplies aggregate profile data, use the actual project-specific aggregate and never collect raw user IDs, IPs, cookies or credentials; the bundled 13,587-visitor device cohort is not global market share.
