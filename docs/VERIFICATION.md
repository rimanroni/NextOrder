# Verification and remaining setup

The initial React migration was checked on 28 November 2026, version 2.3.0. Version-specific checks are separated below. Earlier sample-data browser checks are historical evidence for those versions, not proof that a real store works or a recommended workflow in the current app.

## Version 2.3.3: recent orders and cached-data performance

The reported symptom was a cache containing approximately 3,821 older orders while a recent real order was absent, with slow loading. No authenticated request to the user's store was made for this investigation. Its actual WooCommerce version, timezone, recent order ID and server-side results are therefore unverified.

Read-only source inspection identified two relevant correctness risks: incremental checkpoints used the device wall clock, and the request combined an explicit `Z` timezone with `dates_are_gmt=true`. WooCommerce's older CRUD implementation passed that date string to `WP_Date_Query`, which can convert it to the site's timezone even when comparing a GMT column. Current WooCommerce source explicitly guards that behavior. The project now uses GMT bounds without an explicit offset, checks the newest orders without a date filter, and retains the complete-history checkpoint until every page succeeds. This addresses reproducible date/cursor risks; it is not proof of the specific live store's cause.

The performance audit also found complete raw order JSON decoded for list/analytics reads, analytics reads saving full database snapshots, an order-list limit capped at 100 despite a growing UI limit, and unchanged order batches rewriting the local SQL snapshot.

Focused database verification passed **8 tests** in `tests/db-performance.test.ts`:

- Unchanged order batches and empty category batches produced zero SQL exports and zero IndexedDB snapshot writes. A real business-field change produced the expected rollback export and one committed snapshot.
- Remote refresh retained pending local status/date, tags and queued operations. Store IDs isolated records and the cursor excluded pending device-clock changes.
- Order lists, recent orders, duplicate-check inputs and analytics did not parse full raw or detail-only metadata blobs. Full detail/export preserved the complete response, and selected-order CSV content stayed the same.
- A 151-order fixture with identical creation timestamps paged beyond 100 without duplicates or omissions, using deterministic order-ID ties.
- A simulated persistence failure restored the pre-write order; a subsequent unchanged batch did not attempt the failing write.
- A catalog response started before a queued product edit was acknowledged could not overwrite that confirmed price or stock. The request-start guard stayed store-scoped and direct mutation responses could update normally.
- A late order read could not overwrite a newer acknowledgement, including when acknowledgement committed after the response was decoded. An older cached device-clock timestamp in the future did not block correction, and a legitimate older server modification date was accepted. Pending local status still took priority.
- Schema migration 5 preserved existing rows, reran safely and enabled the filtered ordered query to use its index without a temporary sort. Migration 4 was left unchanged.

Final 2.3.3 verification passed:

- **68 automated tests, zero failures**, including seven service/proxy/SQLite integration regressions, eight database tests, nine scheduler/pagination tests and five response-deadline tests. TypeScript checking also passed.
- The actual client, Node proxy policy, encrypted credential storage and SQLite repositories were exercised against a synthetic upstream. The tests reproduced the older GMT-date behavior, repaired a gap larger than the newest 25 orders, handled an advanced device clock, preserved a partial-history checkpoint and used remote modification times when the server Date header was unavailable.
- Manual refresh queued a fresh follow-up after an active order check; order checks continued during a held catalog request. Late detail/catalog responses could not reverse acknowledged edits. Unchanged polls produced no database snapshot writes, and order-only success retained an existing catalog error.
- Response timeouts included stalled response bodies and a native HTTP implementation that ignored cancellation. Proxy security checks remained in place.
- Browser QA used the normal production screens and services with a temporary, isolated synthetic upstream and a 151-order cache. A new order appeared automatically, another appeared after Refresh, the dashboard totals changed, and an update received while scrolled down displayed **New orders available · Show latest**. Clicking it returned to the newest order without losing the cached history. The existing cyan/blue interface remained intact.
- The temporary browser fixture was removed and the production entry point restored before the release build. No demo store, QA entry point or synthetic catalog was added to the app.
- The production build passed, including the Vite assets, offline shell and private Worker bundle.

