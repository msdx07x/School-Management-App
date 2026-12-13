# ScholarLedger — School Fee Management System

ScholarLedger is a production-grade, offline-first Progressive Web App (PWA) for real school fee operations, built with React, TypeScript, Tailwind CSS, IndexedDB (`idb`), jsPDF, Firebase Authentication, and Cloud Firestore.

## Key Capabilities
- **Per-Gmail Isolated School Workspaces**: Any verified Gmail user can sign in with Google and immediately manage their own strictly isolated `school_<uid>` cloud database.
- **Offline-First with Automatic Cloud Sync**: Works seamlessly even during school internet outages via IndexedDB + an idempotent mutation queue with version-based simultaneous-edit conflict resolution.
- **PC Mode & Phone Mode**: Instant switch between a full desktop sidebar workspace and a touch-first mobile layout with bottom navigation tabs.
- **Customizable Fee Receipts + Direct PDF Download**: Customize receipt headings, annual fee total, paid installments count, remaining annual balance, footer notes, and unlimited custom fields—available for direct single-receipt PDF download, 4-up A4 batch PDF download, and A4 browser printing.
- **Large-School Scaling**:
  - Unlimited session-scoped Firestore sync with paginated tables.
  - Atomic server-side receipt & admission numbering via Firestore transactions.
  - Multi-chunk unlimited cloud backups in `/backup_chunks` with SHA-256 verification before restore.
- **Immutable Financial Ledger**: Historical fee obligations are frozen when fee structures change; payments and receipts cannot be deleted or edited—only audited reversals/voids are allowed.

---

## Quick Web Deployment (1-Click Ready)

This project includes pre-configured deployment files for **Firebase Hosting**, **Vercel**, and **Netlify**.

### Important First Step (For Any Custom Domain)
After deploying to your live web URL (e.g. `https://fees.yourschool.in` or `*.web.app` / `*.vercel.app` / `*.netlify.app`):
1. Open **Firebase Console → Authentication → Settings → Authorized domains**.
2. Click **Add domain** and add your deployed domain so Google Sign-In works smoothly.

### Option A: Deploy to Firebase Hosting (Recommended)
```bash
npm install
npm run build
npm install -g firebase-tools
firebase login
firebase deploy
```
*(Uses the included `firebase.json` to deploy both `dist/` hosting and `firestore.rules`.)*

### Option B: Deploy to Vercel
1. Upload this project folder / GitHub repository to [vercel.com](https://vercel.com).
2. Vercel automatically detects `vercel.json` (`npm run build` → `dist/`) and publishes with HTTPS.

### Option C: Deploy to Netlify
1. Upload this project folder / GitHub repository to [netlify.com](https://netlify.com) (or drag-and-drop the `dist/` folder after `npm run build`).
2. Netlify automatically uses `netlify.toml` for SPA routing and PWA service worker caching.

---

## Android App & `.apk` Generation

Because ScholarLedger is a complete **PWA** (`manifest.webmanifest`, `192×192`, `512×512`, `maskable` icons, and offline Workbox service worker):

### 1. Instant Android Install (No APK Required)
Open your deployed HTTPS URL in **Google Chrome on Android** and tap **Install App** (or Chrome Menu `⋮` → **Install app**). It installs as a standalone full-screen Android app with offline support and Phone Mode.

### 2. Build a Shareable `.apk` File in 2 Minutes (No Android Studio Needed)
1. First deploy the app to a live HTTPS URL (Firebase Hosting, Vercel, Netlify, or AI Studio Publish).
2. Open [https://www.pwabuilder.com](https://www.pwabuilder.com) and enter your live HTTPS URL.
3. Click **Package for Stores → Android → Generate Package**.
4. Download the generated zip containing your signed `.apk` (and Play Store `.aab`) ready to install on any Android phone!

---

## Production Go-Live Checklist for Large Schools (2,000+ Students)
1. **Upgrade to Firebase Blaze (Pay-As-You-Go) Plan** in Firebase Console with a monthly budget alert (e.g., ₹500–₹1,000/month) to avoid free-tier daily read/write caps during peak fee days (1st–10th of each month).
2. **Deploy Security Rules**: `firebase deploy --only firestore:rules`.
3. **Install Desktop PWA** on school office PCs (Chrome/Edge → **Install App**) for instant offline access.
