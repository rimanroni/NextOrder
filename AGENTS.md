# NextOrder React Web and Android

Preserve the original NextOrder cyan/blue visual design, Poppins typography, all business screens, and direct WooCommerce store-connection workflow. This project runs React in the browser and packages the same production assets with Capacitor. Do not add Expo or a React Native Android build.

Use `npm run typecheck`, `npm test`, and `npm run build:web` for verification. Native APK compilation is a separate Gradle gate; never claim it passed merely because web build or Capacitor sync passed.

Credentials must not be committed, logged, stored in plaintext, or embedded in VITE_* environment variables. Demo data must always be clearly labeled and must never be sent to a real store. Preserve API permissions and validate proxy targets. Do not enable unconfigured push or claim closed-app background sync.

The original uploaded source is read-only. Make changes in this project only.

