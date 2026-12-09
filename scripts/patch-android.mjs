import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.resolve('android/app/src/main/AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  const requiredPermissions = [
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '<uses-permission android:name="android.permission.FLASHLIGHT" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_CAMERA" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.flash" android:required="false" />',
  ];

  for (const perm of requiredPermissions) {
    if (!manifest.includes(perm)) {
      manifest = manifest.replace('</manifest>', `    ${perm}\n</manifest>`);
    }
  }

  if (!manifest.includes('android:launchMode=')) {
    manifest = manifest.replace(
      'android:exported="true"',
      'android:exported="true"\n            android:launchMode="singleTask"'
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Patched AndroidManifest.xml');
}

const rootBuildGradlePath = path.resolve('android/build.gradle');
if (fs.existsSync(rootBuildGradlePath)) {
  let gradle = fs.readFileSync(rootBuildGradlePath, 'utf8');
  const mirrorUrl = 'https://maven-central.storage-download.googleapis.com/maven2';
  if (!gradle.includes(mirrorUrl)) {
    gradle = gradle.replace(
      /mavenCentral\(\)/g,
      `maven { url "${mirrorUrl}" }\n        mavenCentral()`
    );
    fs.writeFileSync(rootBuildGradlePath, gradle, 'utf8');
    console.log('Patched android/build.gradle with Google Maven Central mirror');
  }
}

function findMainActivities(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findMainActivities(full));
    } else if (entry.name === 'MainActivity.java') {
      results.push(full);
    }
  }
  return results;
}

const javaActivities = findMainActivities(path.resolve('android/app/src/main/java'));
for (const activityPath of javaActivities) {
  let code = fs.readFileSync(activityPath, 'utf8');
  if (code.includes('setMediaPlaybackRequiresUserGesture')) continue;

  const methodHook = `
    @Override
    public void onStart() {
        super.onStart();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
        }
    }
`;

  const lastBrace = code.lastIndexOf('}');
  if (lastBrace !== -1) {
    code = `${code.slice(0, lastBrace)}${methodHook}\n}${code.slice(lastBrace + 1)}`;
    fs.writeFileSync(activityPath, code, 'utf8');
    console.log('Patched MainActivity.java for media autoplay bridge:', activityPath);
  }
}
