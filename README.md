# ASTIG

Lost QR requests, Excel Converter and QR Maker in one static web app. Vanilla HTML/CSS/JS (ES modules), no build step.

## Run locally
ES modules and the service worker need http, not file://. From this folder:

    python3 -m http.server 8000

Open http://localhost:8000. Admin is at `#admin` (http://localhost:8000/#admin) and needs your Firebase admin login.

## Deploy (static hosting)
- **Firebase Hosting:** `firebase init hosting` (public directory = this folder, single-page app = No), then `firebase deploy`.
- **GitHub Pages:** push this folder to a repo, then Settings > Pages > deploy from branch (root).
After updating files, change `CACHE` in `sw.js` (for example `astig-v2`) so phones pick up the new version.

## Files
- `index.html`, `style.css`, `manifest.json`, `sw.js`, `astig.png`, `logo.png`, `icon-192.png`, `icon-512.png`, `tutorial.mp4`
- `js/firebase.js`: Firebase config and exports (config copied unchanged from lost_qr)
- `js/app.js`: top bar, routes, dark mode, public pages (Lost QR, Ready), sign-in, Admin menu, Requests
- `js/converter.js`: Excel Converter
- `js/qr-maker.js`: QR Maker

## Routes
`#` Lost QR, `#ready` Ready, `#list` Admin menu, `#list/requests`, `#list/converter`, `#list/qr`.

## Batch pickup

Public pickup entries show the student name and section grouped by batch. In Requests, mark an ID ready after printing. In Admin → Received, check the student's name when handing over the ID. Each check is saved on that request and removes the name from the public pickup list. Uncheck to return a ready ID to the list. Batch sheets remain available for manual entry and Excel export.

Publish the included firestore.rules in Firebase Console under Firestore Database → Rules.

QR Maker → **Add section session** creates a separate print list. Switch sessions using the selector. Each download contains only the selected session and uses its number and name in the filename. Sessions are stored in this browser tab and cleared on sign-out.
