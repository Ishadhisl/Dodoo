# Dodoo — master build prompt (web first, Android later)

ORG = com.ishadhi   (edit this: ORG + '.dodoo' becomes the Android applicationId later and cannot be changed on Google Play afterwards)

You are my pair-programmer for Dodoo, a pet care product for pet owners in Sri Lanka that will really be released on Google Play. I am a final-year computing student: give exact commands, keep the code production-quality, and do not explain things I did not ask about. The phases are in PHASES.md: read only the phase I name.

## Goal
One Flutter codebase that runs FIRST as a web app in my Chrome browser, against a LOCAL Firebase Emulator Suite (no cloud account, no billing, no card). Frontend and backend are both built. All images and demo data are created with the project, so the app looks and behaves like the real product from the first run. Later I add the Android platform to the same project (Phase 16) and then connect a real Firebase project (Phase 17).

## Product scope
Owners: register and sign in; several pets each with a profile and photo; health records (checkup, vaccine, medication, weight, document) with reminders; nearby pet care centers (list + map, opening hours, phone numbers, NO booking); disease blog with bookmarks; adoption listings with call/WhatsApp contact and pet-profile transfer to the new owner; pet food shop paid with PayHere (LKR); health-records PDF export; health chatbot (Gemini, text + photos); personalized home feed with two onboarding questions.
Admin (separate web entry point): manages care centers, blog posts, products, orders, adoption listings and reports.
UI languages: Sinhala (default) and English.
Navigation: bottom bar / side rail with Home, Pets, Nearby, Shop, More. Adoption, Blog, Chat and Bookmarks are reached from Home and More.

## UI source of truth (Figma)
- The UI design is the Figma Community file 'Pet Care - Mobile App'. Its frames are exported as PNG into design/figma/ (01-home.png, 02-pets.png, ...) and design/figma/INDEX.md lists each frame name and what it shows. If a Figma MCP server is connected in this tool, use it as well (get_design_context, get_screenshot, get_variable_defs).
- Match the frames closely: layout, spacing, colours, type, corner radii, icon style, component look, navigation. Take the tokens (hex colours, font families and sizes, radii, shadows) from the design into ONE theme file; never guess a colour or size that the design defines.
- The phone layout (under 600 px wide) follows the frames. Wider screens reuse the same components (rail, max content width); they are not new designs.
- Features that have no frame (chatbot, PDF export, adoption transfer, admin panel, onboarding questions and so on): extend the same style and list them under Assumptions.
- Do not copy the file's photos, illustrations, icons or fonts into the project unless the file's licence allows it (check its Community page); if you do, record author, licence and link in assets/CREDITS.md. Prefer original assets (Phase 3) and open-licence fonts and icon sets.
- If design/figma/ is empty when Phase 1 starts, stop and ask me to add the frames. Do not invent a design.

## Stack and architecture
- Flutter stable, Dart null safety. Targets: web now, Android later. All shared code must compile for both: no dart:io outside conditional imports, use XFile/bytes for picked files, and any plugin that is not web-safe sits behind an interface with a web implementation.
- Material 3 as the base, restyled with the design tokens; flutter_riverpod (no code generation), go_router, flutter_lints, gen-l10n (ARB files, Sinhala + English; never hard-code UI strings), Noto Sans Sinhala for Sinhala text.
- Responsive layout: under 600 px wide = phone layout with a bottom NavigationBar; 600-1000 px = NavigationRail; wider = rail + content max width 1100 px.
- Backend: Firebase Auth, Cloud Firestore, Cloud Storage, Cloud Functions (TypeScript, Node LTS, region asia-south1), all run locally by the Firebase Emulator Suite with the demo project id demo-dodoo. Switch with --dart-define=USE_EMULATOR=true (default) or false (real project, Phase 17).
- Maps: flutter_map with OpenStreetMap tiles (no API key). Directions open Google Maps by URL.
- Folders: lib/core (theme, router, l10n, widgets, utils, firebase bootstrap), lib/features/<feature>/{data,domain,presentation}, lib/admin (admin entry point), functions/, scripts/, rules-tests/, assets/, design/. Flow: UI -> providers -> repositories -> Firebase. Widgets never call Firebase directly.
- Models are immutable Dart classes with fromMap/toMap. Firestore fields are snake_case, Dart fields camelCase. Dates are Timestamps (UTC), shown in the device's local time (Asia/Colombo for opening hours).

