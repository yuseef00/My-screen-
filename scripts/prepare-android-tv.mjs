import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const appMainDir = path.join(androidDir, 'app', 'src', 'main');
const manifestPath = path.join(appMainDir, 'AndroidManifest.xml');
const resDir = path.join(appMainDir, 'res');

if (!fs.existsSync(manifestPath)) {
  console.error('Missing android/app/src/main/AndroidManifest.xml. Run `npx cap add android` first.');
  process.exit(1);
}

// 1. Copy official Shashty launcher icons and Android TV Leanback banner
const icon192 = path.join(rootDir, 'public', 'pwa-192x192.png');
const icon512 = path.join(rootDir, 'public', 'pwa-512x512.png');
const tvBannerSrc = fs.existsSync(path.join(rootDir, 'public', 'webos', 'largeIcon.png'))
  ? path.join(rootDir, 'public', 'webos', 'largeIcon.png')
  : icon512;

const drawableDir = path.join(resDir, 'drawable');
fs.mkdirSync(drawableDir, { recursive: true });
if (fs.existsSync(tvBannerSrc)) {
  fs.copyFileSync(tvBannerSrc, path.join(drawableDir, 'tv_banner.png'));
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

// 3. Patch AndroidManifest.xml for Android TV (Leanback) + Mobile + Cleartext media streams
let manifest = fs.readFileSync(manifestPath, 'utf8');

if (!manifest.includes('android.permission.ACCESS_NETWORK_STATE')) {
  manifest = manifest.replace(
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />\n    <uses-permission android:name="android.permission.WAKE_LOCK" />'
  );
} else if (!manifest.includes('android.permission.WAKE_LOCK')) {
  manifest = manifest.replace(
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.WAKE_LOCK" />'
  );
}

if (!manifest.includes('android.software.leanback')) {
  manifest = manifest.replace(
    '<application',
    `    <uses-feature android:name="android.software.leanback" android:required="false" />\n    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />\n\n    <application`
  );
}

if (!manifest.includes('android:banner=')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:banner="@drawable/tv_banner"\n        android:usesCleartextTraffic="true"\n        android:hardwareAccelerated="true"'
  );
} else if (!manifest.includes('android:usesCleartextTraffic=')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:usesCleartextTraffic="true"\n        android:hardwareAccelerated="true"'
  );
} else if (!manifest.includes('android:hardwareAccelerated=')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:hardwareAccelerated="true"'
  );
}

if (!manifest.includes('android.intent.category.LEANBACK_LAUNCHER')) {
  manifest = manifest.replace(
    '<category android:name="android.intent.category.LAUNCHER" />',
    '<category android:name="android.intent.category.LAUNCHER" />\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />'
  );
}

fs.writeFileSync(manifestPath, manifest, 'utf8');

// 4. Patch MainActivity.java to allow TV remote autoplay & mixed stream playback inside WebView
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
  let javaCode = fs.readFileSync(mainActivityPath, 'utf8');
  if (!javaCode.includes('FLAG_KEEP_SCREEN_ON')) {
    if (!javaCode.includes('import android.os.Bundle;')) {
      javaCode = javaCode.replace(
        'import com.getcapacitor.BridgeActivity;',
        `import android.graphics.Color;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;`
      );
    }
    const patchedClass = `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.setBackgroundColor(Color.parseColor("#0E141A"));
            WebSettings settings = webView.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(true);
            settings.setJavaScriptCanOpenWindowsAutomatically(false);
            webView.setFocusable(true);
            webView.setFocusableInTouchMode(true);
            webView.requestFocus();
            getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    webView.evaluateJavascript(
                        "(function(){var p=document.querySelector('[data-player-dialog=true]');var evt=new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true});var handled=!window.dispatchEvent(evt);return Boolean(p||handled);})()",
                        result -> {
                            if (!"true".equals(result)) {
                                if (webView.canGoBack()) {
                                    webView.goBack();
                                } else {
                                    setEnabled(false);
                                    getOnBackPressedDispatcher().onBackPressed();
                                    setEnabled(true);
                                }
                            }
                        }
                    );
                }
            });
        }
    }
}`;
    if (javaCode.includes('public class MainActivity extends BridgeActivity {}')) {
      javaCode = javaCode.replace('public class MainActivity extends BridgeActivity {}', patchedClass);
    } else {
      javaCode = javaCode.replace(/public class MainActivity extends BridgeActivity \{[\s\S]*\}/, patchedClass);
    }
    fs.writeFileSync(mainActivityPath, javaCode, 'utf8');
  }
}

console.log('Prepared Android & Android TV project successfully.');
