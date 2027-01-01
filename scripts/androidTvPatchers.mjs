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
  'android.hardware.screen.landscape',
];

export const ANDROID_TV_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.WAKE_LOCK',
];

const FULL_CONFIG_CHANGES =
  'orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation|density';

/**
 * Patches `AndroidManifest.xml` for full Android TV & Google TV compatibility:
 * - Marks touchscreen, leanback, camera, location, telephony, microphone, etc. as `required="false"`
 * - Rewrites any existing `<uses-feature ...>` tags with `required="true"` (or omitted `required`) to `required="false"`
 * - Adds `LEANBACK_LAUNCHER` category to `MainActivity`
 * - Adds `android:banner="@drawable/tv_banner"`, `usesCleartextTraffic="true"`, `hardwareAccelerated="true"`
 * - Enforces `android:screenOrientation="sensorLandscape"` and full `configChanges` on `MainActivity`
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

  // 4. Patch <application ...> attributes for Android TV banner, hardware acceleration & streams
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
    ensureAppAttr('android:banner', '@drawable/tv_banner');
    ensureAppAttr('android:usesCleartextTraffic', 'true');
    ensureAppAttr('android:hardwareAccelerated', 'true');
    ensureAppAttr('android:extractNativeLibs', 'true');
    return `<application${nextAttrs}>`;
  });

  // 5. Patch <activity ... MainActivity ...> for landscape orientation & TV configChanges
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
      ensureActivityAttr('android:screenOrientation', 'sensorLandscape');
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

  if (!gradle.includes('signingConfigs')) {
    gradle = gradle.replace(
      /android\s*\{/,
      `android {\n    signingConfigs {\n        release {\n            storeFile file('release.keystore')\n            storePassword 'shashty123456'\n            keyAlias 'shashty'\n            keyPassword 'shashty123456'\n        }\n    }`
    );
  }

  if (!gradle.includes('signingConfig signingConfigs.release')) {
    gradle = gradle.replace(
      /buildTypes\s*\{[\s\S]*?release\s*\{/,
      (match) => `${match}\n            signingConfig signingConfigs.release`
    );
  }

  return gradle;
}

/**
 * Patches `MainActivity.java` for TV WebView autoplay, D-Pad initial focus, dark TV boot color,
 * and clean hardware Back button routing.
 */
export function patchMainActivityJava(rawJavaCode) {
  let javaCode = rawJavaCode;
  if (javaCode.includes('FLAG_KEEP_SCREEN_ON')) {
    return javaCode;
  }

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
            settings.setNeedInitialFocus(true);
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

  return javaCode;
}
