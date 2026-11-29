# Website, Vercel and custom domain

This project builds one React interface for the browser and a bundled Capacitor Android app. The website uses a small Node API to communicate with WordPress. The Android app uses Capacitor's native HTTP transport instead.

## Run on your computer

Install Node.js 22.13 or newer, then run these commands from the folder containing `package.json`:

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. The development server includes `/api/woo`. `npm run build` creates the production web files in `dist`; a static file preview alone does not provide the production API.

Version 2.3.3 uses real store connections. Enter the store's HTTPS URL, WordPress username and Application Password. Once the connection is verified and saved, the dashboard opens and records download while the app remains active. A slow initial download should not keep the connection form busy; monitor its progress and retry any reported error from the app. Current order checks can refresh orders separately from the full product/customer history download.

Automatic order checks require a visible, online app and the enabled automatic-update setting. They schedule the next check 15 seconds after a successful request finishes, back off on errors, and pause while hidden/offline. They do not provide closed-app delivery. Dashboard and Orders **Refresh** check orders; the Products refresh control runs the full download.

When updating a local installation, stop its old development server before starting the new source. Keep the same browser profile and exact origin (`http://localhost:5173` by default). Do not clear site storage or remove the saved store as an update step. Database migration 5 only adds indexes; the original local cache identity is unchanged.

## Deploy to Vercel

1. Put the source in your own Git repository and import that repository into Vercel. Choose the folder containing `package.json`, `vercel.json` and `api` as the project root.
2. Use the **Vite** framework preset, **Node.js 22 or 24**, build command **`npm run build`**, and output directory **`dist`**. Keep the source `api/woo.ts` in the repository so Vercel creates the API function.
3. For your own stores, add the server environment variable `ALLOWED_STORE_HOSTS`. Example: `shop.yourdomain.com,www.otherstore.com`. Use exact hostnames, separated by commas, without `https://`, paths or wildcards. Include the final hostname your WordPress installation actually uses. Set it for the Vercel environments where you will connect live stores, then redeploy.
4. Deploy and open the resulting Vercel address. Connect with your WordPress store URL, username and **Application Password**, using the same model as the original NextOrder app. The WordPress user must have the WooCommerce permissions required for the action.
5. In Vercel, open the project **Settings → Domains**, add the domain or subdomain you own, then create exactly the DNS records Vercel shows at your DNS provider. Wait until Vercel verifies the domain and HTTPS. Do not copy another project's IP or DNS target.

The source includes the deployment configuration, but no Vercel account, domain ownership or paid services are bundled. A private review preview is separate from your own Vercel deployment.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `ALLOWED_STORE_HOSTS` | Optional exact store allowlist on Vercel/Node; recommended for a deployment used for your own stores. Required by the separate Worker preview transport. |

Store usernames, passwords and WooCommerce keys are entered by the user. Do **not** add them to source code or to any `VITE_*` variable: Vite exposes those values to the browser bundle. The proxy does not save credentials and does not log request bodies or Authorization headers. Protect access to your Vercel project and logs; avoid adding request logging middleware that would record secrets.

## How `/api/woo` works

The browser sends a same-origin JSON `POST` containing a store URL, API method, allowed headers and optional JSON body. The server forwards the authorized request to the store and returns its HTTP status, response body, content type and WooCommerce pagination headers. Store errors such as `401` remain store errors instead of being converted to successful responses.

The Node implementation requires HTTPS with a valid certificate on port 443, restricts requests to supported WordPress/WooCommerce REST routes, rejects private/special IP ranges, verifies all DNS answers and pins the connection to one verified address. It does not follow redirects. Use the final canonical store address, including `www` or a WordPress subdirectory when appropriate. Requests and responses have size limits, and upstream operations time out after 20 seconds.

The same-origin check and absence of wildcard CORS limit browser use; they are **not user authentication**. WordPress validates the supplied Application Password and permissions. A general multi-tenant public deployment may also need your own user accounts, usage limits and abuse monitoring. `ALLOWED_STORE_HOSTS` is useful when only your stores should be reachable.

The supported write actions are order/product updates, order notes and optional webhook creation. Arbitrary WordPress administration, deletion and batch operations are not exposed. API pagination is limited to at most 100 records per page, and upstream responses are limited to 4 MiB.

## Private Worker preview

The separate Worker adapter refuses live store requests until its owner sets an exact `ALLOWED_STORE_HOSTS` list. Workers `fetch` does not offer this adapter the Node transport's arbitrary-host DNS pinning, so this adapter is restricted to owner-trusted stores and performs an additional public-DNS check. Do not remove the allowlist requirement to create an unrestricted public proxy. The Vercel Node transport is the production path for user-supplied store hostnames.

## Official references

- [Vite on Vercel, including API routes](https://vercel.com/docs/frameworks/frontend/vite)
- [Vercel configuration and rewrites](https://vercel.com/docs/project-configuration/vercel-json)
- [Adding a custom domain](https://vercel.com/docs/domains/working-with-domains/add-a-domain)
- [Vite environment variables](https://vite.dev/guide/env-and-mode)
- [WordPress Application Passwords](https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/)
- [WooCommerce REST authentication](https://developer.woocommerce.com/docs/apis/rest-api/authentication/)

