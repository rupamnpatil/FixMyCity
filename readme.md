# FixMyCity — A Location-Based Civic Maintenance Platform

A full-stack civic reporting platform that lets citizens report municipal infrastructure issues (potholes, broken streetlights, sanitation problems, water leaks, and more) via a mobile app, and enables municipal authorities to track, filter, and resolve them through a real-time web dashboard.

![Status](https://img.shields.io/badge/status-active-brightgreen)
![License](https://img.shields.io/badge/license-MIT-blue)
![Node](https://img.shields.io/badge/node-%3E%3D20-339933)
![React Native](https://img.shields.io/badge/React%20Native-Expo-61DAFB)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248)

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Setup Instructions](#setup-instructions)
- [Running the Project](#running-the-project)
- [Demo Credentials](#demo-credentials)
- [API Reference](#api-reference)
- [Core Algorithms](#core-algorithms)
- [Testing](#testing)
- [Deployment](#deployment)
- [Future Scope](#future-scope)
- [Authors](#authors)
- [License](#license)

---

## Overview

Cities face a chronic gap between citizens noticing civic problems and municipal authorities resolving them. Complaint helplines are slow, social media posts get lost, and existing apps are fragmented by department.

**FixMyCity** closes this gap by combining:

- A **citizen mobile app** for reporting issues with location and photographic evidence
- A **municipal web dashboard** for authorities to see all incoming reports on a live map and update their status in real time
- A **Node.js backend** that auto-routes reports to the correct municipal zone using geospatial queries, detects duplicates within a 50-meter radius, and syncs updates over WebSockets

---

## Features

### Citizen Mobile App
- 🗺️ Interactive map with pin-drop reporting
- 📷 Photo evidence via camera or gallery
- 🎯 Auto-routing of reports to the correct municipal zone
- 🔁 Duplicate detection (upvotes an existing report if one exists nearby)
- 📊 Real-time status tracking with color-coded badges
- 📰 Community feed with recent and popular sorting
- 👍 Upvote system for community-reported issues
- 🏅 Gamification: points, badges, and leaderboard
- 📢 City-wide announcements from the municipality
- ☎️ Emergency contacts with one-tap dialing

### Admin Web Dashboard
- 🗺️ Live map with status-colored markers
- 📋 Filterable ticket queue with search
- 👆 One-click status updates (Assigned, In Progress, Resolved, Rejected)
- 🗑️ Delete invalid or duplicate reports
- 📢 Announcements management (create, delete)
- 🏆 Leaderboard with top-three podium
- 📈 Analytics: KPIs, category breakdown, weekly trends, resolution rate
- ⚡ Real-time updates via WebSocket (no page refresh needed)

### Backend
- 🔐 JWT authentication with bcrypt password hashing
- 🌍 Geospatial routing using MongoDB 2dsphere indexes
- 📍 Point-in-polygon auto-routing with `$geoIntersects`
- 🔄 Proximity-based duplicate detection with `$near`
- ⚡ Socket.io real-time bidirectional updates
- 🖼️ Cloudinary integration for scalable image storage
- 🎮 Gamification service with points and badge rules

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Mobile App | React Native, Expo, React Navigation, AsyncStorage, expo-location, expo-image-picker |
| Web Dashboard | React, Vite, React Router, Tailwind CSS |
| Maps | Leaflet, OpenStreetMap tiles, Photon geocoder |
| Backend | Node.js, Express, Socket.io, Multer, JWT, bcryptjs |
| Database | MongoDB Atlas (2dsphere indexes) |
| File Storage | Cloudinary |
| Real-time | Socket.io (WebSocket) |
| Deployment | Render (backend), Vercel (dashboard), Expo Go (mobile) |

---

## Architecture

```
┌─────────────────────┐         ┌──────────────────────┐
│   Citizen Mobile    │         │   Admin Dashboard    │
│  React Native+Expo  │         │   React + Vite       │
└──────────┬──────────┘         └──────────┬───────────┘
           │                               │
           │      REST + WebSocket         │
           └─────────────┬─────────────────┘
                         │
              ┌──────────▼──────────┐
              │   Express Backend    │
              │   Node.js + Socket.io│
              │  ┌────────────────┐  │
              │  │ Routing Service│  │
              │  │ Gamification   │  │
              │  └────────────────┘  │
              └────┬────────────┬────┘
                   │            │
         ┌─────────▼────┐   ┌───▼─────────┐
         │ MongoDB Atlas │   │ Cloudinary  │
         │ (2dsphere)    │   │ Image CDN   │
         └───────────────┘   └─────────────┘
```

---

## Project Structure

```
civic-platform/
├── backend/                          # Express API + Socket.io server
│   ├── src/
│   │   ├── config/                   # Database + Cloudinary config
│   │   ├── models/                   # Mongoose schemas
│   │   ├── controllers/              # Request handlers
│   │   ├── routes/                   # Express route definitions
│   │   ├── middleware/               # Auth, upload, error handling
│   │   ├── services/                 # Routing + gamification logic
│   │   ├── sockets/                  # Socket.io auth + rooms
│   │   └── utils/                    # Seed script
│   ├── .env.example
│   └── server.js
│
├── mobile/                           # React Native (Expo) citizen app
│   ├── src/
│   │   ├── api/                      # Axios client
│   │   ├── context/                  # Auth state
│   │   ├── hooks/                    # useSocket hook
│   │   ├── components/               # Leaflet WebView wrapper
│   │   ├── screens/                  # All screens
│   │   └── utils/                    # Theme + categories
│   ├── App.js
│   └── app.json
│
├── admin/                            # React web dashboard
│   ├── src/
│   │   ├── api/                      # Axios client
│   │   ├── context/                  # Auth state
│   │   ├── hooks/                    # useSocket hook
│   │   ├── components/               # Reusable UI
│   │   ├── pages/                    # Route pages
│   │   └── utils/                    # Design tokens + categories
│   ├── .env.example
│   └── vite.config.js
│
├── docs/                             # Screenshots, diagrams
│   ├── synopsis.pdf
│   └── screenshots/
│
├── .gitignore
└── README.md
```

---

## Prerequisites

Make sure you have these installed and set up before starting:

- **Node.js v20 or later** — [nodejs.org](https://nodejs.org)
- **Git** — [git-scm.com](https://git-scm.com/downloads)
- **A MongoDB Atlas account** — free tier at [mongodb.com/cloud/atlas](https://www.mongodb.com/cloud/atlas)
- **A Cloudinary account** — free tier at [cloudinary.com](https://cloudinary.com)
- **Expo Go app** on your phone (Android: Play Store, iOS: App Store)
- **VS Code** (or your preferred editor)

---

## Setup Instructions

### 1. Clone the Repository

```bash
git clone --branch codex/web-deploy https://github.com/rupamnpatil/FixMyCity.git
cd FixMyCity
```

### 2. Backend Setup

```bash
cd backend
npm install
```

Create a `.env` file by copying the example:

```bash
cp .env.example .env
```

Open `.env` and fill in your credentials:

```env
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb+srv://USERNAME:PASSWORD@cluster.mongodb.net/civic_platform
JWT_SECRET=<generate-a-unique-random-secret>
JWT_EXPIRES_IN=7d
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
CLIENT_URL=*
```

For a disposable development database on your machine, set `MONGO_URI` to its local address and set `SEED_ADMIN_PASSWORD`, `SEED_OFFICER_PASSWORD`, and `SEED_CITIZEN_PASSWORD` in `backend/.env`. Confirm the database name before running the seed command, which replaces existing records.

```bash
npm run seed -- --confirm
```

### 3. Mobile App Setup

```bash
cd ../mobile
npm install
```

Find your computer's local IP address:

- **Windows:** Open a terminal and run `ipconfig`. Look for **IPv4 Address**.
- **Mac/Linux:** Run `ifconfig` and look for **inet** under your active network.

Open `src/api/client.js` and set the `SERVER_URL` to your IP:

```javascript
export const SERVER_URL = 'http://192.168.1.2:5000';  // Replace with your IP
export const API_URL = `${SERVER_URL}/api`;
```

### 4. Admin Dashboard Setup

```bash
cd ../admin
npm install
```

Create a `.env` file:

```bash
cp .env.example .env
```

Edit `.env` with your IP:

```env
VITE_API_URL=http://192.168.1.2:5000/api
VITE_SOCKET_URL=http://192.168.1.2:5000
```

---

## Running the Project

### Website demo without a backend

From the `admin` directory, run `npm ci --workspaces=false` and `npm run dev:demo`. Open the localhost URL Vite prints and use the **Demo** menu to switch between Public, Verified Citizen, Ward Officer, and Super Admin. Demo records and uploads stay in the browser tab session. Use invented details and sample photos. Demo map tiles still require internet access.

Use `npm run build` for the production website and leave `VITE_DEMO_MODE` unset or set to `false`. Use `npm run build:demo` for a static demo build. `npm run test:e2e` runs the mobile-width demo workflow with Chrome installed locally.

Live address search uses the Find button by default. To enable suggestions as the user types, configure a compatible geocoder in `GEOCODER_BASE_URL` and set `GEOCODER_ALLOW_AUTOCOMPLETE=true` on the backend and `VITE_ADDRESS_AUTOCOMPLETE=true` on the web app. The public Nominatim API prohibits autocomplete. [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/)

You need **three terminals** running simultaneously.

### Terminal 1 — Backend

```bash
cd backend
npm run dev
```

Expected output:
```
✅ MongoDB connected
🚀 Server running on http://localhost:5000
```

### Terminal 2 — Mobile App

```bash
cd mobile
npx expo start
```

A QR code will appear. Scan it with:
- **Android:** The Expo Go app
- **iOS:** The Camera app

**Important:** Your phone and computer must be on the same Wi-Fi network.

### Terminal 3 — Admin Dashboard

```bash
cd admin
npm run dev
```

Expected output:
```
VITE ready in XXX ms
➜  Local:   http://localhost:3000/
```

Open **http://localhost:3000** in your browser.

---

## Seeded development accounts

The development seed script creates the accounts below using the passwords you set in `backend/.env`.

| Role | Email | Password |
|------|-------|----------|
| Admin | admin@civic.com | Set in `backend/.env` |
| Citizen | citizen@civic.com | Set in `backend/.env` |

You can also register a new citizen account directly from the mobile app.

---

## API Reference

All APIs are prefixed with `/api`. Protected routes require `Authorization: Bearer <token>`.

### Authentication

| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| POST | `/auth/register` | Public | Register a new citizen |
| POST | `/auth/login` | Public | Login and receive JWT |
| GET | `/auth/me` | JWT | Current user profile |

### Reports

| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| POST | `/reports` | JWT | Create a report (multipart with photo) |
| GET | `/reports/nearby` | JWT | Reports within a radius |
| GET | `/reports/feed` | JWT | Community feed (recent or popular) |
| GET | `/reports/my` | JWT | Current user's reports |
| GET | `/reports` | Admin | All reports with filters |
| GET | `/reports/:id` | JWT | Single report details |
| PATCH | `/reports/:id/status` | Admin | Update report status |
| DELETE | `/reports/:id` | Admin | Delete a report |
| POST | `/reports/:id/upvote` | JWT | Upvote a report |

### Users

| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/users/me/stats` | JWT | Points, badges, and stats |
| GET | `/users/leaderboard` | JWT | Top citizens by points |
| GET | `/users/:id` | JWT | Public user profile |

### Announcements

| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| POST | `/announcements` | Admin | Create announcement |
| GET | `/announcements` | JWT | List active announcements |
| DELETE | `/announcements/:id` | Admin | Delete announcement |

### Authorities

| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/authorities` | JWT | List municipal zones |
| GET | `/authorities/locate` | JWT | Find zone for a coordinate |
| POST | `/authorities` | Admin | Create a new zone |

---

## Core Algorithms

### 1. Geospatial Auto-Routing

Every municipal zone is stored as a GeoJSON polygon with a 2dsphere index. When a report comes in, the backend finds which zone contains its coordinates:

```javascript
const authority = await Authority.findOne({
  boundary: {
    $geoIntersects: {
      $geometry: { type: 'Point', coordinates: [lng, lat] }
    }
  }
});
```

### 2. Duplicate Detection

Before creating a new report, the backend checks for a similar report within 50 meters:

```javascript
const duplicate = await Report.findOne({
  category,
  status: { $in: ['submitted', 'assigned', 'in_progress'] },
  location: {
    $near: {
      $geometry: { type: 'Point', coordinates: [lng, lat] },
      $maxDistance: 15  // meters
    }
  }
});
```

If a match is found, the new submission is merged as an upvote instead of creating a duplicate ticket.

### 3. Real-Time Sync

Socket.io broadcasts events to targeted rooms:

```javascript
io.to(`user:${report.reporterId}`).emit('report:updated', report);
io.to('admins').emit('report:updated', report);
```

Events: `report:new`, `report:updated`, `report:deleted`, `announcement:new`.

---

## Testing

### Unit Tests (Postman)

Import the Postman collection from `docs/postman_collection.json` and run the requests in order. Test coverage:

| Category | Count | Pass Rate |
|----------|-------|-----------|
| Unit | 24 | 100% |
| Integration | 12 | 100% |
| User Acceptance | 8 | 100% |
| Non-Functional | 6 | 100% |

### Manual End-to-End Test

1. Log in as `citizen@civic.com` on the mobile app
2. Tap the map to drop a pin
3. Fill in the report form, attach a photo, submit
4. Open the admin dashboard at http://localhost:3000
5. Log in as `admin@civic.com`
6. The new report appears on the map and in the sidebar **in real time**
7. Click the report → change status to "In Progress"
8. Switch back to the mobile app → badge updates within 2 seconds

---

## Deployment

### Staging and Android release

1. Deploy `render.yaml` to Render from a reviewed Git branch. Set `MONGO_URI` to a staging Atlas database, configure Cloudinary and the email sender, and set `CLIENT_URL` to the exact staging web origin. Verify `/ready` returns HTTP 200 after MongoDB connects. Use separate credentials, storage, and data for production.
2. Import the repository into Vercel with `admin` as the project root and Vite as the framework. Set `VITE_API_URL` to the staging API origin plus `/api` and `VITE_SOCKET_URL` to the API origin. The website, citizen portal, and staff dashboard use `/`, `/app`, and `/admin` respectively. Test direct navigation to `/privacy` and `/support#account-deletion` and confirm the support email is monitored.
3. From `mobile`, sign in to the project's Expo account and use `eas init` to link the app if needed. In EAS, set `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_WEB_URL` separately for the `preview` and `production` environments. Use HTTPS origins without `/api`. Point preview to staging and production to the live services. These variables are embedded in the app and are public.
4. Use `eas build --platform android --profile development` with `npm run dev-client` for development. Use `eas build --platform android --profile preview` to install a standalone APK. On a real device, verify signup and OTP, photo/location permissions, report submission, staff resolution, citizen status updates, and account deletion against staging.

### Restrict previously uploaded report photos

After deploying the API that supports authenticated photos, run `npm run privacy:photos` from `backend` to count old public references in the configured database. Test `npm run privacy:photos -- --apply` on staging storage first. For production, confirm the database and Cloudinary account, then run the same command with production settings. It updates stored links and requests invalidation of old public links. Re-run the dry run to check for remaining references. The command lists a count for other storage providers whose links need separate review.

### Two-district web pilot

#### National municipal boundary catalog

Keep the full `SBM_ULBs.geojson` file from the [bharatlas urban local body layer](https://bharatlas.com/view/sbm_ulbs). The nationwide file is the input for the catalog command. The individual city files can be used through **Set city coverage** when an administrator has a verified boundary already.

From `backend`, check the nationwide file first. The first command checks it locally without connecting to MongoDB. Once `backend/.env` points to your staging database, the second command publishes the catalog there. The catalog is available immediately after a complete import. Publication does not activate city coverage or create administrator accounts.

```powershell
npm run catalog:municipal -- "C:\Users\ASUS\Downloads\SBM_ULBs (4).geojson"
npm run catalog:municipal -- "C:\Users\ASUS\Downloads\SBM_ULBs (4).geojson" --apply
```

1. **Super Admin** defines the area hierarchy, designates verified officials, and uses **Needs attention** to send unmatched reports to the appropriate city queue.
2. **Senior state officials** supervise reports, staff, districts, and local bodies in their assigned state.
3. **District Collectors** supervise their districts and can add local bodies. Select a local body and use **Find city boundary** to review and activate coverage for that city.
4. **Nagar Parishad heads** supervise their local body. They can appoint operations staff or assign officers to teams. Staff can update reports and resolve them using repair evidence.

The catalog skips records with missing identity fields, repeated source codes or unsupported geometry. Check places that are missing and verify boundaries with their local bodies. If a city is missing from the catalog, a national admin can upload a verified single-city GeoJSON. Use **Wards and teams → Test routing** to test pins inside, near the edge and outside any coverage you activate.

State and district queues include reports routed to their descendant cities and teams. Creating a staff account alone leaves earlier, unassigned reports in the national review queue. Confirming a city boundary through **Areas and staff** also matches earlier reports using their saved GPS pins. For a city whose boundary is already active, select the city and click **Match earlier reports**. Existing assignments and ambiguous locations stay as they are. A national admin can use **Link ward** to bring a legacy team's existing queue into the appropriate city hierarchy.

The Super Admin verifies and appoints senior state officials, district collectors, and Nagar Parishad heads through **Areas and staff → Appoint official**. To upgrade an existing area staff account, use **Designate as official** after checking the holder and work email. Existing area staff keep their complaint queues and operate as staff until designated. Use **Revoke official appointment** to return a verified official to an operations role and invalidate their session.

Verified officials manage staff and complaints within their own jurisdiction. Operations staff handle reports assigned to their area or team. To contact a reporter, a verified official or Super Admin opens the individual report, chooses a reason, and clicks **View contact details**. The access log records who opened the contact details, for which report, when, and why. Routine ticket responses leave contact details out.

**Remove staff** permanently removes the staff login and preserves complaint history. **Remove area** is available for empty areas after their routing settings and dependencies have been cleared. You can clear a saved city boundary or map location while keeping the city and its existing complaints.

For city-based routing, set `GEOCODER_BASE_URL` on the backend to a dedicated Nominatim-compatible service that provides `/search`, `/lookup`, and `/reverse`. In **Areas and staff**, select a city under its district, choose **Set city location**, and save the matching result. Use **Add staff** to appoint the city admin. A report can route to the city's queue from its GPS pin without a ward. Existing linked wards and saved city coverage take priority. A national admin can move an unassigned report from **Needs attention** to a city queue. Test pins at the city centre and near its edges because reverse geocoding uses the closest suitable mapped feature. [Nominatim reverse lookup](https://nominatim.org/release-docs/latest/api/Reverse/#how-it-works)

1. Run the isolated rehearsal from `backend` with a local MongoDB listener and set `FIXMYCITY_PILOT_MONGO_PORT` to that listener’s port. Run `npm run test:pilot`. It uses a new temporary database on `127.0.0.1`, sample photos, and simulated email and photo delivery.
2. On the staging website, sign in as the National Super Admin. In **Areas and staff**, add the approved states, districts, and local bodies. Appoint the staff responsible for each area. Use municipality-approved ward boundaries when creating or linking wards, then assign officers to each pilot department.
3. In **Wards and teams → Test routing**, check pins inside each ward, near its edge, and outside the pilot area. With an approved test citizen, submit a report, resolve it with repair proof, and verify that the citizen receives the update. Confirm district and ward staff cannot open or reassign the other district’s report. Use the staging services for these checks before any live rollout.
5. Confirm the Expo and Play Console organization owners and Android package ID before creating the store record. Run `eas build --platform android --profile production` to create the signed AAB and verify its target SDK in Play Console. Start with internal testing, then use closed testing if the account requires it. Before production, verify Data Safety disclosures, any municipal affiliation claims, report moderation, and the public account-deletion URL. Android background push requires separate Firebase credentials and device verification.

References: [Expo builds](https://docs.expo.dev/build/setup/), [EAS environments](https://docs.expo.dev/eas/environment-variables/), [Google Play account deletion](https://support.google.com/googleplay/android-developer/answer/13327111), [Google Play testing](https://support.google.com/googleplay/android-developer/answer/14151465).

### Backend on Render

1. Push the reviewed code to GitHub. Create a Render Blueprint from `render.yaml`, or create a Node Web Service with root directory `backend`, build command `npm ci --workspaces=false && npm test`, start command `npm start`, and health check path `/ready`.
2. Add `MONGO_URI`, `JWT_SECRET`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` under the service’s Environment settings. Set `NODE_ENV=production` and set `CLIENT_URL` to the exact Vercel or custom web origin. Update it after creating the frontend if you do not know that origin yet.
3. Deploy and open `/ready` on the API origin. Expect HTTP 200 with `{"ready":true}`. Keep API and database credentials in Render’s environment settings. [Render setup](https://render.com/docs/deploy-node-express-app) · [Environment variables](https://render.com/docs/configure-environment-variables)

### Website on Vercel

1. Import the same GitHub repository into Vercel. Set the root directory to `admin`, framework to **Vite**, build command to `npm run build`, and output directory to `dist`.
2. Set `VITE_API_URL` to the Render API origin with `/api` appended, `VITE_SOCKET_URL` to the origin itself, and `VITE_DEMO_MODE=false`. Deploy after saving the variables. [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)
3. Add the final web origin to Render’s `CLIENT_URL` and redeploy the backend if it changed. Check signup and verification at `/`, the citizen portal at `/app`, and staff sign-in via `/admin`.

### Real verification codes

Locally, put provider settings in `backend/.env`, restart the backend, and start the web app with `npm run dev` from `admin`. On Render, set the same provider variables under **Environment** and redeploy. The browser demo displays sample codes.

- **Email.** Verify a domain in Resend by adding the DNS records it provides. Set `RESEND_API_KEY` to a sending key and `EMAIL_FROM` to an address on that verified domain. The same settings send password reset emails. SMTP is also supported through the variables in `backend/.env.example`. [Resend domain setup](https://resend.com/docs/dashboard/domains/introduction)
- **Indian SMS.** Register your entity, sender header and OTP content template through DLT. Add the approved template in Fast2SMS DLT Manager and use a template with a single variable for the six-digit code. Set `FAST2SMS_API_KEY`, `FAST2SMS_DLT_SENDER_ID`, and `FAST2SMS_DLT_MESSAGE_ID` using Fast2SMS’s Message ID from the template card. Then set `ENABLE_SMS_OTP=true`. [Fast2SMS DLT setup](https://www.fast2sms.com/help/dlt-sms-api-guide/)
- Sign up with an inbox and Indian mobile number you control. Verify email on the signup screen. Request a text through **Verify by SMS** on that screen or in the citizen profile. Use the received codes to check delivery and verification.

### Mobile App

For a standalone build:

```bash
npm install -g eas-cli
eas login
eas build:configure
eas build --platform android --profile production
```

This produces an APK you can install on any Android device.

---

## Future Scope

- **Offline support** — Queue reports locally and sync when connectivity returns
- **Push notifications** — Firebase Cloud Messaging for status updates
- **Field worker role** — Assign tickets to specific workers who mark them resolved on-site
- **Multilingual support** — Kannada, Hindi, Tamil, and other regional languages
- **Hotspot heatmaps** — Visualize recurring problem areas for city planning
- **Cost tracking** — Attach cost estimates and budgets to tickets
- **Municipal ERP integration** — Sync with existing government systems

---

## Authors

- Rupam Nitin Patil — [GitHub](https://github.com/rupamnpatil)


---

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

It was built as an academic capstone project and is free to use, modify, and extend for educational purposes.

---

## Acknowledgments

- OpenStreetMap contributors for map tiles
- Photon (Komoot) for the free geocoding service
- MongoDB, Cloudinary, Render, and Vercel for their generous free tiers
- The React Native and Leaflet open-source communities
