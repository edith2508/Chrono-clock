# How to Build Your Android APK & Connect Devices (No Coding Required)

## 1. Automated Android APK Build on GitHub
Your repository is pre-configured with **Capacitor Android** and a **GitHub Actions** workflow:
1. Push your repository to GitHub.
2. Open the **Actions** tab on GitHub and click **Build Android APK** (it triggers automatically on every push, or click **Run workflow**).
3. Download **`Clock-Android-APK`** from the finished run's **Artifacts** section, unzip, and install the `.apk` file (`Clock-v1.0.x-release.apk` or `Clock-v1.0.x.apk`).

## 2. Safe In-Place APK Updates (Keep All Data Without Uninstalling)
Android refuses to overwrite an installed APK if a new build uses a different signing certificate or lower/unchanged version code. This workflow now prevents both problems:
- **Automatic Monotonic Versioning**: Every GitHub build increments `versionCode` and `versionName` automatically (`1.0.<run>`), so Android treats newer downloads as clean app upgrades.
- **Zero-Config Signing Key Persistence**: When no custom release secrets are set, GitHub Actions caches the same debug signing keystore (`~/.android/debug.keystore`) between pushes so updates install directly over the old APK without uninstalling.
- **Recommended 1-Time Permanent Keystore (Never Expires)**: Because GitHub deletes unused Actions caches after 7 days of zero pushes, run a 1-time permanent keystore setup so future updates keep installing in-place forever—even months later with no PC required:
  1. In GitHub, open **Actions → Build Android APK → Run workflow**.
  2. Check **`Optional 1-time setup: generate a 30-year release keystore artifact`** and click **Run workflow**.
  3. Download **`Clock-Keystore-Setup-ONCE`** from that run's artifacts.
  4. In your GitHub repo go to **Settings → Secrets and variables → Actions → New repository secret** and add the 4 secrets shown in `GITHUB_SECRETS_README.txt`:
     - `ANDROID_KEYSTORE_BASE64`
     - `ANDROID_KEYSTORE_PASSWORD`
     - `ANDROID_KEY_ALIAS`
     - `ANDROID_KEY_PASSWORD`
  5. Every push from that point forward builds an officially signed `Clock-v1.0.x-release.apk` that updates cleanly in-place forever.
- **Moving from an Old Un-Cached APK Right Now?**: If your phone currently has an older pre-update APK (built with an un-saved random key), open **Security Hub → Export** in the old app before uninstalling, install the new build once, then tap **Restore** in **Security Hub → Full App Backup & Restore** (compatible with both old `chronocam-keyring-v2` and new full backups including Vault clips). After this transition, future builds update cleanly over the old app with zero data loss.

## 3. How Relay Works (Web vs Android APK)
- **Website / Browser**: The built-in Relay **works automatically** with zero setup because your hosted server runs both the website and the encrypted `/ws` relay together.
- **Android APK on Phone/Tablet**: Because an installed APK runs locally on your phone (`https://localhost`), it needs to know which live server acts as the Relay (or use offline direct mode):
  1. **Option A — Use Hosted Cloud / Self-Hosted Relay (Recommended)**: Inside Security Hub → **Relay & Network**, paste your deployed server link (a free 1-click **`render.yaml`** Render blueprint is included in this project) and tap **Test Relay**.
  2. **Option B — Server-Free Hotspot P2P (Zero Relay Needed)**: Open Pairing → **Direct** on Monitor and **Zero-Server Direct Hotspot Handshake** on Camera to link two devices directly over Wi-Fi or phone hotspot with zero internet or relay server.
