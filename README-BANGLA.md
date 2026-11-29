# NextOrder 2.3.3 — React web ও Android app

তোমার দেওয়া NextOrder source-এর UI ধরে এই সংস্করণ তৈরি হয়েছে। এখানে **React + Vite + Capacitor** ব্যবহার করা হয়েছে। একই screen ও কাজের code দিয়ে browser-এ website চলবে এবং Android-এর জন্য APK বানানো যাবে।

পুরোনো React Native screen component-গুলো React Native Web দিয়ে browser-এর উপযোগীভাবে render হয়। Android-এ সেই তৈরি web files APK-র ভেতরে থাকে। এই project চালাতে Expo QR বা Metro লাগে না।

## 2.3.3 আপডেট: নতুন order আগে দেখা এবং বড় cache দ্রুত খোলা

আগের অনেক order দেখা গেলেও নতুন order বাদ পড়ার সমস্যা কমাতে এই সংস্করণ প্রথমে WooCommerce থেকে **সর্বশেষ order-গুলো আলাদা করে যাচাই করে**। এরপর পরিবর্তিত order-এর download চলে। কিছু WooCommerce/WordPress সংস্করণে GMT date filter সরে যাওয়ার সমস্যা এড়াতে request-এর সময়ের format-ও ঠিক করা হয়েছে। অসম্পূর্ণ download-কে সম্পূর্ণ ধরে পরের history বাদ দেওয়া হয় না।

Orders-এর **Load more** এখন ১০০টির পরের record-ও আলাদা page হিসেবে আনতে পারে। Dashboard ও order list-এ প্রতিবার সব order-এর সম্পূর্ণ JSON পড়তে হয় না। একই order আবার এলে শুধু check করার সময় বদলেছে বলে পুরো local database নতুন করে save হয় না। Order details ও export-এ সম্পূর্ণ তথ্য থাকে।

নতুন version চালু করলেই আগে জমা আসল store, orders, local tag/checklist ও pending পরিবর্তন মুছে যায় না। প্রথমবার history download চললে dashboard-এর সংখ্যা তখন পর্যন্ত download হওয়া record অনুযায়ী হবে। WooCommerce-এর মোট সংখ্যার সঙ্গে মেলানোর আগে download শেষ হয়েছে কি না দেখবে।

App সামনে খোলা ও internet চালু থাকলে একটি সফল check শেষ হওয়ার প্রায় **১৫ সেকেন্ড পরে** আবার order check হয়। **Orders auto-check while open** লেখা দিয়ে এই অবস্থা বোঝাবে। App অন্য tab-এর আড়ালে গেলে বা internet না থাকলে check থামে; বারবার error হলে পরের চেষ্টার বিরতি বাড়ে। এটা app বন্ধ থাকা অবস্থায় নতুন order পাওয়ার ব্যবস্থা নয়।

### আগের login সমস্যার fix-ও আছে

আগের login-এর কাজ শেষ হতে পুরো দোকানের orders, products ও customers download শেষ হওয়া পর্যন্ত অপেক্ষা করতে হতো। তাই তথ্য ঠিক থাকলেও বড় বা ধীর store-এ **Connecting and syncing…** ঘুরতে থাকত। এই আপডেটে connection যাচাই ও save হওয়ার পর dashboard খুলবে। এরপর app খোলা থাকা অবস্থায় পেছনে data download চলবে; progress বা error dashboard-এ দেখা যাবে।

নিজের **আসল WooCommerce store** connect করেই app ব্যবহার করবে। আগের **0 / Last synced: Never** সমস্যার date parameter ও product variation-এর API fix-ও এই সংস্করণে আছে।

**আগের connected store ও local data রেখে আপডেট করবে এভাবে:**

1. পুরোনো `START-WEB.bat`-এর terminal-এ **Ctrl+C** চাপো। বন্ধ করতে `Y` চাইলে `Y` দিয়ে Enter চাপো। পুরোনো server বন্ধ না করলে নতুনটি `Port 5173 is already in use` বলে থামবে।
2. নতুন **2.3.3 ZIP** আলাদা folder-এ extract করো। নিজের করা code পরিবর্তন থাকলে আগের folder backup হিসেবে রেখে দাও।
3. নতুন folder-এর **`SETUP.bat`** চালিয়ে package install শেষ হতে দাও। এরপর **`START-WEB.bat`** চালাও।
4. আগে যে browser ও profile ব্যবহার করেছিলে, সেখানেই **`http://localhost:5173`** খোলো। আগে অন্য address ব্যবহার করলে ঠিক আগের address-ই ব্যবহার করতে হবে। `localhost`-এর বদলে `127.0.0.1`, অন্য port বা Incognito খুললে আগের local data দেখা যাবে না।
5. **Ctrl+R** দিয়ে page refresh করো। আগে connected store থাকলে dashboard বা Orders screen-এর **Refresh** চাপো। সব products/customers-সহ update দরকার হলে **Products screen-এর Refresh** ব্যবহার করো। নতুন connection হলে নিজের store-এর তথ্য দিয়ে **Connect Store** চাপো; যাচাই শেষে dashboard খুলবে এবং data আসতে থাকবে।

