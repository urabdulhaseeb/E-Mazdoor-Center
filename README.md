# E Mazdoor Center

**E Mazdoor Center** is a mobile-first, voice-first Progressive Web App (PWA) connecting daily-wage workers in Pakistan (masons, painters, electricians, helpers/loaders, plumbers, carpenters, welders, and tile fixers) with contractors using five server-side AI agents.

---

## Architecture Overview

- **Frontend (React + Vite + Tailwind CSS + PWA)**
  - **Two Role Portals**: Worker (`Mazdoor hoon`) and Contractor (`Thekedar hoon`) with strict role route guards, persistent Firebase Auth sessions, Urdu-first RTL interface with instant English toggle, large accessible touch targets, and built-in Urdu/English text-to-speech playback.
  - **Live Job Marketplace**:
    - **Contractor Listing Wizard & Manager**: 5-step guided wizard (`What`, `When & Where`, `Pay + Market Hint`, `Standard/Urgent Priority`, `Details + Compressed Photos`) with `"Bol kar bharein"` voice autofill, live preview, draft saving, editing with applicant notifications, and per-listing Applicant triage connected directly to Negotiation.
    - **Worker Explore Feed & Details**: Real-time Firestore snapshot feed with floating `"N naye jobs"` pill (no scroll jump), `Mere liye` / `Naye` / `Urgent` / `Mehfooz` tabs, Urdu voice search, filter & sort bottom sheet, photo gallery, TTS read-aloud, and one-tap `"Dilchaspi hai"` interest expression.
    - **Messaging & Notifications**: Real-time per-listing conversations with voice dictation, read-aloud speaker buttons, large Urdu quick replies, automatic phone/link/wallet masking in early messages, opt-in `"Share my number"`, block/report safety tools, and an in-app Notification Center.
  - **Voice Pipeline**: Real-time bidirectional voice streaming via a server-proxied **Gemini Live API** WebSocket (`/api/live` using `gemini-3.8-live`, 16 kHz PCM input / 24 kHz PCM output), with automatic fallback to browser SpeechRecognition + SpeechSynthesis and tap/typed form inputs.
  - **Installable PWA**: Configured via `vite-plugin-pwa` with Web App Manifest, Workbox runtime caching, generated PNG icons, in-app install prompt, and offline status banner.
  - **Demo & Admin Tools**: 18 pre-seeded Karachi & Lahore worker profiles + 8 seeded marketplace listings, Split-Screen Negotiation & Live Marketplace Demo Mode, collapsible Agent Activity Log panel, Contractor Cost Saved summary, and a protected `/admin` moderation console with Flagged Accounts & Safety Reports / Listing Moderation.

- **Backend (Express + WebSocket + Google GenAI SDK)**
  - **Server-Only Secrets**: `GEMINI_API_KEY` stays strictly on the server and is never exposed to the browser.
  - **Orchestrator (`/server/orchestrator.ts`)**: Routes requests to the modular agents and records every action in `agentLogs`.
  - **Agents**:
    1. **Onboarding Agent** (`onboardingAgent.ts`): Guided Urdu voice interview with function calling, normalized skill taxonomy/synonym mapping, read-back confirmation, and voice corrections.
    2. **Job Intake & Listing Assistant Agent** (`jobIntakeAgent.ts`, `listingAssistantAgent.ts`): Extracts job details from spoken Urdu/English, resolves relative dates (`kal`, `parson`, weekdays), fills marketplace wizard drafts via voice, and supplies live Karachi/Lahore market pay hints & 48-hour urgency checks.
    3. **Matching Agent** (`matchingAgent.ts`): Deterministic 0–100 scoring engine (`shared/scoring.ts` & `shared/marketplace.ts` — proximity, rating, completion, experience, availability, and wage fit) powering both contractor candidate ranking and worker `"Mere liye"` recommendations.
    4. **Negotiation Agent** (`negotiationAgent.ts`): Shuttle negotiation enforcing strict privacy of `contractorMaxBudget` and `workerMinWage` on the server, midpoint locking in overlap or up to 3 counter rounds, meal/transport/start-time terms, idempotent atomic deal locking, and next-candidate recommendations on `no_deal`.
    5. **Trust Agent** (`trustAgent.ts`): Pre-publish listing scam/contact screening (auto-hiding high-risk listings), chat privacy masking & abuse flagging, voice-enabled 1–5 star ratings, rolling trust stats, neutral dispute mediation, and admin review queue.

