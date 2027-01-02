/**
 * Pure Android & Android TV configuration patchers used by `prepare-android-tv.mjs`
 * and unit-tested in `tvCompat.test.mjs`.
 */

export const ANDROID_TV_REQUIRED_FALSE_FEATURES = [
  'android.hardware.touchscreen',
  'android.software.leanback',
  'android.hardware.faketouch',
  'android.hardware.camera',
  'android.hardware.camera.autofocus',
  'android.hardware.location',
  'android.hardware.location.gps',
  'android.hardware.location.network',
  'android.hardware.telephony',
  'android.hardware.microphone',
  'android.hardware.wifi',
  'android.hardware.ethernet',
  'android.hardware.screen.landscape',
];

export const ANDROID_TV_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.WAKE_LOCK',
];

export const ANDROID_NETWORK_SECURITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="true">
        <trust-anchors>
            <certificates src="system" />
            <certificates src="user" />
        </trust-anchors>
    </base-config>
</network-security-config>
`;

const FULL_CONFIG_CHANGES =
  'orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation|density';

/**
 * Patches `AndroidManifest.xml` for full Android TV & Google TV compatibility (including Android 9 / API 28 through 15+):
 * - Marks touchscreen, leanback, camera, location, telephony, microphone, etc. as `required="false"`
 * - Rewrites any existing `<uses-feature ...>` tags with `required="true"` (or omitted `required`) to `required="false"`
 * - Adds `LEANBACK_LAUNCHER` category to `MainActivity`
 * - Adds `android:banner="@drawable/tv_banner"`, `usesCleartextTraffic="true"`, `networkSecurityConfig="@xml/network_security_config"`
 * - Adds `largeHeap="true"`, `hardwareAccelerated="true"`, `extractNativeLibs="true"`, `enableOnBackInvokedCallback="false"`
 * - Declares `<uses-library android:name="org.apache.http.legacy" android:required="false" />` for Android 9+ TV WebView compatibility
 * - Enforces `android:screenOrientation="sensorLandscape"`, `launchMode="singleTask"`, `exported="true"`, and full `configChanges` on `MainActivity`
 */
export function patchAndroidManifestXml(rawManifest) {
  let manifest = rawManifest;

  // 1. Force any pre-existing <uses-feature ... /> elements to android:required="false"
  manifest = manifest.replace(/<uses-feature\b([^>]*?)\/?>/g, (_full, attrs) => {
    let cleaned = attrs.trim();
    if (/android:required\s*=/.test(cleaned)) {
      cleaned = cleaned.replace(/android:required\s*=\s*"[^"]*"/g, 'android:required="false"');
    } else {
      cleaned = `${cleaned} android:required="false"`.trim();
    }
    cleaned = cleaned.replace(/\s*\/\s*$/, '').trim();
    return `<uses-feature ${cleaned} />`;
  });

  // 2. Ensure required TV permissions exist
  const missingPermissions = ANDROID_TV_PERMISSIONS.filter(
    (perm) => !manifest.includes(`android:name="${perm}"`)
  );
  if (missingPermissions.length > 0) {
    const permBlock = missingPermissions
      .map((perm) => `    <uses-permission android:name="${perm}" />`)
      .join('\n');
    manifest = manifest.replace('<application', `${permBlock}\n\n    <application`);
  }

  // 3. Ensure every non-required hardware/software feature declaration is present
  const missingFeatures = ANDROID_TV_REQUIRED_FALSE_FEATURES.filter(
    (feat) => !manifest.includes(`android:name="${feat}"`)
  );
  if (missingFeatures.length > 0) {
    const featureBlock = missingFeatures
      .map((feat) => `    <uses-feature android:name="${feat}" android:required="false" />`)
      .join('\n');
    manifest = manifest.replace('<application', `${featureBlock}\n\n    <application`);
  }

  // 3b. Declare support for all TV & tablet screen sizes and densities
  if (!manifest.includes('<supports-screens')) {
    manifest = manifest.replace(
      '<application',
      `    <supports-screens android:smallScreens="true" android:normalScreens="true" android:largeScreens="true" android:xlargeScreens="true" android:anyDensity="true" />\n\n    <application`
    );
  }

  // 4. Patch <application ...> attributes for Android 9+ TV security config, banner, heap, acceleration & Back key
  manifest = manifest.replace(/<application\b([^>]*)>/, (_full, attrs) => {
    let nextAttrs = attrs;
    const ensureAppAttr = (attrName, attrValue) => {
      const re = new RegExp(`${attrName}\\s*=\\s*"[^"]*"`);
      if (re.test(nextAttrs)) {
        nextAttrs = nextAttrs.replace(re, `${attrName}="${attrValue}"`);
      } else {
        nextAttrs += `\n        ${attrName}="${attrValue}"`;
      }
    };
    ensureAppAttr('android:supportsRtl', 'true');
    ensureAppAttr('android:banner', '@drawable/tv_banner');
    ensureAppAttr('android:usesCleartextTraffic', 'true');
    ensureAppAttr('android:networkSecurityConfig', '@xml/network_security_config');
    ensureAppAttr('android:hardwareAccelerated', 'true');
    ensureAppAttr('android:extractNativeLibs', 'true');
    ensureAppAttr('android:largeHeap', 'true');
    ensureAppAttr('android:enableOnBackInvokedCallback', 'false');
    return `<application${nextAttrs}>`;
  });

  // 4b. Android 9 (API 28) removed org.apache.http.legacy from the default bootclasspath
  if (!manifest.includes('android:name="org.apache.http.legacy"')) {
    manifest = manifest.replace(
      '</application>',
      `        <uses-library android:name="org.apache.http.legacy" android:required="false" />\n    </application>`
    );
  }

  // 5. Patch <activity ... MainActivity ...> for landscape orientation, singleTask & TV configChanges
  manifest = manifest.replace(
    /<activity\b([^>]*android:name="[^"]*MainActivity"[^>]*)>/,
    (_full, attrs) => {
      let nextAttrs = attrs;
      const ensureActivityAttr = (attrName, attrValue) => {
        const re = new RegExp(`${attrName}\\s*=\\s*"[^"]*"`);
        if (re.test(nextAttrs)) {
          nextAttrs = nextAttrs.replace(re, `${attrName}="${attrValue}"`);
        } else {
          nextAttrs += `\n            ${attrName}="${attrValue}"`;
        }
      };
      ensureActivityAttr('android:exported', 'true');
      ensureActivityAttr('android:launchMode', 'singleTask');
      ensureActivityAttr('android:screenOrientation', 'landscape');
      ensureActivityAttr('android:resizeableActivity', 'true');
      ensureActivityAttr('android:configChanges', FULL_CONFIG_CHANGES);
      return `<activity${nextAttrs}>`;
    }
  );

  // 6. Add LEANBACK_LAUNCHER category alongside LAUNCHER
  if (!manifest.includes('android.intent.category.LEANBACK_LAUNCHER')) {
    manifest = manifest.replace(
      '<category android:name="android.intent.category.LAUNCHER" />',
      '<category android:name="android.intent.category.LAUNCHER" />\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />'
    );
  }

  return manifest;
}