**Browser-এর site data, IndexedDB বা saved store মুছবে না।** Source-এর folder বদলালেও একই browser/profile এবং একই website address ব্যবহার করলে সেই browser-এর আগের data থাকে। Saved credentials missing বা unreadable লেখা এলে তবেই store reconnect করে Application Password আবার দেবে। Password বা Authorization header কারও কাছে পাঠাবে না।

এটি আগের app-এর sync সমস্যা ঠিক করার update। তোমার আসল WooCommerce store-এর data স্বয়ংক্রিয়ভাবে মুছে বা reset করে না।

## ১. প্রথমবার কী করবে

1. ZIP extract করে একটি ছোট folder-এ রাখো, যেমন `C:\NextOrderReact`। ZIP-এর ভেতর থেকে সরাসরি চালাবে না।
2. [Node.js](https://nodejs.org/) থেকে **Node.js 24 LTS** install করো। আগে থেকে 22.13 বা উপযোগী নতুন version থাকলেও চলবে।
3. `SETUP.bat`-এ double-click করো। Internet লাগবে। এটি প্রয়োজনীয় package install করবে।
4. সফল হলে `START-WEB.bat`-এ double-click করো।
5. Terminal-এ `Local:`-এর পাশে যে address দেখাবে, সেটি browser-এ খোলো। Terminal window চালু রাখবে।
6. Connect screen-এ নিজের WooCommerce store-এর HTTPS address, WordPress username ও Application Password দিয়ে **Connect Store** চাপো। যাচাই শেষ হলে dashboard খুলবে। প্রথমবার সব data আসতে সময় লাগতে পারে; browser ও terminal খোলা রাখবে।

`PS C:\...>` terminal-এর prompt। সেটি command হিসেবে লিখবে না। এই guide-এর command দরকার হলে শুধু code block-এর ভেতরের লাইনটুকু copy করবে।

## ২. কোড কোথায় বদলাবে

VS Code → **File → Open Folder** থেকে পুরো `NextOrderReact` folder খোলো, যে folder-এ `package.json` আছে।

| যা বদলাবে | ফাইল বা folder |
| --- | --- |
| Home dashboard | `src/app/(tabs)/index.tsx` |
| Orders screen | `src/app/(tabs)/orders.tsx` |
| Products screen | `src/app/(tabs)/products.tsx` |
| Order details | `src/app/order/[id].tsx` |
| Product details | `src/app/product/[id].tsx` |
| Connect store | `src/app/connect.tsx` |
| Common card/button/UI | `src/components` |
| রং, spacing, typography | `src/theme/tokens.ts` |
| Browser layout/font | `src/styles.css` |
| Logo ও icon image | `assets`, `public` |

`START-WEB.bat` চালু অবস্থায় code বদলে Save দিলে browser-এর development page update হবে। Error হলে terminal-এর error দেখবে।

## ৩. নিজের WooCommerce store যোগ করবে

Connect screen-এ তোমার store-এর শেষ/সঠিক **HTTPS URL**, WordPress **username** এবং **Application Password** দেবে। সাধারণ login password-এর পরিবর্তে WordPress profile থেকে তৈরি Application Password ব্যবহার করবে। সেই WordPress user-এর WooCommerce order/product পড়া ও প্রয়োজনমতো বদলানোর অনুমতি থাকতে হবে।

সংযুক্ত হওয়ার পর dashboard থেকেই প্রথম download-এর অবস্থা দেখবে। App store-এর তথ্য sync করে local cache-এ রাখবে। কোনো অংশের download ব্যর্থ হলে কারণ পড়ে **Retry** করবে; login আবার দেওয়ার প্রয়োজন হয় না, যদি credentials-এর সমস্যা না দেখায়। Offline অবস্থায় করা supported পরিবর্তন queue-এ থাকবে; app খোলা ও internet ফিরে এলে পাঠানোর চেষ্টা করবে।

Browser আর Android app-এর local data আলাদা। WooCommerce-এ সফলভাবে পাঠানো পরিবর্তন দুই জায়গায় পরের sync-এ দেখা যাবে। Local tag/checklist/preferences/pending পরিবর্তন নিজেরা অন্য device-এ copy হয় না। Browser site data মুছে দিলে সেখানকার local cache ও connection information হারাতে পারে।

## ৪. Vercel-এ website চালাবে

1. এই source তোমার GitHub/Git repository-তে রাখো। `node_modules`, `dist`, `.env` বা password upload করবে না।
2. Vercel → **Add New → Project** থেকে repository import করো।
3. Project root হিসেবে `package.json`, `api` ও `vercel.json` থাকা folder নির্বাচন করো।
4. Framework: **Vite**। Build command: **`npm run build`**। Output: **`dist`**। Node.js: **24** বা **22**।
5. নিজের দোকানের জন্য server environment variable `ALLOWED_STORE_HOSTS` যোগ করা ভালো। উদাহরণ: `shop.yourdomain.com`। এখানে `https://` বা `/` দেবে না। একাধিক হলে comma দিয়ে আলাদা করবে।
6. **Deploy** দাও। যে Vercel address তৈরি হবে সেখানে app খুলবে।
7. নিজের domain দিতে **Settings → Domains**-এ domain যোগ করো। Vercel যে DNS record দেখাবে, তোমার domain provider-এ ঠিক সেটিই বসাও।

`api/woo.ts` source-এ রাখতে হবে; শুধু `dist` upload করলে browser থেকে store connect করার API থাকবে না। Store password কখনো code বা `VITE_*` environment variable-এ বসাবে না। Connect screen-এ দেবে।

Review preview-তে নিজের store connect করার জন্য সেই preview-তে store-এর trusted hostname অনুমোদিত থাকতে হবে। Host অনুমোদিত নয় লেখা এলে নিজের local app বা Vercel deployment ব্যবহার করবে, অথবা preview-এর configuration ঠিক করতে হবে। তোমার Vercel deployment-এর জন্য Node API প্রস্তুত আছে।

## ৫. Android APK বানাবে

একবারের প্রস্তুতি:

1. Android Studio install করো।
2. Android Studio-এর **SDK Manager** থেকে **Android SDK Platform 36** ও প্রয়োজনীয় SDK tools install করো।
3. **JDK 21** install করো। [Eclipse Temurin](https://adoptium.net/temurin/releases/?version=21) থেকে Windows-এর JDK 21 পাওয়া যায়। এই project-এর Gradle 8.14.3 Java 25 দিয়ে চালাবে না।

তারপর project folder-এর **`BUILD-APK.bat`**-এ double-click করো। Build সফল হলে এই file পাবে:

```text
artifacts\NextOrder-2.3.3-debug.apk
```

এটি তোমার extract করা project folder-এর ভেতরের `artifacts` folder। নিজে থেকে Downloads-এ অন্য কোনো path-এ তৈরি হয়েছে ধরে নেবে না। প্রথম build-এ dependency download হওয়ায় সময় লাগতে পারে; নির্দিষ্ট কয়েক মিনিটের নিশ্চয়তা নেই।

এই APK-তে interface-এর code bundled থাকে। ফোনে খোলার সময় computer চালু বা Expo QR দরকার নেই। আসল store থেকে নতুন data আনা/পাঠানোর জন্য internet লাগবে।

Android Studio দিয়ে দেখতে চাইলে **`OPEN-ANDROID.bat`** চালাও। Gradle sync শেষ হতে দাও। Java error হলে **Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK**-এ **JDK 21** নির্বাচন করো।

এই project-এর build helper নিজের process-এর জন্য Java খুঁজে নেয়; Windows registry বা global PATH বদলায় না। Java/SDK না পেলে কী install করতে হবে তা লিখে থামবে।

## ৬. code বদলানোর পর কী করবে

| কোথায় পরিবর্তন দেখতে চাও | করণীয় |
| --- | --- |
| Computer-এর development browser | `START-WEB.bat` চালু রাখো, file Save করো |
| Vercel website | Repository-তে update push করে redeploy করো |
| ফোনে install করা APK | `BUILD-APK.bat` দিয়ে নতুন APK বানিয়ে install করো |

Website update করলেই আগে install করা APK-র ভেতরের code বদলে যাবে না। APK-তে code update দিতে আবার build/install করতে হবে।

## ৭. Play Store বা release

Debug APK testing-এর জন্য। নিজের signed release APK/AAB বানাতে Android Studio-এর **Build → Generate Signed App Bundle or APK** ব্যবহার করো। নিজের keystore নির্বাচন বা তৈরি করবে এবং নিরাপদে রাখবে। Source-এ release key/password দেওয়া নেই।

পুরোনো NextOrder APK-র package ID একই হলেও signing key আলাদা হলে সরাসরি update install নাও হতে পারে। পুরোনো app মুছে দিলে তার local data হারাবে, তাই যাচাই ছাড়া uninstall করবে না। Release-এর ক্ষেত্রে আগের signing identity ঠিক রাখতে হবে।

## ৮. Notifications সম্পর্কে

App খোলা থাকলে sync ও supported local/in-app notification কাজ করার ব্যবস্থা আছে। App পুরো বন্ধ থাকা অবস্থায় নতুন order-এর push পেতে Firebase ও আলাদা webhook backend setup লাগবে। শুধু APK বানালেই সেই server/account তৈরি হয় না। Optional bridge setting সেই কাজের জন্য, browser-এ unsupported push-কে চালু দেখানো হয় না।

## Command দিয়ে করতে চাইলে

Project-এর root folder-এ, একবারে একটি line:

```powershell
npm ci
```

```powershell
npm run dev
```

APK বানানোর জন্য:

```powershell
npm run android:debug
```

বিস্তারিত English guide: `docs/DEPLOYMENT.md` ও `docs/ANDROID.md`।