These checks are not a benchmark against the user's hosting or confirmation that a particular live order has been retrieved. No live credentials were used and no APK was compiled. Automatic order checks run while the app is visible and online, with the next successful check scheduled 15 seconds after the preceding one completes. Network time is additional. A manual refresh bypasses catalog work but waits for an already-running initial order-history pass to finish; that pass commits its newest page immediately.

Primary references for the compatibility investigation:

- [WooCommerce Orders REST API parameters](https://developer.woocommerce.com/docs/apis/rest-api/v3/orders/)
- [WooCommerce CRUD controller source and GMT-date normalization](https://github.com/woocommerce/woocommerce/blob/trunk/plugins/woocommerce/includes/rest-api/Controllers/Version3/class-wc-rest-crud-controller.php)
- [Older WooCommerce CRUD code reference](https://woocommerce.github.io/code-reference/files/woocommerce-includes-rest-api-controllers-version3-class-wc-rest-crud-controller.html)
- [WordPress `WP_Date_Query::build_mysql_datetime`](https://developer.wordpress.org/reference/classes/wp_date_query/build_mysql_datetime/)
- [Reported GMT modification-filter reproduction in WooCommerce issue 51439](https://github.com/woocommerce/woocommerce/issues/51439)
- [WordPress REST pagination and totals](https://developer.wordpress.org/rest-api/using-the-rest-api/pagination/)

## Version 2.3.2: connection flow and real-store interface

Source inspection confirmed that `connectStore` in 2.3.1 awaited the entire initial `syncStore` before returning. The form could remain busy throughout a large store download even after credentials and the store record were saved. The 2.3.2 change separates verified connection/save/navigation from the subsequent download while the app is active. The current interface no longer offers demo entry.

Additional read-only investigation identified two verification risks: the discovery, order probe and system-status fallback could run sequentially with approximately 70 seconds of combined client request budgets; and response-body parsing occurred after the request timeout timers had been cleared. The body-timeout gap was reproduced with a mocked response whose headers arrived immediately and whose JSON body never completed. No store credentials or remote requests were needed for that reproduction.

Final 2.3.2 checks passed:

- **39 automated tests:** 21 core/connection tests, 16 proxy tests and 2 upgrade-isolation tests.
- A deliberately blocked history request did not prevent verified connection from returning. Reconnecting kept the same store ID, downloaded records, timestamps and unrelated real store.
- Stalled JSON bodies and the native HTTP path both reached the overall verification deadline. Cancellation prevented a saved connection or a later authenticated probe. Discovery and authentication errors kept their original details.
- Download progress reported resource, page, page count and received records; successful completion cleared it.
- Schema version 4 removed only the exact retired sample-store identity and reserved URL. Real-store records, preferences and pending writes survived migration and repeat initialization.
- TypeScript checking and the production Vite build passed, including the offline shell and private Worker bundle. The production JavaScript contains no demo entry, sample-store generator or synthetic product catalog.
- Browser inspection showed the real-store connection form after the old sample cache was migrated. No demo option remained, and an empty submission displayed the validation error while keeping the button usable. Actual credentials were not entered during browser QA.

The hosted configuration now permits the owner's exact `bdmenvy.com` hostname. Other hostnames remain subject to the deployment's allowlist. This configuration and the mocked proxy tests do not establish successful live authentication.

The user's live authenticated store access, permissions, order totals and remote writes have not been verified. Public endpoint inspection did not establish a canonical API URL or authentication result for that store. No conclusion about its credentials follows from that inspection.

## Version 2.3.1: reproduced failure and validation status

The reported symptom was a successfully connected WooCommerce store showing zero records and `Last synced: Never`. A credential-free local reproduction identified two deterministic service/proxy contract errors in version 2.3.0:

- The connection probe `/wc/v3/orders?per_page=1` was allowed, but the real order and product sync requests included `dates_are_gmt=true`, which was missing from the proxy query allowlist. Validation rejected them with HTTP 403 and `query_not_allowed` before contacting a store.
- Variable products requested `/wc/v3/products/:id/variations`, which was missing from the route allowlist. This returned HTTP 403 and `path_not_allowed`.

Vite's configuration loader was also checked on Node 24.22.3: it bundles the local TypeScript proxy import rather than passing an uncompiled `.ts` import to Node. No Windows-specific runtime cause was established. Node 22.13 or newer remains the declared project requirement.

The 2.3.1 corrections cover the required date query, product variation route and visible sync errors. Final verification completed:

- The added proxy regression failed with HTTP 403 before the fix and passed afterward.
- All **31 automated tests passed**: 16 core/data tests and 15 proxy-policy/security tests.
- The complete connection and initial-sync integration test used the actual client transport, Node proxy, SQL.js and IndexedDB with a mocked WooCommerce upstream. It saved 51 orders across two pages, a product with its variation, customers and a category, and verified persisted synchronization timestamps.
- A failed first-sync test kept timestamps unset, persisted the error for the correct store, then recovered on retry with the same saved connection.
- TypeScript checking and the production Vite build passed; the offline shell and private preview Worker were generated successfully.
- Browser checks after the update showed the retained 42-order/12-product demo cache, the Refresh control, product cards and the dashboard chart. The normal dashboard layout remained intact.

The reproduction and integration tests used dummy credentials and a mocked upstream. The browser checks used clearly labeled local demo data. These checks do not establish successful access to the user's real store, its permissions or its data.

The update keeps browser database identities and connection storage. Users must return to the same browser/profile and exact origin, such as `http://localhost:5173`, to see existing local data. Clearing site data is not an update step.

## Version 2.3.0 checks that passed

- TypeScript checking of the React screens, adapters, data services, API and platform configuration.
- Production Vite web build, bundled sql.js WASM, offline app-shell generation and private preview Worker packaging.
- Development dependency optimization with the web variants of React Native SVG and Safe Area Context.
- 28 focused automated tests: 14 core data/export tests and 14 proxy security tests.
- Capacitor Android project creation and synchronization, original launcher/notification resources, version metadata and vault registration.
- Idempotent Android vault installation and explicit Firebase auto-initialization defaults.

## Historical 2.3.0 browser checks with sample data

The app was opened through the managed local preview. No actual store credentials were supplied.

- Connect screen and explicit demo entry.
- Dashboard, sales chart, cards and bottom navigation.
- Order list and details; status changed to Completed; a note added.
- Page reload retained the changed status and saved note.
- Product list/details; regular price changed from 690 to 720 and stock from 42 to 45.
- Customer search and detailed order history.
- Analytics period selection, including all 30 daily buckets and six readable date labels.
- Chat/contact shortcut view, profile and multi-store selector.
- Storage counts and a completed 42-order CSV download.
- General settings and accurate notification capability/setup messages.

These actions changed only browser-local demo records. They did not update a live WooCommerce store. Browser extension diagnostic messages were not treated as app errors.

## Not verified or not supplied

- A live WooCommerce store connection, real store permissions, or intentional remote order/product writes.
- An Android APK compile, physical-device installation, native Keystore execution, keyboard/device behavior or native notifications.
- A user-owned Vercel deployment, custom domain DNS configuration, Play Store release or signing key.
- Firebase account configuration, an external FCM webhook bridge or closed-app push delivery.
- Full automated cross-browser/mobile-device coverage.

The hosted application remains owner-private and may require ChatGPT sign-in. Live store use requires an exact trusted store hostname in its configuration. The current interface connects real stores; the portable Vercel source contains the Node proxy for live store use. A successful publication verifies deployment, not the owner's WordPress credentials or live store permissions.

## Reproduce the code checks

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run android:sync
```

Android synchronization prepares source and plugins; it is not an APK compilation. With SDK 36 and a compatible full JDK installed, use `npm run android:debug` and verify the resulting APK on a device. See `ANDROID.md` and `DEPLOYMENT.md` for setup.