/**
 * Patches `android/variables.gradle` so `minSdkVersion` is compatible with older Android TV boxes
 * (API 23 / Android 6.0, maximum backward compatibility supported by Capacitor Android 7).
 */
export function patchAndroidVariablesGradle(rawVariables) {
  let out = rawVariables;
  if (/minSdkVersion\s*=\s*\d+/.test(out)) {
    out = out.replace(/minSdkVersion\s*=\s*\d+/g, 'minSdkVersion = 23');
  } else if (/ext\s*\{/.test(out)) {
    out = out.replace(/ext\s*\{/, 'ext {\n    minSdkVersion = 23');
  }
  return out;
}

/**
 * Patches `android/app/build.gradle` to:
 * - Include 32-bit (`armeabi-v7a`), 64-bit (`arm64-v8a`), and x86/x86_64 CPU ABIs in `defaultConfig`
 * - Disable ABI splits so Gradle builds a single Universal APK runnable across all Android TV boxes
 * - Wire persistent release signing via `keystore.properties` or environment variables
 *   (`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`)
 *   with ZERO hardcoded secrets and full v1 + v2 + v3 APK Signature Schemes for Android 9+ TVs.
 * - Falls back safely to debug signing when no persistent keystore is provided so builds never crash.
 */
export function patchAndroidAppBuildGradle(rawBuildGradle) {
  let gradle = rawBuildGradle;

  if (!gradle.includes('abiFilters')) {
    gradle = gradle.replace(
      /defaultConfig\s*\{/,
      `defaultConfig {\n        ndk {\n            abiFilters "armeabi-v7a", "arm64-v8a", "x86", "x86_64"\n        }`
    );
  }

  if (!/splits\s*\{[\s\S]*?abi\s*\{/.test(gradle)) {
    gradle = gradle.replace(
      /android\s*\{/,
      `android {\n    splits {\n        abi {\n            enable false\n        }\n    }`
    );
  }

  if (!gradle.includes('useLegacyPackaging')) {
    gradle = gradle.replace(
      /android\s*\{/,
      `android {\n    packaging {\n        jniLibs {\n            useLegacyPackaging true\n        }\n    }`
    );
  }

  if (!gradle.includes('shashtySigningProps')) {
    const signingLoaderBlock = `def shashtySigningProps = new Properties()
def shashtyKeystorePropsFile = rootProject.file('keystore.properties')
if (shashtyKeystorePropsFile.exists()) {
    shashtyKeystorePropsFile.withInputStream { shashtySigningProps.load(it) }
}
def shashtyStorePath = shashtySigningProps['storeFile'] ?: System.getenv('ANDROID_KEYSTORE_PATH')
def shashtyStorePassword = shashtySigningProps['storePassword'] ?: System.getenv('ANDROID_KEYSTORE_PASSWORD')
def shashtyKeyAlias = shashtySigningProps['keyAlias'] ?: System.getenv('ANDROID_KEY_ALIAS')
def shashtyKeyPassword = shashtySigningProps['keyPassword'] ?: System.getenv('ANDROID_KEY_PASSWORD')
def shashtyHasReleaseKey = shashtyStorePath && shashtyStorePassword && shashtyKeyAlias && shashtyKeyPassword && file(shashtyStorePath).exists()

`;
    gradle = gradle.replace(/android\s*\{/, `${signingLoaderBlock}android {`);
  }

  if (!gradle.includes('signingConfigs')) {
    gradle = gradle.replace(
      /android\s*\{/,
      `android {\n    signingConfigs {\n        release {\n            if (shashtyHasReleaseKey) {\n                storeFile file(shashtyStorePath)\n                storePassword shashtyStorePassword\n                keyAlias shashtyKeyAlias\n                keyPassword shashtyKeyPassword\n                enableV1Signing true\n                enableV2Signing true\n                enableV3Signing true\n            }\n        }\n    }`
    );
  }

  if (!gradle.includes('shashtyHasReleaseKey ? signingConfigs.release : signingConfigs.debug')) {
    if (gradle.includes('signingConfig signingConfigs.release')) {
      gradle = gradle.replace(
        'signingConfig signingConfigs.release',
        'signingConfig shashtyHasReleaseKey ? signingConfigs.release : signingConfigs.debug'
      );
    } else if (/buildTypes\s*\{[\s\S]*?release\s*\{/.test(gradle)) {
      gradle = gradle.replace(
        /buildTypes\s*\{[\s\S]*?release\s*\{/,
        (match) =>
          `${match}\n            signingConfig shashtyHasReleaseKey ? signingConfigs.release : signingConfigs.debug`
      );
    }
  }

  return gradle;
}

/**
 * Patches `MainActivity.java` for Android 9–15+ TV WebView compatibility:
 * - Keeps screen awake during streaming & dark background color (#0E141A) to eliminate boot flash
 * - Enables autoplay, mixed content (HTTPS shell playing HTTP IPTV streams), third-party cookies for embeds
 * - Disables Safe Browsing block on API 26+ (Android 9+ TVs frequently stall or blank video iframes)
 * - Enables short-edges cutout mode (API 28+ / Android 9+) & clean immersive sticky TV window flags
 * - Sets initial D-Pad focus and hardware Back button routing to close overlays/players before exiting
 */
export function patchMainActivityJava(rawJavaCode) {
  let javaCode = rawJavaCode;
  if (javaCode.includes('SHASHTY_ANDROID_9_COMPAT')) {
    return javaCode;
  }

  const importsBlock = `import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;`;

  if (javaCode.includes('import com.getcapacitor.BridgeActivity;')) {
    javaCode = javaCode.replace('import com.getcapacitor.BridgeActivity;', importsBlock);
  }

  const patchedClass = `public class MainActivity extends BridgeActivity {
    // SHASHTY_ANDROID_9_COMPAT
    private void applyImmersiveTvUi() {
        try {
            View decor = getWindow().getDecorView();
            decor.setBackgroundColor(Color.parseColor("#0E141A"));
            decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            );
        } catch (Throwable ignored) {
            // Some restricted TV launchers do not allow immersive system UI flags
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } catch (Throwable ignored) {
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                getWindow().setAttributes(lp);
            }
        } catch (Throwable ignored) {
        }
        applyImmersiveTvUi();

        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebView webView = this.bridge.getWebView();
                webView.setBackgroundColor(Color.parseColor("#0E141A"));
                // Avoid forcing LAYER_TYPE_HARDWARE on WebView directly; many Android 9 TV GPUs render black screens.

                WebSettings settings = webView.getSettings();
                settings.setJavaScriptEnabled(true);
                settings.setMediaPlaybackRequiresUserGesture(false);
                settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
                settings.setDomStorageEnabled(true);
                settings.setDatabaseEnabled(true);
                settings.setAllowFileAccess(true);
                settings.setAllowContentAccess(true);
                settings.setUseWideViewPort(true);
                settings.setLoadWithOverviewMode(true);
                settings.setNeedInitialFocus(true);
                settings.setJavaScriptCanOpenWindowsAutomatically(false);
                settings.setCacheMode(WebSettings.LOAD_DEFAULT);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    try {
                        settings.setSafeBrowsingEnabled(false);
                    } catch (Throwable ignored) {
                    }
                }

                try {
                    CookieManager cookieManager = CookieManager.getInstance();
                    cookieManager.setAcceptCookie(true);
                    cookieManager.setAcceptThirdPartyCookies(webView, true);
                } catch (Throwable ignored) {
                    // Ignore WebView cookie manager errors on restricted TV ROMs
                }

                webView.setFocusable(true);
                webView.setFocusableInTouchMode(true);
                webView.requestFocus();

                getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
                    @Override
                    public void handleOnBackPressed() {
                        try {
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
                        } catch (Throwable ignored) {
                            setEnabled(false);
                            getOnBackPressedDispatcher().onBackPressed();
                            setEnabled(true);
                        }
                    }
                });
            }
        } catch (Throwable ignored) {
            // Keep Activity alive even if a TV ROM omits optional WebView settings APIs
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveTvUi();
        }
    }
}`;

  if (javaCode.includes('public class MainActivity extends BridgeActivity {}')) {
    javaCode = javaCode.replace('public class MainActivity extends BridgeActivity {}', patchedClass);
  } else {
    javaCode = javaCode.replace(/public class MainActivity extends BridgeActivity \{[\s\S]*\}/, patchedClass);
  }

  return javaCode;
}
