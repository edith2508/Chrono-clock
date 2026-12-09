# How to Build Your Android APK & Connect Devices (No Coding Required)

## 1. Automated Android APK Build on GitHub
Your repository is pre-configured with **Capacitor Android** and a **GitHub Actions** workflow:
1. Push your repository to GitHub.
2. Open the **Actions** tab on GitHub and click **Build Android APK** (it triggers automatically on every push, or click **Run workflow**).
3. Download **`Clock-Android-APK`** from the finished run's **Artifacts** section, unzip, and install `app-debug.apk`.

## 2. How Relay Works (Web vs Android APK)
- **Website / Browser**: The built-in Relay **works automatically** with zero setup because your hosted server runs both the website and the encrypted `/ws` relay together.
- **Android APK on Phone/Tablet**: Because an installed APK runs locally on your phone (`https://localhost`), it needs to know which live server acts as the Relay (or use offline direct mode):
  1. **Option A — Use Hosted Cloud / Self-Hosted Relay (Recommended)**: Inside Security Hub → **Relay & Network**, paste your deployed server link (a free 1-click **`render.yaml`** Render blueprint is included in this project) and tap **Test Relay**.
  2. **Option B — Server-Free Hotspot P2P (Zero Relay Needed)**: Open Pairing → **Direct** on Monitor and **Zero-Server Direct Hotspot Handshake** on Camera to link two devices directly over Wi-Fi or phone hotspot with zero internet or relay server.
