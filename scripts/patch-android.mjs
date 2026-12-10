import fs from 'node:fs';
import path from 'node:path';

// 1. Lock Adaptive Android SDK Support Range (Android 7.0 API 24 -> Android 15/16/17+)
const variablesGradlePath = path.resolve('android/variables.gradle');
if (fs.existsSync(variablesGradlePath)) {
  let vars = fs.readFileSync(variablesGradlePath, 'utf8');
  vars = vars.replace(/minSdkVersion\s*=\s*\d+/g, 'minSdkVersion = 24');
  // Keep compileSdkVersion/targetSdkVersion at least 35 (supports Android 15/16 & forward-compat Android 17)
  vars = vars.replace(/compileSdkVersion\s*=\s*(\d+)/g, (_, v) =>
    `compileSdkVersion = ${Math.max(35, Number(v) || 35)}`
  );
  vars = vars.replace(/targetSdkVersion\s*=\s*(\d+)/g, (_, v) =>
    `targetSdkVersion = ${Math.max(35, Number(v) || 35)}`
  );
  fs.writeFileSync(variablesGradlePath, vars, 'utf8');
  console.log('Patched android/variables.gradle (minSdkVersion=24, compile/targetSdk>=35)');
}

// 1b. Patch android/app/build.gradle (Monotonic versionCode/versionName + Persistent Signing Config)
const appBuildGradlePath = path.resolve('android/app/build.gradle');
if (fs.existsSync(appBuildGradlePath)) {
  let appGradle = fs.readFileSync(appBuildGradlePath, 'utf8');
  const runNumber = Math.max(1, Number(process.env.GITHUB_RUN_NUMBER || 1));
  const versionCode = Math.max(2, Number(process.env.ANDROID_VERSION_CODE || 100 + runNumber));
  const versionName = String(process.env.ANDROID_VERSION_NAME || `1.0.${runNumber}`).replace(/"/g, '');

  appGradle = appGradle.replace(/versionCode\s+\d+/g, `versionCode ${versionCode}`);
  appGradle = appGradle.replace(/versionName\s+"[^"]*"/g, `versionName "${versionName}"`);

  if (!appGradle.includes('CHRONOCAM_KEYSTORE_PATH')) {
    const signingBlock = `
    def chronocamKsPath = System.getenv("CHRONOCAM_KEYSTORE_PATH")
    def hasChronocamKs = chronocamKsPath != null && !chronocamKsPath.trim().isEmpty()
    if (hasChronocamKs) {
        signingConfigs {
            release {
                storeFile file(chronocamKsPath)
                storePassword System.getenv("CHRONOCAM_KEYSTORE_PASSWORD") ?: ""
                keyAlias System.getenv("CHRONOCAM_KEY_ALIAS") ?: ""
                keyPassword System.getenv("CHRONOCAM_KEY_PASSWORD") ?: ""
            }
            debug {
                storeFile file(chronocamKsPath)
                storePassword System.getenv("CHRONOCAM_KEYSTORE_PASSWORD") ?: ""
                keyAlias System.getenv("CHRONOCAM_KEY_ALIAS") ?: ""
                keyPassword System.getenv("CHRONOCAM_KEY_PASSWORD") ?: ""
            }
        }
    }
    buildTypes {`;
    appGradle = appGradle.replace(/buildTypes\s*\{/, signingBlock.trimStart());
    appGradle = appGradle.replace(
      /(buildTypes\s*\{\s*release\s*\{)/,
      `$1\n            if (System.getenv("CHRONOCAM_KEYSTORE_PATH")) { signingConfig signingConfigs.release }`
    );
  }

  fs.writeFileSync(appBuildGradlePath, appGradle, 'utf8');
  console.log(`Patched android/app/build.gradle (versionCode=${versionCode}, versionName="${versionName}")`);
}

// 2. Patch AndroidManifest.xml Permissions & Hardware Features (Optional for tablets/Android 7-17)
const manifestPath = path.resolve('android/app/src/main/AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  const requiredPermissions = [
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '<uses-permission android:name="android.permission.FLASHLIGHT" />',
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '<uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_CAMERA" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />',
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.flash" android:required="false" />',
    '<uses-feature android:name="android.hardware.microphone" android:required="false" />',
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

  if (!manifest.includes('CameraGuardianService')) {
    const serviceDecl = `        <service
            android:name=".CameraGuardianService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="camera|microphone" />`;
    manifest = manifest.replace('</application>', `${serviceDecl}\n    </application>`);
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Patched AndroidManifest.xml with Android 7-17 permissions & CameraGuardianService');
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

function buildCameraGuardianServiceJava(pkgName) {
  return `package ${pkgName};

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.media.MediaRecorder;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Base64;
import android.util.Size;
import android.view.Surface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

public class CameraGuardianService extends Service {
    public static final String CHANNEL_ID = "chronocam_clock_guardian";
    public static final int NOTIF_ID = 7042;
    public static final String ACTION_START = "CHRONOCAM_GUARDIAN_START";
    public static final String ACTION_UPDATE = "CHRONOCAM_GUARDIAN_UPDATE";
    public static final String ACTION_STOP = "CHRONOCAM_GUARDIAN_STOP";
    public static final String ACTION_RELEASE_CAMERA = "CHRONOCAM_GUARDIAN_RELEASE_CAM";

    public static volatile boolean isRunning = false;
    public static volatile boolean isScreenOffActive = false;

    private static volatile String cfgLens = "environment";
    private static volatile boolean cfgMotionEnabled = true;
    private static volatile boolean cfgContinuousRecording = false;
    private static volatile String cfgSensitivity = "medium";
    private static volatile boolean cfgMicEnabled = false;
    private static volatile int cfgPostMotionSec = 30;
    private static volatile boolean cfgAllowScreenOff = true;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private HandlerThread camThread;
    private Handler camHandler;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private CameraDevice cameraDevice;
    private CameraCaptureSession captureSession;
    private ImageReader imageReader;
    private MediaRecorder mediaRecorder;
    private Surface recorderSurface;
    private Size activeVideoSize = new Size(640, 480);

    private boolean isNativeRecording = false;
    private long nativeRecStartedAt = 0L;
    private long lastMotionAt = 0L;
    private String currentVideoPath = null;
    private String currentThumbB64 = null;
    private String currentTrigger = "motion";
    private byte[] prevLuma = null;
    private long lastSampleAt = 0L;
    private boolean screenIsOff = false;

    private final Runnable postMotionChecker = new Runnable() {
        @Override
        public void run() {
            if (!isNativeRecording || cfgContinuousRecording) return;
            long elapsed = System.currentTimeMillis() - lastMotionAt;
            if (elapsed >= cfgPostMotionSec * 1000L) {
                stopNativeRecordingAndRestartScan();
            } else {
                mainHandler.postDelayed(this, 1000L);
            }
        }
    };

    private final BroadcastReceiver screenReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || intent.getAction() == null) return;
            if (Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) {
                screenIsOff = true;
                isScreenOffActive = cfgAllowScreenOff;
                ForegroundCameraPlugin.emitScreenState(true);
                if (cfgAllowScreenOff) {
                    mainHandler.removeCallbacks(startBgCamRunnable);
                    mainHandler.postDelayed(startBgCamRunnable, 420L);
                }
            } else if (Intent.ACTION_SCREEN_ON.equals(intent.getAction()) || Intent.ACTION_USER_PRESENT.equals(intent.getAction())) {
                screenIsOff = false;
                isScreenOffActive = false;
                mainHandler.removeCallbacks(startBgCamRunnable);
                closeNativeCameraPipeline();
                ForegroundCameraPlugin.emitScreenState(false);
            }
        }
    };

    private final Runnable startBgCamRunnable = new Runnable() {
        @Override
        public void run() {
            if (screenIsOff && cfgAllowScreenOff && isRunning) {
                openNativeCameraPipeline();
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ChronoCam::GuardianWakeLock");
            wakeLock.setReferenceCounted(false);
        }
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null) {
            int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wm.createWifiLock(mode, "ChronoCam::GuardianWifiLock");
            wifiLock.setReferenceCounted(false);
        }
        camThread = new HandlerThread("ChronoCamCamera2");
        camThread.start();
        camHandler = new Handler(camThread.getLooper());

        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        // System protected broadcasts work with RECEIVER_NOT_EXPORTED on Android 13-17 (API 33+)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(screenReceiver, filter);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            stopSelfSafely();
            return START_NOT_STICKY;
        }
        if (ACTION_RELEASE_CAMERA.equals(action)) {
            mainHandler.removeCallbacks(startBgCamRunnable);
            closeNativeCameraPipeline();
            return START_STICKY;
        }

        if (intent != null) {
            if (intent.hasExtra("lens")) cfgLens = intent.getStringExtra("lens");
            if (intent.hasExtra("motionEnabled")) cfgMotionEnabled = intent.getBooleanExtra("motionEnabled", true);
            if (intent.hasExtra("continuousRecording")) cfgContinuousRecording = intent.getBooleanExtra("continuousRecording", false);
            if (intent.hasExtra("sensitivity")) cfgSensitivity = intent.getStringExtra("sensitivity");
            if (intent.hasExtra("micEnabled")) cfgMicEnabled = intent.getBooleanExtra("micEnabled", false);
            if (intent.hasExtra("postMotionSec")) cfgPostMotionSec = Math.max(10, intent.getIntExtra("postMotionSec", 30));
            if (intent.hasExtra("allowScreenOffCapture")) cfgAllowScreenOff = intent.getBooleanExtra("allowScreenOffCapture", true);
        }

        if (ACTION_START.equals(action) || !isRunning) {
            boolean hasCamPerm = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
            // Android 14+ (API 34+) strictly requires CAMERA runtime permission BEFORE starting a camera-typed foreground service
            if (Build.VERSION.SDK_INT >= 34 && !hasCamPerm) {
                stopSelf();
                return START_NOT_STICKY;
            }
            String title = intent != null && intent.hasExtra("title") ? intent.getStringExtra("title") : "Bedside Clock Active";
            String body = intent != null && intent.hasExtra("body") ? intent.getStringExtra("body") : "Keeping background alarm & clock timing synchronized.";
            Notification notif = buildNotification(title, body);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    int fgsType = 0;
                    if (hasCamPerm) {
                        fgsType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
                    }
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        fgsType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                    }
                    if (fgsType != 0) {
                        startForeground(NOTIF_ID, notif, fgsType);
                    } else {
                        startForeground(NOTIF_ID, notif);
                    }
                } else {
                    startForeground(NOTIF_ID, notif);
                }
            } catch (Throwable ignored) {
                // Guard Android 12-17 ForegroundServiceStartNotAllowedException / SecurityException safely
                stopSelf();
                return START_NOT_STICKY;
            }
            if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
            if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
            isRunning = true;
        }
        return START_STICKY;
    }

    private void stopSelfSafely() {
        isRunning = false;
        isScreenOffActive = false;
        mainHandler.removeCallbacks(startBgCamRunnable);
        mainHandler.removeCallbacks(postMotionChecker);
        closeNativeCameraPipeline();
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Throwable ignored) {}
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Throwable ignored) {}
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Throwable ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        isRunning = false;
        isScreenOffActive = false;
        mainHandler.removeCallbacksAndMessages(null);
        closeNativeCameraPipeline();
        try {
            unregisterReceiver(screenReceiver);
        } catch (Throwable ignored) {}
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Throwable ignored) {}
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Throwable ignored) {}
        if (camThread != null) {
            camThread.quitSafely();
            camThread = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "Clock Timing Service",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setShowBadge(false);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification(String title, String body) {
        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pi = PendingIntent.getActivity(
            this,
            0,
            launchIntent != null ? launchIntent : new Intent(),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        return builder
            .setContentTitle(title)
            .setContentText(body)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setOngoing(true)
            .setContentIntent(pi)
            .build();
    }

    private String pickCameraId(CameraManager cm) throws Exception {
        int desired = "user".equals(cfgLens)
            ? CameraCharacteristics.LENS_FACING_FRONT
            : CameraCharacteristics.LENS_FACING_BACK;
        for (String id : cm.getCameraIdList()) {
            CameraCharacteristics cc = cm.getCameraCharacteristics(id);
            Integer facing = cc.get(CameraCharacteristics.LENS_FACING);
            if (facing != null && facing == desired) return id;
        }
        String[] all = cm.getCameraIdList();
        return all.length > 0 ? all[0] : null;
    }

    private Size pickClosestSize(Size[] candidates, int targetW, int targetH) {
        if (candidates == null || candidates.length == 0) {
            return new Size(targetW, targetH);
        }
        Size best = candidates[0];
        long bestDiff = Long.MAX_VALUE;
        long targetArea = (long) targetW * targetH;
        for (Size s : candidates) {
            if (s.getWidth() < 160 || s.getHeight() < 120) continue;
            long area = (long) s.getWidth() * s.getHeight();
            long diff = Math.abs(area - targetArea) + Math.abs(s.getWidth() - targetW) * 12L;
            if (diff < bestDiff) {
                bestDiff = diff;
                best = s;
            }
        }
        return best;
    }

    private void openNativeCameraPipeline() {
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) return;
        if (cameraDevice != null) return;
        try {
            CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
            if (cm == null) return;
            String camId = pickCameraId(cm);
            if (camId == null) return;

            CameraCharacteristics cc = cm.getCameraCharacteristics(camId);
            StreamConfigurationMap map = cc.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size scanSize = new Size(320, 240);
            activeVideoSize = new Size(640, 480);
            if (map != null) {
                scanSize = pickClosestSize(map.getOutputSizes(ImageFormat.YUV_420_888), 320, 240);
                activeVideoSize = pickClosestSize(map.getOutputSizes(MediaRecorder.class), 640, 480);
            }

            prevLuma = null;
            imageReader = ImageReader.newInstance(scanSize.getWidth(), scanSize.getHeight(), ImageFormat.YUV_420_888, 2);
            imageReader.setOnImageAvailableListener(reader -> {
                Image img = reader.acquireLatestImage();
                if (img == null) return;
                try {
                    long now = System.currentTimeMillis();
                    if (now - lastSampleAt >= 420L) {
                        lastSampleAt = now;
                        processYuvFrame(img);
                    }
                } finally {
                    img.close();
                }
            }, camHandler);

            cm.openCamera(camId, new CameraDevice.StateCallback() {
                @Override
                public void onOpened(CameraDevice camera) {
                    cameraDevice = camera;
                    if (cfgContinuousRecording) {
                        startNativeRecordingSession("continuous");
                    } else {
                        startScanSession();
                    }
                }

                @Override
                public void onDisconnected(CameraDevice camera) {
                    closeNativeCameraPipeline();
                }

                @Override
                public void onError(CameraDevice camera, int error) {
                    closeNativeCameraPipeline();
                }
            }, camHandler);
        } catch (Throwable ignored) {}
    }

    private void startScanSession() {
        if (cameraDevice == null || imageReader == null) return;
        try {
            closeSessionOnly();
            List<Surface> surfaces = new ArrayList<>();
            surfaces.add(imageReader.getSurface());
            CaptureRequest.Builder req = cameraDevice.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            req.addTarget(imageReader.getSurface());
            cameraDevice.createCaptureSession(surfaces, new CameraCaptureSession.StateCallback() {
                @Override
                public void onConfigured(CameraCaptureSession session) {
                    captureSession = session;
                    try {
                        session.setRepeatingRequest(req.build(), null, camHandler);
                    } catch (Throwable ignored) {}
                }
                @Override
                public void onConfigureFailed(CameraCaptureSession session) {}
            }, camHandler);
        } catch (Throwable ignored) {}
    }

    @SuppressWarnings("deprecation")
    private MediaRecorder createCompatMediaRecorder() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return new MediaRecorder(this);
        }
        return new MediaRecorder();
    }

    private void startNativeRecordingSession(String trigger) {
        if (cameraDevice == null || imageReader == null || isNativeRecording) return;
        try {
            closeSessionOnly();
            File dir = new File(getFilesDir(), "chronocam_bg_clips");
            if (!dir.exists()) dir.mkdirs();
            long ts = System.currentTimeMillis();
            File outFile = new File(dir, "bg_" + ts + ".mp4");
            currentVideoPath = outFile.getAbsolutePath();
            currentTrigger = trigger;

            MediaRecorder mr = createCompatMediaRecorder();
            boolean useAudio = cfgMicEnabled && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (useAudio) {
                mr.setAudioSource(MediaRecorder.AudioSource.MIC);
            }
            mr.setVideoSource(MediaRecorder.VideoSource.SURFACE);
            mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            mr.setOutputFile(currentVideoPath);
            mr.setVideoEncodingBitRate(1600000);
            mr.setVideoFrameRate(20);
            mr.setVideoSize(activeVideoSize.getWidth(), activeVideoSize.getHeight());
            mr.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
            if (useAudio) {
                mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
                mr.setAudioEncodingBitRate(96000);
                mr.setAudioSamplingRate(44100);
            }
            mr.prepare();
            mediaRecorder = mr;
            recorderSurface = mr.getSurface();

            List<Surface> surfaces = new ArrayList<>();
            surfaces.add(imageReader.getSurface());
            surfaces.add(recorderSurface);

            CaptureRequest.Builder req = cameraDevice.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
            req.addTarget(imageReader.getSurface());
            req.addTarget(recorderSurface);

            cameraDevice.createCaptureSession(surfaces, new CameraCaptureSession.StateCallback() {
                @Override
                public void onConfigured(CameraCaptureSession session) {
                    captureSession = session;
                    try {
                        session.setRepeatingRequest(req.build(), null, camHandler);
                        if (mediaRecorder != null) {
                            mediaRecorder.start();
                            isNativeRecording = true;
                            nativeRecStartedAt = System.currentTimeMillis();
                            lastMotionAt = nativeRecStartedAt;
                            mainHandler.removeCallbacks(postMotionChecker);
                            if (!cfgContinuousRecording) {
                                mainHandler.postDelayed(postMotionChecker, 1500L);
                            }
                        }
                    } catch (Throwable ignored) {
                        releaseRecorderSafely(false);
                    }
                }
                @Override
                public void onConfigureFailed(CameraCaptureSession session) {
                    releaseRecorderSafely(false);
                }
            }, camHandler);
        } catch (Throwable ignored) {
            releaseRecorderSafely(false);
        }
    }

    private void stopNativeRecordingAndRestartScan() {
        releaseRecorderSafely(true);
        if (cameraDevice != null && screenIsOff) {
            startScanSession();
        }
    }

    private void releaseRecorderSafely(boolean saveClipMeta) {
        mainHandler.removeCallbacks(postMotionChecker);
        boolean wasRec = isNativeRecording;
        isNativeRecording = false;
        if (mediaRecorder != null) {
            try {
                if (wasRec) mediaRecorder.stop();
            } catch (Throwable ignored) {}
            try {
                mediaRecorder.reset();
                mediaRecorder.release();
            } catch (Throwable ignored) {}
            mediaRecorder = null;
        }
        recorderSurface = null;
        if (saveClipMeta && currentVideoPath != null) {
            File f = new File(currentVideoPath);
            if (f.exists() && f.length() > 1024) {
                int dur = (int) Math.max(1L, (System.currentTimeMillis() - nativeRecStartedAt) / 1000L);
                appendClipMeta(currentVideoPath, currentTrigger, nativeRecStartedAt, dur, currentThumbB64);
            } else if (f.exists()) {
                f.delete();
            }
        }
        currentVideoPath = null;
        currentThumbB64 = null;
    }

    private void appendClipMeta(String path, String trigger, long ts, int durationSec, String thumb) {
        try {
            File metaFile = new File(getFilesDir(), "chronocam_bg_clips/index.json");
            JSONArray arr = new JSONArray();
            if (metaFile.exists()) {
                FileInputStream fis = new FileInputStream(metaFile);
                byte[] b = new byte[(int) metaFile.length()];
                int read = fis.read(b);
                fis.close();
                if (read > 0) arr = new JSONArray(new String(b, 0, read, "UTF-8"));
            }
            JSONObject obj = new JSONObject();
            obj.put("path", path);
            obj.put("trigger", trigger);
            obj.put("timestamp", ts);
            obj.put("durationSec", durationSec);
            if (thumb != null) obj.put("thumbnailDataUrl", thumb);
            arr.put(obj);
            FileOutputStream fos = new FileOutputStream(metaFile);
            fos.write(arr.toString().getBytes("UTF-8"));
            fos.close();
        } catch (Throwable ignored) {}
    }

    private void processYuvFrame(Image img) {
        if (!cfgMotionEnabled && !cfgContinuousRecording) return;
        Image.Plane[] planes = img.getPlanes();
        if (planes.length == 0) return;
        int w = img.getWidth();
        int h = img.getHeight();
        int rowStride = planes[0].getRowStride();
        ByteBuffer yBuf = planes[0].getBuffer();
        int cap = yBuf.remaining();
        int gridCols = 24;
        int gridRows = 18;
        int stepX = Math.max(1, w / gridCols);
        int stepY = Math.max(1, h / gridRows);
        byte[] sample = new byte[gridCols * gridRows];
        int p = 0;
        for (int row = 0; row < h && p < sample.length; row += stepY) {
            int rowStart = row * rowStride;
            for (int col = 0; col < w && p < sample.length; col += stepX) {
                int idx = rowStart + col;
                if (idx >= 0 && idx < cap) {
                    sample[p++] = yBuf.get(idx);
                }
            }
        }
        if (prevLuma == null || prevLuma.length != p) {
            prevLuma = new byte[p];
            System.arraycopy(sample, 0, prevLuma, 0, p);
            return;
        }
        int diffThresh = "high".equals(cfgSensitivity) ? 18 : "low".equals(cfgSensitivity) ? 38 : 26;
        int changed = 0;
        for (int i = 0; i < p; i++) {
            int a = sample[i] & 0xFF;
            int b = prevLuma[i] & 0xFF;
            if (Math.abs(a - b) > diffThresh) changed++;
            prevLuma[i] = sample[i];
        }
        double ratio = p > 0 ? (double) changed / p : 0.0;
        double triggerRatio = "high".equals(cfgSensitivity) ? 0.025 : "low".equals(cfgSensitivity) ? 0.08 : 0.045;
        if (ratio >= triggerRatio) {
            lastMotionAt = System.currentTimeMillis();
            if (currentThumbB64 == null) {
                currentThumbB64 = captureYuvThumbnail(img);
            }
            if (cfgMotionEnabled && !isNativeRecording) {
                mainHandler.post(() -> startNativeRecordingSession("motion"));
            }
        }
    }

    private String captureYuvThumbnail(Image img) {
        try {
            Image.Plane[] planes = img.getPlanes();
            if (planes.length < 3) return null;
            int w = img.getWidth();
            int h = img.getHeight();
            ByteBuffer yBuf = planes[0].getBuffer();
            ByteBuffer uBuf = planes[1].getBuffer();
            ByteBuffer vBuf = planes[2].getBuffer();

            int yRowStride = planes[0].getRowStride();
            int yPixelStride = planes[0].getPixelStride();
            int uRowStride = planes[1].getRowStride();
            int uPixelStride = planes[1].getPixelStride();
            int vRowStride = planes[2].getRowStride();
            int vPixelStride = planes[2].getPixelStride();

            byte[] nv21 = new byte[w * h + (w * h) / 2];
            int pos = 0;
            for (int r = 0; r < h; r++) {
                for (int c = 0; c < w; c++) {
                    nv21[pos++] = yBuf.get(r * yRowStride + c * yPixelStride);
                }
            }
            int chromaH = h / 2;
            int chromaW = w / 2;
            for (int r = 0; r < chromaH; r++) {
                for (int c = 0; c < chromaW; c++) {
                    nv21[pos++] = vBuf.get(r * vRowStride + c * vPixelStride);
                    nv21[pos++] = uBuf.get(r * uRowStride + c * uPixelStride);
                }
            }
            YuvImage yuv = new YuvImage(nv21, ImageFormat.NV21, w, h, null);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            yuv.compressToJpeg(new Rect(0, 0, w, h), 65, out);
            return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void closeSessionOnly() {
        if (captureSession != null) {
            try {
                captureSession.close();
            } catch (Throwable ignored) {}
            captureSession = null;
        }
    }

    private void closeNativeCameraPipeline() {
        releaseRecorderSafely(true);
        closeSessionOnly();
        if (cameraDevice != null) {
            try {
                cameraDevice.close();
            } catch (Throwable ignored) {}
            cameraDevice = null;
        }
        if (imageReader != null) {
            try {
                imageReader.close();
            } catch (Throwable ignored) {}
            imageReader = null;
        }
        prevLuma = null;
    }
}
`;
}

function buildForegroundCameraPluginJava(pkgName) {
  return `package ${pkgName};

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "ForegroundCamera")
public class ForegroundCameraPlugin extends Plugin {
    private static ForegroundCameraPlugin activeInstance;

    @Override
    public void load() {
        activeInstance = this;
    }

    public static void emitScreenState(boolean screenOff) {
        if (activeInstance == null) return;
        JSObject obj = new JSObject();
        obj.put("screenOff", screenOff);
        activeInstance.notifyListeners("screenStateChanged", obj);
    }

    private boolean isBatteryUnrestricted() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }

    private int getWebViewMajorVersion() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                PackageInfo info = WebView.getCurrentWebViewPackage();
                if (info != null && info.versionName != null) {
                    String[] parts = info.versionName.split("\\\\.");
                    if (parts.length > 0) return Integer.parseInt(parts[0]);
                }
            }
            String ua = WebSettings.getDefaultUserAgent(getContext());
            if (ua != null) {
                Matcher m = Pattern.compile("Chrome/(\\\\d+)").matcher(ua);
                if (m.find()) return Integer.parseInt(m.group(1));
            }
        } catch (Throwable ignored) {}
        return 0;
    }

    private boolean deviceHasTorch() {
        try {
            CameraManager cm = (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
            if (cm == null) return false;
            for (String id : cm.getCameraIdList()) {
                Boolean flash = cm.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                if (Boolean.TRUE.equals(flash)) return true;
            }
        } catch (Throwable ignored) {}
        return false;
    }

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        JSObject res = new JSObject();
        res.put("isNativeApk", true);
        res.put("supportsScreenOffCapture", true);
        res.put("batteryUnrestricted", isBatteryUnrestricted());
        res.put("hasTorch", deviceHasTorch());
        res.put("sdkInt", Build.VERSION.SDK_INT);
        res.put("androidRelease", Build.VERSION.RELEASE);
        res.put("webViewMajorVersion", getWebViewMajorVersion());
        try {
            PackageInfo pkgInfo = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            res.put("appVersionName", pkgInfo.versionName != null ? pkgInfo.versionName : "1.0");
            long vCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? pkgInfo.getLongVersionCode() : pkgInfo.versionCode;
            res.put("appVersionCode", vCode);
        } catch (Throwable ignored) {}
        call.resolve(res);
    }

    @PluginMethod
    public void requestBatteryExemption(PluginCall call) {
        boolean requested = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !isBatteryUnrestricted()) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                requested = true;
            } catch (Throwable ignored) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(fallback);
                    requested = true;
                } catch (Throwable ignored2) {}
            }
        }
        JSObject res = new JSObject();
        res.put("requested", requested);
        call.resolve(res);
    }

    @PluginMethod
    public void startService(PluginCall call) {
        Context ctx = getContext();
        boolean hasCamPerm = ctx.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        if (Build.VERSION.SDK_INT >= 34 && !hasCamPerm) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("reason", "missing_camera_permission");
            res.put("batteryUnrestricted", isBatteryUnrestricted());
            call.resolve(res);
            return;
        }

        Intent i = new Intent(ctx, CameraGuardianService.class);
        i.setAction(CameraGuardianService.ACTION_START);
        i.putExtra("title", call.getString("title", "Bedside Clock Active"));
        i.putExtra("body", call.getString("body", "Keeping background alarm & clock timing synchronized."));
        i.putExtra("lens", call.getString("lens", "environment"));
        i.putExtra("motionEnabled", call.getBoolean("motionEnabled", true));
        i.putExtra("continuousRecording", call.getBoolean("continuousRecording", false));
        i.putExtra("sensitivity", call.getString("sensitivity", "medium"));
        i.putExtra("micEnabled", call.getBoolean("micEnabled", false));
        i.putExtra("postMotionSec", call.getInt("postMotionSec", 30));
        i.putExtra("allowScreenOffCapture", call.getBoolean("allowScreenOffCapture", true));

        boolean started = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(i);
            } else {
                ctx.startService(i);
            }
            started = true;
        } catch (Throwable ignored) {
            started = false;
        }

        JSObject res = new JSObject();
        res.put("ok", started);
        res.put("batteryUnrestricted", isBatteryUnrestricted());
        call.resolve(res);
    }

    @PluginMethod
    public void updateConfig(PluginCall call) {
        Context ctx = getContext();
        Intent i = new Intent(ctx, CameraGuardianService.class);
        i.setAction(CameraGuardianService.ACTION_UPDATE);
        if (call.hasOption("lens")) i.putExtra("lens", call.getString("lens"));
        if (call.hasOption("motionEnabled")) i.putExtra("motionEnabled", call.getBoolean("motionEnabled"));
        if (call.hasOption("continuousRecording")) i.putExtra("continuousRecording", call.getBoolean("continuousRecording"));
        if (call.hasOption("sensitivity")) i.putExtra("sensitivity", call.getString("sensitivity"));
        if (call.hasOption("micEnabled")) i.putExtra("micEnabled", call.getBoolean("micEnabled"));
        if (call.hasOption("postMotionSec")) i.putExtra("postMotionSec", call.getInt("postMotionSec"));
        if (call.hasOption("allowScreenOffCapture")) i.putExtra("allowScreenOffCapture", call.getBoolean("allowScreenOffCapture"));
        try {
            ctx.startService(i);
        } catch (Throwable ignored) {}

        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void releaseNativeCamera(PluginCall call) {
        if (!CameraGuardianService.isRunning) {
            call.resolve();
            return;
        }
        Context ctx = getContext();
        Intent i = new Intent(ctx, CameraGuardianService.class);
        i.setAction(CameraGuardianService.ACTION_RELEASE_CAMERA);
        try {
            ctx.startService(i);
        } catch (Throwable ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void stopService(PluginCall call) {
        if (!CameraGuardianService.isRunning) {
            call.resolve();
            return;
        }
        Context ctx = getContext();
        Intent i = new Intent(ctx, CameraGuardianService.class);
        i.setAction(CameraGuardianService.ACTION_STOP);
        try {
            ctx.startService(i);
        } catch (Throwable ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void setTorch(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        boolean ok = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                CameraManager cm = (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
                if (cm != null) {
                    for (String id : cm.getCameraIdList()) {
                        Boolean hasFlash = cm.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                        Integer facing = cm.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING);
                        if (Boolean.TRUE.equals(hasFlash) && facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                            cm.setTorchMode(id, enabled);
                            ok = true;
                            break;
                        }
                    }
                }
            } catch (Throwable ignored) {}
        }
        JSObject res = new JSObject();
        res.put("ok", ok);
        call.resolve(res);
    }

    @PluginMethod
    public void drainBackgroundClips(PluginCall call) {
        JSArray out = new JSArray();
        try {
            File metaFile = new File(getContext().getFilesDir(), "chronocam_bg_clips/index.json");
            if (metaFile.exists()) {
                FileInputStream mFis = new FileInputStream(metaFile);
                byte[] mb = new byte[(int) metaFile.length()];
                int mr = mFis.read(mb);
                mFis.close();
                if (mr > 0) {
                    JSONArray arr = new JSONArray(new String(mb, 0, mr, "UTF-8"));
                    for (int idx = 0; idx < arr.length(); idx++) {
                        JSONObject item = arr.getJSONObject(idx);
                        String path = item.optString("path", "");
                        File f = new File(path);
                        if (!f.exists() || f.length() == 0) continue;
                        if (f.length() <= 18 * 1024 * 1024) {
                            byte[] vb = new byte[(int) f.length()];
                            FileInputStream vFis = new FileInputStream(f);
                            int total = 0;
                            while (total < vb.length) {
                                int n = vFis.read(vb, total, vb.length - total);
                                if (n <= 0) break;
                                total += n;
                            }
                            vFis.close();
                            JSObject clip = new JSObject();
                            clip.put("fileName", f.getName());
                            clip.put("mimeType", "video/mp4");
                            clip.put("timestamp", item.optLong("timestamp", System.currentTimeMillis()));
                            clip.put("durationSec", item.optInt("durationSec", 1));
                            clip.put("trigger", item.optString("trigger", "motion"));
                            clip.put("base64Data", Base64.encodeToString(vb, 0, total, Base64.NO_WRAP));
                            if (item.has("thumbnailDataUrl")) {
                                clip.put("thumbnailDataUrl", item.getString("thumbnailDataUrl"));
                            }
                            out.put(clip);
                        }
                        f.delete();
                    }
                }
                metaFile.delete();
            }
        } catch (Throwable ignored) {}
        JSObject res = new JSObject();
        res.put("clips", out);
        call.resolve(res);
    }

    @PluginMethod
    public void saveBackupFile(PluginCall call) {
        String fileName = call.getString("fileName", "chronocam-backup.json");
        String content = call.getString("content", "");
        if (fileName == null || fileName.trim().isEmpty()) fileName = "chronocam-backup.json";
        fileName = fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (content == null) content = "";

        JSObject res = new JSObject();
        try {
            byte[] bytes = content.getBytes("UTF-8");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                cv.put(MediaStore.Downloads.MIME_TYPE, "application/json");
                cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/ClockBackups");
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri != null) {
                    try (OutputStream os = resolver.openOutputStream(uri)) {
                        if (os != null) {
                            os.write(bytes);
                            os.flush();
                            res.put("ok", true);
                            res.put("location", "Downloads/ClockBackups/" + fileName);
                            call.resolve(res);
                            return;
                        }
                    }
                }
            }
            File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS);
            if (dir == null) dir = getContext().getFilesDir();
            if (!dir.exists()) dir.mkdirs();
            File outFile = new File(dir, fileName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }
            res.put("ok", true);
            res.put("location", outFile.getAbsolutePath());
        } catch (Throwable err) {
            res.put("ok", false);
            res.put("error", err.getMessage() != null ? err.getMessage() : "Write failed");
        }
        call.resolve(res);
    }
}
`;
}

const javaActivities = findMainActivities(path.resolve('android/app/src/main/java'));
for (const activityPath of javaActivities) {
  let code = fs.readFileSync(activityPath, 'utf8');
  const pkgMatch = code.match(/^\s*package\s+([a-zA-Z0-9_.]+)\s*;/m);
  const pkgName = pkgMatch ? pkgMatch[1] : 'com.chronocam.clock';
  const dir = path.dirname(activityPath);

  fs.writeFileSync(
    path.join(dir, 'CameraGuardianService.java'),
    buildCameraGuardianServiceJava(pkgName),
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'ForegroundCameraPlugin.java'),
    buildForegroundCameraPluginJava(pkgName),
    'utf8'
  );
  console.log('Generated Android 7-17 native CameraGuardianService.java & ForegroundCameraPlugin.java in', dir);

  if (!code.includes('import android.os.Bundle;')) {
    code = code.replace(
      /(package\s+[^\n;]+;\s*)/,
      '$1\nimport android.os.Bundle;\n'
    );
  }

  if (!code.includes('ForegroundCameraPlugin.class')) {
    if (code.includes('super.onCreate(savedInstanceState)')) {
      code = code.replace(
        'super.onCreate(savedInstanceState);',
        'registerPlugin(ForegroundCameraPlugin.class);\n        super.onCreate(savedInstanceState);'
      );
    } else {
      const onCreateMethod = `
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ForegroundCameraPlugin.class);
        super.onCreate(savedInstanceState);
    }
`;
      const lastBrace = code.lastIndexOf('}');
      if (lastBrace !== -1) {
        code = `${code.slice(0, lastBrace)}${onCreateMethod}\n}${code.slice(lastBrace + 1)}`;
      }
    }
  }

  if (!code.includes('setMediaPlaybackRequiresUserGesture')) {
    const onStartHook = `
    @Override
    public void onStart() {
        super.onStart();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
            this.bridge.getWebView().getSettings().setDomStorageEnabled(true);
            this.bridge.getWebView().getSettings().setDatabaseEnabled(true);
        }
    }
`;
    const lastBrace = code.lastIndexOf('}');
    if (lastBrace !== -1) {
      code = `${code.slice(0, lastBrace)}${onStartHook}\n}${code.slice(lastBrace + 1)}`;
    }
  }

  fs.writeFileSync(activityPath, code, 'utf8');
  console.log('Patched MainActivity.java with ForegroundCameraPlugin & WebView settings:', activityPath);
}