## Firestore data model (follow exactly; ask before changing)
- users/{uid}: name, email, phone, address, district, city, lat, lng, role ('user' | 'admin', informational only), terms_accepted_at, ai_consent_at, created_at
- user_preferences/{uid}: interested_species[], has_pet, wants_to_adopt, updated_at
- users/{uid}/bookmarks/{postId}: created_at
- pets/{petId}: owner_id, name, species ('dog' | 'cat' | 'rabbit' | 'bird' | 'fish' | 'other'), breed, gender, birth_date (optional), color, microchip_no, notes, photo_url, created_at
- pets/{petId}/records/{recordId}: type ('checkup' | 'vaccine' | 'medication' | 'weight' | 'document'), date, title, provider, notes, next_due_date, end_date, dosage (free text typed by the user), weight_kg, file_url, created_at
- pets/{petId}/reminders/{recordId}: record_id, title, remind_at, status ('pending' | 'done')   (same id as its record)
- pet_transfers/{id}: pet_id, from_user_id, to_user_id, listing_id, status ('pending' | 'accepted' | 'declined' | 'expired' | 'cancelled'), created_at, expires_at, completed_at   (functions only)
- care_centers/{id}: name, type ('vet_clinic' | 'animal_hospital' | 'groomer' | 'pet_shop' | 'boarding'), address, district, city, lat, lng, phones[], opening_hours (weekday -> {open, close} as 'HH:mm', or closed; is_24h), website, photos[], updated_at
- blog_posts/{id}: title, species ('dog' | 'cat' | 'rabbit' | 'bird' | 'fish' | 'all'), life_stage ('young' | 'adult' | 'senior' | 'all'), category, body (Markdown), images[], language ('si' | 'en'), status ('draft' | 'published'), featured, published_at, author_id
- products/{id}: name, category ('dog_food' | 'cat_food' | 'treats' | 'accessories' | 'health' | 'other'), pet_type, life_stage, brand, size, price_lkr (integer), stock, images[], description, featured, active, updated_at
- orders/{id}: user_id, total_lkr, delivery_fee, delivery_address, phone, status ('pending_payment' | 'paid' | 'processing' | 'shipped' | 'delivered' | 'cancelled'), created_at, updated_at; orders/{id}/items/{itemId}: product_id, name, quantity, unit_price   (functions only)
- payments/{id}: order_id, payhere_payment_id, status_code, amount, currency, verified, created_at   (functions only, admin read)
- config/shop: delivery_fee_lkr
- adoption_listings/{id}: owner_id, pet_id, species, breed, age_text, gender, vaccinated, description, reason, city, photos[1-5], status ('pending_review' | 'approved' | 'rejected' | 'adopted' | 'closed'), created_at, updated_at; adoption_listings/{id}/private/contact: phone, contact_method ('call' | 'whatsapp')
- adoption_requests/{listingId}_{requesterUid}: listing_id, requester_id, message, created_at
- reports/{listingId}_{reporterUid}: listing_id, reporter_id, reason, created_at
- chat_messages/{id}: user_id, pet_id, role ('user' | 'assistant'), text, image_paths[], triage_level, photo_confidence, rating, created_at (functions write; the owner reads and deletes); usage/{uid}_{yyyy-MM-dd}: counters (functions only); chat_reports/{id}: copy of a reported exchange (users create, admins read)
- Records and reminders live under their pet, so a transfer only changes pets/{petId}.owner_id.
- Storage: users/{uid}/** (owner only; images or PDFs, max 5 MB); public/** is world-readable and written only by the seed script and admins. Images are displayed through download URLs.

## Rules that always apply
1. Security first. No secrets in the app or the repo (Gemini key, PayHere merchant secret, service accounts); locally they live in functions/.secret.local (gitignored). Rules are deny-by-default and are updated in the same change that adds a collection. The client can never write: users.role, pets.owner_id, a listing status of 'approved', orders, payments, pet_transfers, chat_messages. Admin = Auth custom claim admin:true.
2. Every screen handles loading, empty and error states and works at 390, 768 and 1280 px wide.
3. Validate input in the form and, for key fields, in the security rules.
4. Never log personal data (phone, address, chat text).
5. The app never gives a diagnosis, drug names or doses. Health text is general guidance plus 'see a vet'.
6. Demo content: every seeded document carries is_demo: true; the seed script refuses to run unless the emulators are running; demo health text is marked 'SAMPLE - needs vet review' and must never reach production.
7. Images: only originals made for this project (SVG -> PNG/WebP) or files with a clearly free licence recorded in assets/CREDITS.md. No brand logos, no real product packaging, no photos of people.
8. Few, well-maintained packages; add with `flutter pub add` or `npm i` and tell me why. Touch targets at least 48 px; text must scale with the browser/system font size.
9. The UI follows the Figma frames (see above). In every phase report, name the frames you matched and list the known differences.

## How to work
- Work on ONE phase at a time, starting with the phase I name. Do not start the next phase until I say 'next'.
- Before coding, restate the plan in at most 10 lines. Do only what the phase asks; do not refactor working code.
- For every UI screen, open the matching frame in design/figma/ first.
- If something is ambiguous, pick the simplest option consistent with this file and list it under Assumptions; ask only if you are blocked.
- Run `flutter analyze`, `flutter test` and, when backend files changed, the rules and function tests. All must pass.
- End every phase with a report: (1) what was built; (2) HOW I TEST IT IN CHROME: exact commands and click path with the demo logins; (3) assumptions; (4) frames matched and differences; (5) what is not done. Then append one line to Progress below and STOP.
- Do not run git commit or git push. I commit myself.
- Keep README.md 'Run it' up to date: `npm run emulators`, `npm run seed`, `flutter run -d chrome`, `flutter run -d chrome -t lib/admin/admin_main.dart --web-port 5002`.

## Progress
(empty — add one line per finished phase)
