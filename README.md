# RIDE LINK MVP V1.0

PWA-first touring communication application. Sprint 1 starter scaffold.

## Current scope
- Responsive React + TypeScript interface
- Three room concepts: Private, General, Officer
- One-room-at-a-time selection behavior in the UI prototype
- PWA manifest and service-worker integration through vite-plugin-pwa
- Initial audio settings placeholder

## Important status
This is a Sprint 1 interface/PWA foundation only. Voice transport, authentication, role enforcement, Bluetooth routing, background audio, and offline Wi-Fi audio are not implemented yet. Do not present the demo room selection as a live communication service.

## Requirements
- Node.js 20 LTS recommended
- npm

## Run locally
```bash
cd frontend
npm install
npm run dev
```

## Build
```bash
npm run build
```

For PWA installation testing, deploy the production build over HTTPS (localhost is also suitable for local development). Android users can use Chrome's install/Add to Home Screen flow. iPhone users should use Safari > Share > Add to Home Screen.

## Next sprint
Validate microphone permission, audio input/output selection, Bluetooth headset behavior, and foreground/background behavior separately on real Android Chrome and iOS Safari devices before implementing the voice rooms.

## Sprint 2 - Backend tahap awal
Backend FastAPI tersedia di folder `backend/`. Ikuti `backend/README.md` untuk membuat environment, mengatur kunci Admin, dan menjalankan API. Frontend belum dihubungkan ke API pada tahap ini; integrasi UI dilakukan setelah backend diuji.
