# E Mazdoor Center

**E Mazdoor Center** is a mobile-first, voice-enabled Progressive Web App (PWA) connecting daily-wage workers across all of Pakistan (masons, painters, electricians, helpers/loaders, plumbers, carpenters, welders, tile fixers, plus user-entered custom trades) with contractors using specialized server-side AI agents.

---

## Architecture Overview

- **Frontend (React + Vite + Tailwind CSS + PWA)**
  - **Two Role Portals**: Worker (`Mazdoor hoon`) and Contractor (`Thekedar hoon`) with strict role route guards, persistent Firebase Auth sessions, Urdu-first RTL interface with instant English toggle, large accessible touch targets, and inline mic/speaker voice controls on every text field.
  - **Pakistan-Wide Cities & Custom Locations**: 109 cities grouped across all 7 provinces/regions (Punjab, Sindh, Khyber Pakhtunkhwa, Balochistan, Islamabad Capital Territory, Azad Jammu & Kashmir, and Gilgit-Baltistan) via a searchable bottom-sheet city picker with Urdu/English/Roman-Urdu matching, voice confirmation, custom city support (`customCity`), and worker travel scope (`home_only`, up to 3 extra cities, province-wide, or all Pakistan).
  - **Custom `"Other"` Skills**: Standard 8 core trades plus an `"Other"` chip on every skill picker with inline text/voice input (sanitized, deduplicated in `customSkills`, and normalized via Gemini).
  - **Privacy-First Full Address**: Optional multi-line site/home `address` with voice dictation, Gemini address tidying (`house`, `street`, `block`, `locality`, `landmark`), and `"Use current location"` rounded to ~100m. Full addresses and coordinates are isolated from public feeds (`ListingCard` and `workerDirectory` only expose `city` and optional `localityHint` until authorized).
  - **Live Job Marketplace**:
    - **Contractor Listing Wizard & Manager**: 5-step guided wizard (`What`, `When & Where`, `Pay + Market Hint`, `Standard/Urgent Priority`, `Details + Compressed Photos`) with inline voice fill, live preview, draft saving, editing with applicant notifications, direct contractor-to-worker messaging/proposals, and per-listing Applicant triage connected directly to Negotiation.
    - **Worker Explore Feed & Details**: Real-time Firestore snapshot feed with floating `"N naye jobs"` pill, `Mere liye` / `Naye` / `Urgent` / `Mehfooz` tabs, city/province/All-Pakistan filter & Urdu voice search, photo gallery, TTS read-aloud, and one-tap `"Dilchaspi hai"` interest expression.
    - **Messaging & Notifications**: Real-time per-listing conversations with Urdu voice dictation, read-aloud speaker buttons, quick replies, automatic phone/link/wallet masking in early messages, opt-in `"Share my number"`, block/report safety tools, and an in-app Notification Center.
  - **Installable PWA**: Configured via `vite-plugin-pwa` with Web App Manifest, Workbox runtime caching, PNG icons/favicon, in-app install prompt, and offline status banner.

- **Backend (Express + Google GenAI SDK)**
  - **Server-Only Secrets**: `GEMINI_API_KEY` stays strictly on the server and is never exposed to the browser.
  - **Orchestrator (`/server/orchestrator.ts`)**: Routes requests to modular agents and helpers (`POST /api/skills/normalize`, `POST /api/address/tidy`).
  - **Agents**:
    1. **Onboarding Agent** (`onboardingAgent.ts`): Extracts worker profile details across Pakistan, normalized skills, and travel radius from voice/text input.
    2. **Job Intake & Listing Assistant Agent** (`jobIntakeAgent.ts`, `listingAssistantAgent.ts`): Extracts job details across any Pakistani city, resolves relative dates (`kal`, `parson`, weekdays), fills wizard drafts, and provides market pay hints.
    3. **Matching Agent** (`matchingAgent.ts`): Deterministic 0–100 scoring engine (`shared/scoring.ts` & `shared/marketplace.ts` — city/province/travel-scope proximity, rating, completion, experience, availability, and wage fit) powering contractor candidate ranking and worker `"Mere liye"` recommendations.
    4. **Negotiation Agent** (`negotiationAgent.ts`): Shuttle negotiation enforcing strict privacy of `contractorMaxBudget` and `workerMinWage` on the server, midpoint locking in overlap or up to 3 counter rounds, meal/transport/start-time terms, and atomic deal locking.
    5. **Trust Agent** (`trustAgent.ts`): Pre-publish listing scam/contact screening (auto-hiding high-risk listings), chat privacy masking & abuse flagging, voice-enabled 1–5 star ratings, rolling trust stats, and neutral dispute mediation.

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

3. **Run locally**
   ```bash
   npm run dev
   ```
   The Express server + Vite dev middleware runs at `http://localhost:3000`.

---

## Running Tests & Security Linting

- **Unit tests** (deterministic Matching Agent scoring, nationwide city & custom skill logic, + Firestore rules static checks):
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

## Assumptions & Architecture Notes

- **Synthetic Phone Auth**: Workers sign in with phone (`+92...`) + 4–6 digit PIN mapped internally to `<digits>@worker.emazdoor.app`; Contractors map to `<digits>@contractor.emazdoor.app`, alongside Google Sign-In.
- **Strict Private-Limit & Address Isolation**: `workerProfiles/{uid}` (`wageMin`, `address`, `coords`) is owner-only; `workerDirectory/{uid}` never stores addresses, coordinates, phones, or wage floors. Contractor and job full addresses reside in `private/location` subcollections unless explicitly shared publicly. Negotiation ceilings (`contractorMaxBudget`) and floors (`workerMinWage`) live exclusively in the server store.
- **Notification Adapter**: Deal confirmations and updates deliver via in-app cards and Urdu/English TTS through the `NotificationDeliveryAdapter` interface in `server/store.ts`.
