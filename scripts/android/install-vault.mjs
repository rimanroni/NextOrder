import { readFile, writeFile, readdir, mkdir, access } from 'node:fs/promises';
import { basename, dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const credentialFile = 'nextorder_secure_vault_v1.xml';
const exclusion = `<exclude domain="sharedpref" path="${credentialFile}" />`;

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(path));
    else files.push(path);
  }
  return files;
}

function excludeInSection(xml, section) {
  const expression = new RegExp(`<${section}\\b[^>]*>[\\s\\S]*?<\\/${section}>`);
  const match = xml.match(expression);
  if (!match) {
    // A self-closing section is equivalent to an empty section.
    const empty = new RegExp(`<${section}\\b([^>]*)\\/>`);
    if (empty.test(xml)) return xml.replace(empty, `<${section}$1>\n        ${exclusion}\n    </${section}>`);
    throw new Error(`Cannot safely edit Android backup rules: missing ${section} section.`);
  }
  if (new RegExp(`<exclude\\b(?=[^>]*\\bdomain=["']sharedpref["'])(?=[^>]*\\bpath=["']${credentialFile.replaceAll('.', '\\.')}["'])[^>]*>`).test(match[0])) return xml;
  return xml.replace(expression, match[0].replace(`</${section}>`, `    ${exclusion}\n    </${section}>`));
}

async function installBackupRules(mainDirectory, manifest, attribute, resourceName, sections) {
  const application = manifest.match(/<application\b[^>]*>/s)?.[0];
  if (!application) throw new Error('AndroidManifest.xml has no application element.');
  const existing = application.match(new RegExp(`android:${attribute}=["']([^"']+)["']`))?.[1];
  if (existing === 'false') return manifest; // Backup already disabled by the owner.
  if (existing && !/^@xml\/[a-z0-9_]+$/.test(existing)) {
    throw new Error(`Cannot safely extend android:${attribute}=${existing}; add the vault exclusion manually.`);
  }
  const resource = existing ? existing.slice('@xml/'.length) : resourceName;
  const destination = join(mainDirectory, 'res/xml', `${resource}.xml`);
  let rules;
  if (existing) {
    rules = await readFile(destination, 'utf8');
    for (const section of sections) rules = excludeInSection(rules, section);
  } else {
    rules = await readFile(join(sourceRoot, 'native/android/res/xml', `${resourceName}.xml`), 'utf8');
  }
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, rules);
  if (existing) return manifest;
  return manifest.replace(application, application.replace('<application', `<application\n        android:${attribute}="@xml/${resourceName}"`));
}

function disableAutomaticFirebaseCollection(manifest) {
  // Firebase can initialize before the React demo/permission screens run when a
  // project owner later adds google-services.json. Registration is explicit:
  // Capacitor PushNotifications.register() enables messaging auto-init itself.
  for (const name of ['firebase_messaging_auto_init_enabled', 'firebase_analytics_collection_enabled']) {
    const metadata = new RegExp(`<meta-data\\b(?=[^>]*android:name=["']${name}["'])[^>]*(?:\\/>|>\\s*<\\/meta-data>)`);
    const value = `<meta-data android:name="${name}" android:value="false" />`;
    if (metadata.test(manifest)) manifest = manifest.replace(metadata, value);
    else manifest = manifest.replace(/<application\b[^>]*>/s, application => `${application}\n        ${value}`);
  }
  return manifest;
}

/** Install after cap add/sync. Repeating this preserves other activity and backup customizations. */
export async function installVault(projectRoot = sourceRoot) {
  const mainDirectory = join(projectRoot, 'android/app/src/main');
  try { await access(join(mainDirectory, 'AndroidManifest.xml')); } catch {
    throw new Error('Android project is missing. Run npx cap add android before installing the vault.');
  }
  const activityFiles = (await filesUnder(join(mainDirectory, 'java'))).filter(path => basename(path) === 'MainActivity.java');
  if (activityFiles.length !== 1) throw new Error('Expected exactly one Java MainActivity. Register NextOrderVaultPlugin manually for a custom activity.');
  const activityPath = activityFiles[0];
  let activity = await readFile(activityPath, 'utf8');
  const packageName = activity.match(/^\s*package\s+([a-zA-Z_][\w.]*)\s*;/m)?.[1];
  if (!packageName || !/class\s+MainActivity\s+extends\s+BridgeActivity\b/.test(activity)) {
    throw new Error('MainActivity must extend BridgeActivity and declare a Java package.');
  }
  if (!/registerPlugin\(\s*NextOrderVaultPlugin\.class\s*\)/.test(activity)) {
    if (/void\s+onCreate\s*\(/.test(activity)) {
      if (!/super\.onCreate\([^;]*\);/.test(activity)) throw new Error('MainActivity.onCreate has no super.onCreate call. Register the vault before bridge initialization manually.');
      activity = activity.replace(/(^[ \t]*)super\.onCreate\(/m, '$1registerPlugin(NextOrderVaultPlugin.class);\n$1super.onCreate(');
      if (!activity.includes('registerPlugin(NextOrderVaultPlugin.class);')) throw new Error('Could not safely insert the vault registration.');
    } else {
      activity = activity.replace(/(class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)/, `$1\n    @Override\n    protected void onCreate(android.os.Bundle savedInstanceState) {\n        registerPlugin(NextOrderVaultPlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n`);
    }
  }
  const pluginTemplate = await readFile(join(sourceRoot, 'native/android/com/nextorder/app/NextOrderVaultPlugin.java'), 'utf8');
  const plugin = pluginTemplate.replace(/^package com\.nextorder\.app;/m, `package ${packageName};`);
  const manifestPath = join(mainDirectory, 'AndroidManifest.xml');
  let manifest = await readFile(manifestPath, 'utf8');
  manifest = await installBackupRules(mainDirectory, manifest, 'fullBackupContent', 'nextorder_backup_rules', ['full-backup-content']);
  manifest = await installBackupRules(mainDirectory, manifest, 'dataExtractionRules', 'nextorder_data_extraction_rules', ['cloud-backup', 'device-transfer']);
  manifest = disableAutomaticFirebaseCollection(manifest);
  await writeFile(join(dirname(activityPath), 'NextOrderVaultPlugin.java'), plugin);
  await writeFile(activityPath, activity);
  await writeFile(manifestPath, manifest);
  return { activityPath, packageName };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const flag = process.argv.indexOf('--project');
  const projectRoot = flag < 0 ? sourceRoot : resolve(process.argv[flag + 1] ?? '');
  try {
    await installVault(projectRoot);
    console.log('NextOrder Android Keystore vault installed.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Could not install the Android vault.');
    process.exitCode = 1;
  }
}
