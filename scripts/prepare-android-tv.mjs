import fs from 'node:fs';
import path from 'node:path';
import {
  ANDROID_NETWORK_SECURITY_CONFIG_XML,
  patchAndroidAppBuildGradle,
  patchAndroidManifestXml,
  patchAndroidVariablesGradle,
  patchMainActivityJava,
} from './androidTvPatchers.mjs';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const appMainDir = path.join(androidDir, 'app', 'src', 'main');
const manifestPath = path.join(appMainDir, 'AndroidManifest.xml');
const appBuildGradlePath = path.join(androidDir, 'app', 'build.gradle');
const variablesGradlePath = path.join(androidDir, 'variables.gradle');
const resDir = path.join(appMainDir, 'res');

if (!fs.existsSync(manifestPath)) {
  console.error('Missing android/app/src/main/AndroidManifest.xml. Run `npx cap add android` first.');
  process.exit(1);
}

// 1. Copy official Shashty launcher icons and dedicated 320x180 Android TV Leanback banner
const icon192 = path.join(rootDir, 'public', 'pwa-192x192.png');
const icon512 = path.join(rootDir, 'public', 'pwa-512x512.png');
const dedicatedBanner = path.join(rootDir, 'public', 'android-tv-banner.png');
const fallbackBanner = path.join(rootDir, 'public', 'webos', 'largeIcon.png');
const tvBannerSrc = fs.existsSync(dedicatedBanner)
  ? dedicatedBanner
  : fs.existsSync(fallbackBanner)
    ? fallbackBanner
    : icon512;

for (const folder of ['drawable', 'drawable-xhdpi']) {
  const dir = path.join(resDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(tvBannerSrc)) {
    fs.copyFileSync(tvBannerSrc, path.join(dir, 'tv_banner.png'));
  }
}

const mipmapFolders = [
  'mipmap-mdpi',
  'mipmap-hdpi',
  'mipmap-xhdpi',
  'mipmap-xxhdpi',
  'mipmap-xxxhdpi',
];
for (const folder of mipmapFolders) {
  const dir = path.join(resDir, folder);
  if (!fs.existsSync(dir)) continue;
  const srcIcon =
    folder === 'mipmap-mdpi' || folder === 'mipmap-hdpi'
      ? fs.existsSync(icon192)
        ? icon192
        : icon512
      : fs.existsSync(icon512)
        ? icon512
        : icon192;
  if (!fs.existsSync(srcIcon)) continue;
  for (const targetName of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
    const dest = path.join(dir, targetName);
    if (fs.existsSync(dest)) {
      fs.copyFileSync(srcIcon, dest);
    }
  }
}

// 2. Patch strings.xml so app name is Arabic "شاشتي"
const stringsPath = path.join(resDir, 'values', 'strings.xml');
if (fs.existsSync(stringsPath)) {
  let stringsXml = fs.readFileSync(stringsPath, 'utf8');
  stringsXml = stringsXml
    .replace(/<string name="app_name">[^<]*<\/string>/, '<string name="app_name">شاشتي</string>')
    .replace(
      /<string name="title_activity_main">[^<]*<\/string>/,
      '<string name="title_activity_main">شاشتي</string>'
    );
  fs.writeFileSync(stringsPath, stringsXml, 'utf8');
}

// 2b. Write Android 9+ network_security_config.xml so HTTP streams & user CAs work cleanly
const xmlDir = path.join(resDir, 'xml');
fs.mkdirSync(xmlDir, { recursive: true });
fs.writeFileSync(
  path.join(xmlDir, 'network_security_config.xml'),
  ANDROID_NETWORK_SECURITY_CONFIG_XML,
  'utf8'
);

// 3. Patch AndroidManifest.xml for Android 9+ TV (Leanback + Touchscreen optional + Landscape + Network config)
const manifest = fs.readFileSync(manifestPath, 'utf8');
fs.writeFileSync(manifestPath, patchAndroidManifestXml(manifest), 'utf8');

// 4. Patch variables.gradle & app/build.gradle for minSdkVersion 23 & Universal 32/64-bit ABIs
if (fs.existsSync(variablesGradlePath)) {
  const rawVars = fs.readFileSync(variablesGradlePath, 'utf8');
  fs.writeFileSync(variablesGradlePath, patchAndroidVariablesGradle(rawVars), 'utf8');
}

if (fs.existsSync(appBuildGradlePath)) {
  const rawBuildGradle = fs.readFileSync(appBuildGradlePath, 'utf8');
  fs.writeFileSync(appBuildGradlePath, patchAndroidAppBuildGradle(rawBuildGradle), 'utf8');
}

// 5. Patch MainActivity.java to allow TV remote autoplay, initial D-Pad focus, & mixed stream playback
function findMainActivity(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(full);
      if (found) return found;
    } else if (entry.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
}

const javaRoot = path.join(appMainDir, 'java');
const mainActivityPath = fs.existsSync(javaRoot) ? findMainActivity(javaRoot) : null;
if (mainActivityPath) {
  const javaCode = fs.readFileSync(mainActivityPath, 'utf8');
  fs.writeFileSync(mainActivityPath, patchMainActivityJava(javaCode), 'utf8');
}

console.log('Prepared Android & Android TV project successfully (Manifest + Universal ABI + TV Banner + D-Pad).');

const releaseGradlePath = 'android/app/build.gradle';
if (fs.existsSync(releaseGradlePath)) {
  let bg = fs.readFileSync(releaseGradlePath, 'utf8');
  if (!bg.includes("signingConfigs")) {
    bg = bg.replace("buildTypes {", "signingConfigs { release { storeFile file('release.keystore'); storePassword 'Shashty2027'; keyAlias 'shashty'; keyPassword 'Shashty2027'; v1SigningEnabled true; v2SigningEnabled true } } buildTypes {");
    bg = bg.replace("minifyEnabled false", "signingConfig signingConfigs.release; minifyEnabled false");
    fs.writeFileSync(releaseGradlePath, bg);
  }
}
