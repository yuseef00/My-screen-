import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const outDir = path.join(rootDir, 'dist-webos');
const webosPublicDir = path.join(rootDir, 'public', 'webos');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('Missing dist/index.html. Run `npm run build:webos` first.');
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.cpSync(distDir, outDir, { recursive: true, force: true });

// Remove nested webos/ folder copied from public/ so root holds clean appinfo.json & icons
fs.rmSync(path.join(outDir, 'webos'), { recursive: true, force: true });

for (const swArtifact of ['sw.js', 'manifest.webmanifest', 'registerSW.js']) {
  fs.rmSync(path.join(outDir, swArtifact), { force: true });
}

const iconSrc = path.join(webosPublicDir, 'icon.png');
const largeIconSrc = path.join(webosPublicDir, 'largeIcon.png');
const splashSrc = path.join(rootDir, 'public', 'pwa-512x512.png');

if (fs.existsSync(iconSrc)) {
  fs.copyFileSync(iconSrc, path.join(outDir, 'icon.png'));
}
if (fs.existsSync(largeIconSrc)) {
  fs.copyFileSync(largeIconSrc, path.join(outDir, 'largeIcon.png'));
}
if (fs.existsSync(splashSrc)) {
  fs.copyFileSync(splashSrc, path.join(outDir, 'splash.png'));
}

const appInfoPath = path.join(webosPublicDir, 'appinfo.json');
const appInfo = JSON.parse(fs.readFileSync(appInfoPath, 'utf8'));
appInfo.icon = 'icon.png';
appInfo.largeIcon = 'largeIcon.png';
appInfo.splashBackground = fs.existsSync(path.join(outDir, 'splash.png'))
  ? 'splash.png'
  : 'largeIcon.png';
if (process.env.WEBOS_APP_VERSION) {
  appInfo.version = process.env.WEBOS_APP_VERSION;
}
fs.writeFileSync(path.join(outDir, 'appinfo.json'), `${JSON.stringify(appInfo, null, 2)}\n`, 'utf8');

// Ensure index.html uses strictly relative paths for file:// loading on LG webOS TVs
const indexHtmlPath = path.join(outDir, 'index.html');
let indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
indexHtml = indexHtml
  .replace(/href="\/(pwa-[^"]+|apple-[^"]+)"/g, 'href="./$1"')
  .replace(/content="\/(pwa-[^"]+)"/g, 'content="./$1"');
fs.writeFileSync(indexHtmlPath, indexHtml, 'utf8');

console.log('Prepared dist-webos staging folder for ares-package (.ipk) successfully.');
