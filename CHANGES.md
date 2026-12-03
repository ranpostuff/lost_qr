# What changed, and what could not be kept exactly

**Kept as is (code carried over from your files):** Firebase config and collections, request/batch/ready/sheet logic, repeat detection, offline outbox, Bisaya/Tagalog wording, converter logic (name splitting, warnings, review table, rename, ZIP, folder save), QR Maker detection, QR encoder, 5x7 A4 layout, print/SVG/PNG export.

**Changed or added**
1. `#list` is now the Admin menu. The old Requests screen moved to `#list/requests`.
2. New top bar (logo, dark mode toggle, Lost QR / Ready / Admin tabs). The logo on the public form and Ready pages is hidden because the top bar shows it. The Requests screen shows "← Admin" where its small logo used to be.
3. Look: neutral background, blue only on buttons, links, active tab, checkboxes, pills and focus rings. Dark mode is neutral grey. Exempt cards stay green.
4. Converter: new Section field, "Paste into QR Maker →" (per file and for all), "Copy as table" (per file and for all). Page title changed to "Excel Converter".
5. QR Maker: tutorial video is in a collapsed "Tutorial" section and no longer autoplays. The original page's side text and layout were replaced with the app styling. Students with missing or invalid LRNs appear under "Students needing attention".
6. JSZip loads from jsDelivr first (then cdnjs, unpkg) and is cached by the service worker after the first online use.
7. Added `manifest.json`, `sw.js` and square icons (`icon-192.png`, `icon-512.png`, made from logo.png) because the zip did not include them. `astig.png` is still the apple-touch-icon.

**Not preserved exactly**
- Modules: firebase/db is its own file, converter and QR Maker are their own files. Public pages, Requests and the shell stay together in `js/app.js` because they share state; splitting them would have meant rewriting working code.
- "QR codes already showing": QR Maker shows the detected student list and enables Print/SVG/PNG, as the original did. The QR images appear in the print view and exports, not on the page itself.
- Converter downloads and "Save to folder" need a normal browser tab (they do not work inside embedded previews).

**Tested** (browser, Firebase stubbed): public form and Ready, sign-in gate, Admin menu, all three sub-pages with "← Admin", converter on a sample class list, send to QR Maker (valid and needs-attention rows), 40 students giving 2 A4 print pages, QR codes decoding back to their LRN, dark mode, 390px width. Not tested: live Firebase reads/writes and a real phone install.
