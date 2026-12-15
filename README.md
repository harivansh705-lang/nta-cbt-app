# NTA CBT Portal — AIR 1 Edition (Android `.apk` & Windows `.exe`)

Authentic NTA Computer-Based Test (CBT) portal packaged as a standalone **Android `.apk`** and **Windows `.exe`** app with:
- **Authentic NTA Exam UI** + non-intrusive **★ Star**, **📝 In-Test Notes** (with quick tags), **🔁 SRS Toggle**, **NEET Pace Alerts**, **Tutor Mode**, and **Windows Keyboard Shortcuts** (`1-4`, `←/→`, `Enter`, `S`, `N`).
- **Folders & Offline Test Bank (IndexedDB)** + **Soft-Delete Trash Bin**.
- **Smart Reattempt Engine:** Reattempt *Wrong Only*, *Marked Only*, *Skipped Only*, *★ Starred Only*, or *Wrong + Skipped*.
- **Embedded NEET Spaced Repetition (SRS) Speed-Builder:** Auto-enrolls wrong (and optionally slow) questions + manual selection + daily stopwatch speed drills.
- **Same-Wi-Fi Direct Sync (Phone ↔ Laptop):** Built-in local server in the Windows `.exe`—zero cloud setup needed.
- **Google Drive Merge-Only Sync (Ready Anytime):** Automatically creates `NTA_CBT_Tests/Tests`, `Results`, and `Sync/master_sync.json`. Deleting on one device never wipes your cloud backup.
- **Gemini AI Integration:** 1-Tap *Copy for Gemini* (zero setup) + optional free Gemini API key for in-app explanations, 1-line shortcuts, and similar practice questions.

---

## Step 1: Build Both Android `.apk` & Windows `.exe` (~10 Minutes Total)

1. Create a free repository on [GitHub](https://github.com/new) (Private or Public).
2. Extract this ZIP and upload **everything inside `nta-cbt-air1/`** to your repo—including the hidden **`.github/workflows/build-apps.yml`** folder.
3. Click the **Actions** tab in GitHub and wait ~4–5 minutes while GitHub compiles both apps automatically.
4. Open the completed workflow run and download both artifacts:
   - **`NTA-CBT-AIR1-Android-APK`** → install `app-debug.apk` on your Android phone.
   - **`NTA-CBT-AIR1-Windows-EXE`** → install the Setup `.exe` or run the Portable `.exe` on Windows.

*(For future feature updates: just replace the updated file in `www/js/` on GitHub and GitHub Actions automatically rebuilds your new `.apk` and `.exe`!)*

---

## Step 2: Sync Your Phone & Laptop Over Same Wi-Fi (Zero Cloud Setup)

1. Connect your phone and laptop to the same Wi-Fi (or your phone's hotspot).
2. Open the **Windows `.exe`** → click **Sync & Settings** → note the **Laptop Address** (`http://192.168.x.x:47821`) and **6-Digit PIN**. *(Allow Windows Firewall on Private Network if prompted the first time.)*
3. Open the **Android `.apk`** → click **Sync & Settings** → enter the Laptop Address & PIN → tap **Sync Now Over Wi-Fi**. Both devices immediately merge all folders, tests, exam history, stars, notes, and SRS progress.

---

## Step 3: Optional Google Drive Auto-Backup (Whenever You Want Later)

1. Open [script.google.com](https://script.google.com) → **New project**.
2. Paste `google-drive-bridge/Code.gs` (or copy it inside the app under **Sync & Settings → Google Drive**).
3. Click **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone*) → copy the Web App URL.
4. Paste that URL into **Sync & Settings → Google Drive** on both your phone and laptop. Even if you uninstall or switch devices later, pasting that URL restores your entire history in one tap.