---

## Local Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and fill in your server-side Gemini API key:
   ```bash
   cp .env.example .env
   ```
   Required variables:
   - `GEMINI_API_KEY` — Google Gemini API key (server-side only).
   - `APP_URL` — Public URL of the deployed app (defaults to `http://localhost:3000` locally).
   - `PORT` — Server port (defaults to `3000`).

3. **Enable Email/Password Authentication in Firebase Console (Required)**
   Worker (phone + 4–6 digit PIN) and Contractor (phone + 8+ character password) accounts use Firebase Email/Password authentication with synthetic phone-based identifiers (never shown to users).
   - Open your Firebase project in the [Firebase Console](https://console.firebase.google.com/).
   - Go to **Authentication -> Sign-in method**.
   - Click **Email/Password**, toggle **Enable** on, and click **Save**.
   - *(Google Sign-In is pre-enabled for the `/admin` moderation console.)*

4. **Run locally**
   ```bash
   npm run dev
   ```
   The Express server + Vite dev middleware runs at `http://localhost:3000`.

---

## Running Tests & Security Linting

- **Unit tests** (deterministic Matching Agent scoring + Firestore rules static checks):
  ```bash
  npm test
  ```
- **Firestore security rules lint**:
  ```bash
  npm run lint:rules
  ```
- **TypeScript check & production build**:
  ```bash
  npm run lint
  npm run build
  ```

---

## Deployment

### Option A: Google Cloud Run (Full-Stack Express + Built PWA)

1. Build the frontend bundle:
   ```bash
   npm run build
   ```
2. Deploy to Cloud Run from source (Cloud Run detects `package.json` `"start": "tsx server.ts"` and serves both `/api/*`, `/api/live` WebSockets, and the built `dist/` PWA on `PORT`):
   ```bash
   gcloud run deploy e-mazdoor-center \
     --source . \
     --region asia-south1 \
     --allow-unauthenticated \
     --set-env-vars "NODE_ENV=production" \
     --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest"
   ```
3. Add your Cloud Run domain to **Firebase Console -> Authentication -> Settings -> Authorized domains**.

### Option B: Deploying Firestore Security Rules & Firebase Hosting

1. Ensure the Firebase CLI is logged in and pointing to your project from `firebase-applet-config.json`.
2. Deploy Firestore security rules:
   ```bash
   firebase deploy --only firestore:rules
   ```
3. *(Optional)* If hosting the static frontend on Firebase Hosting with Cloud Run rewrites, point `/api/**` to your Cloud Run service in `firebase.json` and run `firebase deploy --only hosting`.

---

## Assumptions & Architecture Notes

- **Synthetic Phone Auth**: Workers sign in with phone (`+92...`) + 4–6 digit PIN mapped internally to `<digits>@worker.emazdoor.app` with a fixed server-safe password padding suffix; Contractors map to `<digits>@contractor.emazdoor.app`. Synthetic emails are never displayed in the UI.
- **Strict Private-Limit Isolation**: `workerProfiles/{uid}` is readable only by the worker (and admin) in Firestore, while public matching reads PII-free `workerDirectory/{uid}` (no `wageMin`, no phone). Negotiation ceilings (`contractorMaxBudget`) and floors (`workerMinWage`) live exclusively in the server-side store and are stripped from all opposite-party responses.
- **Notification Adapter**: Deal confirmations and negotiation updates currently deliver via in-app cards and Urdu/English TTS through the `NotificationDeliveryAdapter` interface in `server/store.ts`, designed so SMS/WhatsApp/IVR providers (e.g., Twilio or local Pakistani gateways) can be plugged in without changing agent logic.
- **Demo Data & Server State**: On Starter-tier Firebase setups where server-side Admin SDK Firestore writes are restricted, `privateLimits`, `agentLogs`, and the seeded 18-worker negotiation registry are managed in the server store alongside authenticated client Firestore collections, while `firebase-admin/auth` verifies every Firebase ID token on protected API routes.
