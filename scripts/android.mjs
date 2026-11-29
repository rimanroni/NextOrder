import { access, readFile, writeFile, readdir, mkdir, rm, copyFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { dirname, resolve, join, delimiter, parse } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { installVault } from './android/install-vault.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const windows = process.platform === 'win32';
const android = join(root, 'android');
const versionName = '2.3.3';
const versionCode = 23003;
const javaFile = windows ? 'java.exe' : 'java';
const javacFile = windows ? 'javac.exe' : 'javac';
const cli = join(root, 'node_modules/@capacitor/cli/bin/capacitor');

async function exists(path) {
  try { await access(path); return true; } catch { return false; }
}

function run(executable, arguments_, cwd = root, environment = process.env) {
  return new Promise((resolvePromise, reject) => {
    // Executables and arguments stay separate. No shell, .cmd or .bat interpolation.
    const child = spawn(executable, arguments_, { cwd, env: environment, stdio: 'inherit', shell: false });
    child.once('error', reject);
    child.once('close', (code, signal) => code === 0
      ? resolvePromise()
      : reject(new Error(`${arguments_[0] || executable} failed (${signal || `exit ${code}`}). See the error above.`)));
  });
}

async function childDirectories(path) {
  try { return (await readdir(path, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => join(path, entry.name)); }
  catch { return []; }
}

async function findJava() {
  const candidates = [process.env.JAVA_HOME, process.env.JDK_HOME, process.env.STUDIO_JDK];
  const current = spawnSync(javaFile, ['-XshowSettings:properties', '-version'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
  candidates.push((current.stderr || '').match(/^\s*java\.home\s*=\s*(.+)$/m)?.[1]?.trim());
  if (windows) {
    for (const programFiles of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
      if (!programFiles) continue;
      for (const vendor of ['Eclipse Adoptium', 'Microsoft', 'Java', 'Amazon Corretto']) {
        candidates.push(...await childDirectories(join(programFiles, vendor)));
      }
      candidates.push(join(programFiles, 'Android/Android Studio/jbr'));
    }
    if (process.env.LOCALAPPDATA) {
      candidates.push(...await childDirectories(join(process.env.LOCALAPPDATA, 'Programs/Eclipse Adoptium')));
    }
  } else if (process.platform === 'darwin') {
    candidates.push(...(await childDirectories('/Library/Java/JavaVirtualMachines')).map(path => join(path, 'Contents/Home')));
    candidates.push('/Applications/Android Studio.app/Contents/jbr/Contents/Home');
  } else {
    candidates.push(...await childDirectories('/usr/lib/jvm'));
    candidates.push('/opt/android-studio/jbr');
  }
  const compatible = [];
  for (const candidate of [...new Set(candidates.filter(Boolean).map(path => resolve(path)))]) {
    if (!await exists(join(candidate, 'bin', javaFile)) || !await exists(join(candidate, 'bin', javacFile))) continue;
    const result = spawnSync(join(candidate, 'bin', javaFile), ['-version'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    const major = Number(`${result.stderr || ''}\n${result.stdout || ''}`.match(/version\s+"(\d+)(?:\.|"|-)/)?.[1]);
    if (result.status === 0 && major >= 21 && major <= 24) compatible.push({ directory: candidate, major });
  }
  compatible.sort((a, b) => a.major - b.major); // Prefer JDK 21 when installed.
  return compatible[0];
}

async function findSdk() {
  const candidates = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT];
  try {
    const properties = await readFile(join(android, 'local.properties'), 'utf8');
    const configured = properties.match(/^sdk\.dir\s*=\s*(.+)$/m)?.[1];
    if (configured) candidates.push(configured.replace(/\\([\\: =])/g, '$1'));
  } catch { /* A fresh checkout has no machine-specific SDK path. */ }
  if (windows) candidates.push(join(process.env.LOCALAPPDATA || join(homedir(), 'AppData/Local'), 'Android/Sdk'));
  else if (process.platform === 'darwin') candidates.push(join(homedir(), 'Library/Android/sdk'));
  else candidates.push(join(homedir(), 'Android/Sdk'));
  for (const candidate of candidates.filter(Boolean)) {
    if (await exists(join(candidate, 'platforms')) || await exists(join(candidate, 'cmdline-tools'))) return resolve(candidate);
  }
  return undefined;
}

async function writeSdkPath(sdk) {
  const path = join(android, 'local.properties');
  let contents = '';
  try { contents = await readFile(path, 'utf8'); } catch { /* First setup. */ }
  const escaped = sdk.replaceAll('\\', '/').replaceAll(':', '\\:');
  const line = `sdk.dir=${escaped}`;
  contents = /^sdk\.dir\s*=/m.test(contents) ? contents.replace(/^sdk\.dir\s*=.*$/m, line) : contents + (contents.endsWith('\n') || !contents ? '' : '\n') + line + '\n';
  await writeFile(path, contents);
}

async function restoreResources(source, destination) {
  await mkdir(destination, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      await restoreResources(join(source, entry.name), join(destination, entry.name));
    } else if (entry.isFile()) {
      // Capacitor ships PNG icons; the original app uses WebP. Android treats
      // equal names with different extensions as duplicate resource definitions.
      for (const existing of await readdir(destination, { withFileTypes: true })) {
        if (existing.isFile() && existing.name !== entry.name && parse(existing.name).name === parse(entry.name).name) {
          await rm(join(destination, existing.name));
        }
      }
      await copyFile(join(source, entry.name), join(destination, entry.name));
    }
  }
}

async function prepareAndroid() {
  if (!await exists(cli)) throw new Error('Dependencies are missing. Run npm ci from the project folder first.');
  await run(process.execPath, [join(root, 'scripts/build.mjs'), '--web-only']);
  if (!await exists(join(android, 'app/build.gradle'))) await run(process.execPath, [cli, 'add', 'android']);
  await run(process.execPath, [cli, 'sync', 'android']);
  await installVault(root);
  const gradlePath = join(android, 'app/build.gradle');
  let gradle = await readFile(gradlePath, 'utf8');
  if (!/\bversionCode\s+\d+/.test(gradle) || !/\bversionName\s+['"][^'"]+['"]/.test(gradle)) {
    throw new Error('Could not identify Android version settings. Set versionCode 23003 and versionName "2.3.3" in android/app/build.gradle.');
  }
  gradle = gradle.replace(/\bversionCode\s+\d+/, `versionCode ${versionCode}`).replace(/\bversionName\s+['"][^'"]+['"]/, `versionName "${versionName}"`);
  await writeFile(gradlePath, gradle);
  const resourceSource = join(root, 'native/android-res');
  if (await exists(resourceSource)) await restoreResources(resourceSource, join(android, 'app/src/main/res'));
  const sdk = await findSdk();
  if (sdk) await writeSdkPath(sdk);
  console.log('Android source synchronized; bundled web assets and encrypted credential vault installed.');
  return sdk;
}

function javaInstructions() {
  return [
    'A full JDK 21 is required (JDK 22–24 also works with this Gradle wrapper).',
    'Java 25 is not supported by this project\'s Gradle 8.14.3.',
    'Install Eclipse Temurin 21 JDK: https://adoptium.net/temurin/releases/?version=21',
    'Then rerun this command. For a custom installation, set JAVA_HOME to the JDK root, not its bin folder.',
    windows ? 'PowerShell example for this terminal only: $env:JAVA_HOME = "C:\\Program Files\\Eclipse Adoptium\\YOUR-JDK-21-FOLDER"' : 'Terminal example: export JAVA_HOME=/path/to/jdk-21',
  ].join('\n');
}

async function main() {
  const action = process.argv[2] || 'sync';
  if (!['sync', 'open', 'debug', 'release'].includes(action)) {
    throw new Error('Usage: node scripts/android.mjs sync|open|debug|release');
  }
  const sdk = await prepareAndroid();
  if (action === 'sync') return;
  const java = await findJava();
  const environment = {
    ...process.env,
    ...(sdk ? { ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk } : {}),
    ...(java ? { JAVA_HOME: java.directory, PATH: join(java.directory, 'bin') + delimiter + (process.env.PATH || process.env.Path || '') } : {}),
  };
  if (windows && java) {
    // Windows environment names are case-insensitive; avoid duplicate Path/PATH entries.
    for (const key of Object.keys(environment)) if (key !== 'PATH' && key.toLowerCase() === 'path') delete environment[key];
  }
  if (action === 'open') {
    if (java) console.log(`Using JDK ${java.major}: ${java.directory}. Select this JDK in Android Studio's Gradle settings if needed.`);
    else console.log(javaInstructions());
    await run(process.execPath, [cli, 'open', 'android'], root, environment);
    return;
  }
  if (!java) throw new Error(javaInstructions());
  if (!sdk) throw new Error('Android SDK was not found. Install Android Studio, open SDK Manager, install Android SDK Platform 36, and set ANDROID_HOME to the SDK path if it is in a custom folder.');
  if (!await exists(join(sdk, 'platforms/android-36/android.jar'))) {
    throw new Error(`Android SDK Platform 36 is missing in ${sdk}. Install it with Android Studio → SDK Manager → SDK Platforms, then rerun this command.`);
  }
  console.log(`Building with JDK ${java.major} and Android SDK ${sdk}.`);
  const task = action === 'debug' ? 'assembleDebug' : 'assembleRelease';
  // Launch the standard Gradle wrapper main class directly. This is equivalent to
  // gradlew but safely handles Windows paths with spaces without executing .bat text.
  await run(join(java.directory, 'bin', javaFile), [
    '-Dorg.gradle.appname=gradlew', '-classpath', join(android, 'gradle/wrapper/gradle-wrapper.jar'),
    'org.gradle.wrapper.GradleWrapperMain', task, '--console=plain', '--stacktrace',
  ], android, environment);
  if (action === 'debug') {
    const apk = join(android, 'app/build/outputs/apk/debug/app-debug.apk');
    if (!await exists(apk)) throw new Error('Gradle finished but the expected debug APK was not found. Check android/app/build/outputs/apk.');
    await mkdir(join(root, 'artifacts'), { recursive: true });
    const output = join(root, 'artifacts', `NextOrder-${versionName}-debug.apk`);
    await copyFile(apk, output);
    console.log(`Debug APK ready: ${output}`);
  } else {
    console.log('Release build finished. Files are in android/app/build/outputs/apk/release.');
    console.log('Without your own signing configuration, the release APK is unsigned. Use Android Studio → Build → Generate Signed App Bundle or APK with your own keystore before distribution.');
  }
}

main().catch(error => {
  console.error('\n' + (error instanceof Error ? error.message : 'Android preparation failed.'));
  process.exitCode = 1;
});
