import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { flattenCssLayers, transformPackagedIndexHtml } from './tvCompat.mjs';
import {
  ANDROID_NETWORK_SECURITY_CONFIG_XML,
  patchAndroidAppBuildGradle,
  patchAndroidManifestXml,
  patchAndroidVariablesGradle,
  patchMainActivityJava,
} from './androidTvPatchers.mjs';

test('flattenCssLayers unwraps @layer blocks and strips @layer order statements', () => {
  const input =
    '@layer properties, theme, base, utilities;' +
    '@layer theme{:root{--a:1}}' +
    '@layer utilities{.flex{display:flex}@media (min-width:640px){.sm\\:p-4{padding:1rem}}}';
  const output = flattenCssLayers(input);
  assert.equal(output.includes('@layer'), false);
  assert.equal(output.includes(':root{--a:1}'), true);
  assert.equal(output.includes('.flex{display:flex}'), true);
  assert.equal(output.includes('@media (min-width:640px){.sm\\:p-4{padding:1rem}}'), true);
});

test('transformPackagedIndexHtml converts module scripts to classic defer scripts and injects polyfills', () => {
  const html = `<!doctype html><html><head>
    <script type="module" crossorigin src="./assets/index-abc.js"></script>
    <link rel="stylesheet" crossorigin href="./assets/index-abc.css">
  </head><body><div id="root"></div></body></html>`;

  const transformed = transformPackagedIndexHtml(html);
  assert.equal(transformed.includes('type="module"'), false);
  assert.equal(transformed.includes('<script type="module"'), false);
  assert.equal(transformed.includes('crossorigin href="./assets/'), false);
  assert.equal(transformed.includes('<script defer src="./assets/index-abc.js"></script>'), true);
  assert.equal(transformed.includes('Object.hasOwn'), true);
  assert.equal(transformed.includes('g.BigInt'), true);
  assert.equal(transformed.includes('Object.fromEntries'), true);
  assert.equal(transformed.includes('IntersectionObserver'), true);
  assert.equal(transformed.includes('showBootFallback'), true);
  assert.equal(transformed.includes('shashty-retry-btn'), true);
  assert.equal(transformed.includes('6500'), true);
});

