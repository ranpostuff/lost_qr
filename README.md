# ASTIG

Lost QR requests, Excel Converter and QR Maker in one static web app. Vanilla HTML/CSS/JS (ES modules), no build step.

## Run locally
ES modules and the service worker need http, not file://. From this folder:

    python3 -m http.server 8000

Open http://localhost:8000. Admin is at `#list` (http://localhost:8000/#list) and needs your Firebase admin login.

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

## School roster and batch sheets

In Admin → Student Database, choose **Import school roster folder** and select SECTIONS DATA STUDENTS SAKTO. ASTIG reads Excel files under ALS and GRADE 7 through GRADE 12, skipping loose files at the top level. Alternatively use **Select individual roster files** to choose all current workbooks together. Confirm the record count to replace the previous roster. Standard .xlsx and .xlsm sheets use LRN, First Name and Last Name headings, with Middle Name and Extension optional. Use Excel Converter for nonstandard teacher lists. Store LRNs as text in Excel to preserve leading zeroes.

Incoming requests automatically appear in the matching batch sheet using the annual roster. The private admin app computes rows from saved requests when online and catches up on opening. A unique match fills the row. For a red row, verify the student against school records, edit the name and LRN, and press **Confirm correction**. Download batch Excel preserves unresolved highlights. Parent contact fields remain available for manual entry.

Publish the included firestore.rules in Firebase Console under Firestore Database → Rules. It uses the configured school admin email. The signed-in admin app listens to privateRoster/current and matches incoming requests locally. Opening Admin also refreshes older pickup documents to the names-and-batches format.

QR Maker → **Add section session** creates a separate print list. Switch sessions using the selector. Each download contains only the selected session and uses its number and name in the filename. Sessions are stored in this browser tab and cleared on sign-out.