test('patchAndroidManifestXml configures Android 9+ TV security config, Apache legacy lib, Leanback, banner, and optional features', () => {
  const sampleManifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-feature android:name="android.hardware.camera" android:required="true" />
    <uses-feature android:name="android.hardware.location.gps" />
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name">
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
    <uses-permission android:name="android.permission.INTERNET" />
</manifest>`;

  const patched = patchAndroidManifestXml(sampleManifest);
  assert.equal(patched.includes('<uses-feature android:name="android.hardware.touchscreen" android:required="false" />'), true);
  assert.equal(patched.includes('<uses-feature android:name="android.software.leanback" android:required="false" />'), true);
  assert.equal(patched.includes('<uses-feature android:name="android.hardware.ethernet" android:required="false" />'), true);
  assert.equal(patched.includes('<uses-feature android:name="android.hardware.camera" android:required="false" />'), true);
  assert.equal(patched.includes('<uses-feature android:name="android.hardware.location.gps" android:required="false" />'), true);
  assert.equal(patched.includes('<supports-screens'), true);
  assert.equal(patched.includes('android:supportsRtl="true"'), true);
  assert.equal(patched.includes('android:required="true"'), false);
  assert.equal(patched.includes('android:banner="@drawable/tv_banner"'), true);
  assert.equal(patched.includes('android:usesCleartextTraffic="true"'), true);
  assert.equal(patched.includes('android:networkSecurityConfig="@xml/network_security_config"'), true);
  assert.equal(patched.includes('android:largeHeap="true"'), true);
  assert.equal(patched.includes('android:enableOnBackInvokedCallback="false"'), true);
  assert.equal(patched.includes('android:name="org.apache.http.legacy" android:required="false"'), true);
  assert.equal(patched.includes('android:launchMode="singleTask"'), true);
  assert.equal(patched.includes('android:hardwareAccelerated="true"'), true);
  assert.equal(patched.includes('android:screenOrientation="landscape"'), true);
  assert.equal(patched.includes('<category android:name="android.intent.category.LEANBACK_LAUNCHER" />'), true);
  assert.equal(patched.includes('android.permission.WAKE_LOCK'), true);
  assert.equal(patched.includes('android.permission.ACCESS_NETWORK_STATE'), true);
  assert.equal(ANDROID_NETWORK_SECURITY_CONFIG_XML.includes('cleartextTrafficPermitted="true"'), true);
});

test('patchAndroidAppBuildGradle configures Universal ABIs, API 23 minSdk, legacy JNI packaging, and secret-driven persistent v1/v2/v3 signing', () => {
  const sampleVariables = `ext {\n    minSdkVersion = 24\n    compileSdkVersion = 35\n    targetSdkVersion = 35\n}`;
  const patchedVars = patchAndroidVariablesGradle(sampleVariables);
  assert.equal(patchedVars.includes('minSdkVersion = 23'), true);

  const sampleGradle = `android {\n    compileSdk rootProject.ext.compileSdkVersion\n    defaultConfig {\n        applicationId "com.shashty.tv"\n    }\n    buildTypes {\n        release {\n            minifyEnabled false\n        }\n    }\n}`;
  const patchedGradle = patchAndroidAppBuildGradle(sampleGradle);
  assert.equal(patchedGradle.includes('"armeabi-v7a"'), true);
  assert.equal(patchedGradle.includes('"arm64-v8a"'), true);
  assert.equal(patchedGradle.includes('"x86"'), true);
  assert.equal(patchedGradle.includes('"x86_64"'), true);
  assert.equal(patchedGradle.includes('useLegacyPackaging true'), true);
  assert.equal(patchedGradle.includes('enable false'), true);
  assert.equal(patchedGradle.includes('shashty123456'), false);
  assert.equal(patchedGradle.includes('ANDROID_KEYSTORE_PATH'), true);
  assert.equal(patchedGradle.includes('keystore.properties'), true);
  assert.equal(patchedGradle.includes('enableV2Signing true'), true);
  assert.equal(patchedGradle.includes('enableV3Signing true'), true);
  assert.equal(patchedGradle.includes('shashtyHasReleaseKey ? signingConfigs.release : signingConfigs.debug'), true);
});

test('patchMainActivityJava injects Android 9+ WebView settings without forced LAYER_TYPE_HARDWARE and wraps risky calls', () => {
  const sampleJava = `package com.shashty.tv;\nimport com.getcapacitor.BridgeActivity;\npublic class MainActivity extends BridgeActivity {}\n`;
  const patched = patchMainActivityJava(sampleJava);
  assert.equal(patched.includes('FLAG_KEEP_SCREEN_ON'), true);
  assert.equal(patched.includes('setMediaPlaybackRequiresUserGesture(false)'), true);
  assert.equal(patched.includes('setNeedInitialFocus(true)'), true);
  assert.equal(patched.includes('setSafeBrowsingEnabled(false)'), true);
  assert.equal(patched.includes('setAcceptThirdPartyCookies(webView, true)'), true);
  assert.equal(patched.includes('LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES'), true);
  assert.equal(patched.includes('webView.requestFocus()'), true);
  assert.equal(patched.includes('handleOnBackPressed()'), true);
  assert.equal(patched.includes('setLayerType(View.LAYER_TYPE_HARDWARE'), false);
  assert.equal(patched.includes('catch (Throwable ignored)'), true);
});

test('prepare-android-tv.mjs has no hardcoded release keystore passwords or broken file references', () => {
  const scriptSrc = fs.readFileSync(new URL('./prepare-android-tv.mjs', import.meta.url), 'utf8');
  assert.equal(scriptSrc.includes('Shashty2027'), false);
  assert.equal(scriptSrc.includes('release.keystore'), false);
});
