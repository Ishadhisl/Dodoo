# Dodoo — සම්පූර්ණ test report

**දිනය:** 2026-12-02 · **Test කළ code:** අවසාන build එක (`npm run build`) · **ක්‍රමය:** වෙනම QA database එකක් + production server එකක්, headless Chrome එකෙන් හැම button එකම ඇත්තටම click කිරීම

## 1. සාරාංශය

| Test වර්ගය | ප්‍රතිඵලය |
| --- | --- |
| TypeScript (`tsc`) | ✅ errors 0 |
| ESLint | ✅ errors 0 (warnings 5 — සියල්ල `qa/api-qa-harness.mjs` පරණ test file එකේ) |
| Production build | ✅ සාර්ථකයි |
| `npm audit --omit=dev` | ✅ vulnerabilities 0 |
| API regression suite (`qa/regression.mjs`) | ✅ 62/62 |
| UI flow tests (browser) | ✅ 58/58 |
| Button sweep (landing page එකේ හැම control එකම click) | ✅ 59/60 OK, ⚠️ 1 (පහත 4.4 බලන්න) |
| Accessibility audit | ✅ සැබෑ ගැටලු 0 (decorative ලකුණු 15ක් contrast මිනුමේ ආවා, ඒවා අකුරු නෙවෙයි) |
| Gmail (සැබෑ) | ✅ login වෙලා email එක ඇත්තටම Gmail එකට ගියා |
| Gemini (සැබෑ) | ✅ API key එකෙන් සැබෑ උත්තරයක් ආවා (chatbot test G3) |

Test කරද්දී **bugs/ගැටලු 10ක්** හම්බුණා. ඒ ඔක්කොම හදලා, හදපු code එකෙන්ම නැවත සම්පූර්ණයෙන් test කළා (පහත 5 බලන්න).

## 2. Test පරිසරය

- **වෙනම QA database** (`dodoo_qa`) සහ `localhost:3100` හි production build එක. ඔයාගේ ඇත්ත database (`dodoo`), ඔයාගේ Gmail, සහ dev server (port 3000) එයට බලපෑවේ නැහැ. Test එක ඉවර වුණාම QA database එක මකා දැමුවා.
- QA server එකේ emails **Mailpit** (`localhost:8025`) එකට ගියා, ඒ නිසා sign-up/verify/reset/newsletter/inquiry emails ඇත්තටම ලැබෙනවද කියලා බලන්න ඒවා කියවුවා. (ඒකේ `qa-ui-…@example.test` නමින් test emails ඉතිරි වෙලා තියෙනවා, ඕනේ නම් Mailpit එකෙන් මකන්න.)
- **Browser:** ඔයාගේ Chrome එක headless විදිහට DevTools Protocol එකෙන් පාලනය කළා. හැම click එකක්, type කිරීමක්, keyboard (Tab/Escape) එකක්, location (GPS) එකක්, file upload එකක් ඇත්තටම browser එකෙන් කළා.
- **ඇත්ත services:** Gemini (ඔයාගේ key එකෙන්), Google Maps embed, OpenStreetMap tiles, Unsplash images සැබෑ internet එකෙන්.
- Test harness එකේ මගේම වැරැද්දක් නිසා (script එකේ tests කිහිපයක් අහම්බෙන් මැකුණා) අවසාන run එක දෙපාරක් කළා. මෙහි ප්‍රතිඵල අවසාන සම්පූර්ණ run එකේ (58 tests, 60 controls) ඒවා.

## 3. API regression suite — 62/62

| ID | මොකක්ද test කළේ | Pass | |
| --- | --- | --- | --- |
| D-03 | Health assistant urgent-symptom detection | 5/5 | ✅ |
| D-15 | Pet / sign-up validation | 3/3 | ✅ |
| D-21 | Pet update does not leak private fields | 1/1 | ✅ |
| D-05 | Archived/duplicate adoption listings | 2/2 | ✅ |
| D-02 | Adoption inquiry reaches the owner | 6/6 | ✅ |
| D-04 | Newsletter rate limit | 2/2 | ✅ |
| D-09 | Newsletter unsubscribe | 4/4 | ✅ |
| D-16 | Sessions end after password reset | 1/1 | ✅ |
| D-07 | Care-center search (postcode, distance, opening hours) | 3/3 | ✅ |
| D-14 | Security headers (CSP) | 1/1 | ✅ |
| D-19 | Site metadata (year, robots, sitemap, icons) | 4/4 | ✅ |
| D-20 | Server-rendered cards | 1/1 | ✅ |
| REQ-3 | Requirement 3 — adoption review by admin | 3/3 | ✅ |
| REQ-4 | Requirement 4 — health records and reminders | 8/8 | ✅ |
| REQ-7 | Requirement 7 — PDF health record | 2/2 | ✅ |
| REQ-6 | Requirement 6 — pet moves to the new owner | 5/5 | ✅ |
| REQ-10 | Requirement 10 — chatbot photos | 3/3 | ✅ |
| REQ-8 | Requirement 8 — chatbot safety rules | 1/1 | ✅ |
| REQ-9 | Requirement 9 — personalised feed | 2/2 | ✅ |
| REQ-2 | Requirement 2 — orders and PayHere | 5/5 | ✅ |

## 4. Browser (UI) tests

### 4.1 Flow tests — 58/58

| ID | Test | |
| --- | --- | --- |
| A1 | Page loads: title, one h1, landmarks, language | ✅ |
| A2 | Brand fonts (DM Sans, Manrope) load | ✅ |
| A3 | Server-rendered HTML has cards, brand 'Dodoo.' and current year | ✅ |
| A4 | Every image on the home page loads (lazy images included) | ✅ |
| A5 | No sideways scrolling (desktop) | ✅ |
| A6 | Skip-to-content link is the first Tab stop | ✅ |
| A7 | Background is light green with paw pattern | ✅ |
| B1 | Dialog: labelled, Escape still works after Tab, focus returns | ✅ |
| B2 | Dialog: Tab key stays trapped inside | ✅ |
| B3 | Dialog closes with the × button and by clicking outside | ✅ |
| Cvet | Search "vet" jumps to #care | ✅ |
| Cshop | Search "shop" jumps to #shop | ✅ |
| Carticle | Search "article" jumps to #articles | ✅ |
| Cadopt | Search "adopt" jumps to #adoption | ✅ |
| Csick | Search "sick" jumps to #health | ✅ |
| C-none | Search with no match says so (does not guess) | ✅ |
| D1 | Sign-in with wrong password shows an error and re-enables the button | ✅ |
| D2 | Sign-up: password shorter than 8 characters is blocked by the form | ✅ |
| D3 | 'Forgot your password' → reset email → reset page → new password works | ✅ |
| E1 | Cart: add the same product twice, quantity, total, remove | ✅ |
| E2 | Checkout while signed out asks you to sign in | ✅ |
| F1 | Care search by city (Colombo): map, cards, status, hours, directions link | ✅ |
| F2 | Care search by postcode (00700) finds the clinic | ✅ |
| F3 | Care search with no data (Kurunegala) shows the Google Map fallback | ✅ |
| F4 | Search box needs at least 2 characters (no empty request) | ✅ |
| F5 | 'Use my location' (Colombo GPS) shows nearest clinics with distance | ✅ |
| F6 | 'Use my location' (Kurunegala GPS) shows Google Map for your spot | ✅ |
| G1 | Chatbot: urgent English message → emergency alert (no AI) | ✅ |
| G2 | Chatbot: urgent Sinhala message → emergency alert | ✅ |
| G3 | Chatbot: normal question → Gemini answer | ✅ |
| G4 | Chatbot photos: valid PNG accepted, text file and 4 files rejected | ✅ |
| H1 | First visit shows a small 'Make Dodoo yours' card (not a popup) | ✅ |
| H2 | Personalise → choose pets/city → 'For you' shows picture cards | ✅ |
| H3 | 'Change my interests' reopens the questions; 'No thanks' hides the card | ✅ |
| I1 | Heart button toggles and is remembered after reload | ✅ |
| I2 | 'Ask about' while signed out asks you to sign in | ✅ |
| J1 | Newsletter: invalid email is blocked by the form | ✅ |
| J2 | Newsletter: sign up → email with confirm link → confirmed | ✅ |
| J3 | Newsletter: unsubscribe link in the email works | ✅ |
| K1 | Each article page opens, shows its cover image and loads all images | ✅ |
| K2 | Privacy and Terms pages, robots.txt, sitemap.xml, icons | ✅ |
| L1 | Mobile (390px): no sideways scroll, menu opens and closes | ✅ |
| M1 | Sign up three people by email verification (owner, adopter, admin) | ✅ |
| M2 | Sign in shows name; account dialog; sign out | ✅ |
| N1 | Add a pet from the form; it appears under 'Your favorite hello' | ✅ |
| N2 | Pet form rejects a future birth date (date picker limit) | ✅ |
| N3 | Pet profile: save vaccination, allergy and notes; reminders add / done / delete | ✅ |
| N4 | Pet profile: PDF download link returns a real PDF | ✅ |
| N5 | 'Find a new home' → submit listing for review | ✅ |
| N6 | Normal user cannot see the Admin button | ✅ |
| O1 | Admin: review queue → approve the listing → it appears in Adoption | ✅ |
| O2 | Admin: add a care center → found by city search | ✅ |
| O3 | Admin: write and publish an article with a cover image | ✅ |
| P1 | Adopter sends an inquiry from the Ask-about form | ✅ |
| P2 | Owner receives an email + notification and sees the inquiry | ✅ |
| P3 | Owner confirms adoption (2 taps) → pet moves to the adopter | ✅ |
| Q1 | Checkout: signed-in form → order created → handed to PayHere | ✅ |
| Q2 | My orders lists the pending order; sign out works | ✅ |

### 4.2 හැම button/link එකම click කළ sweep (landing page) — 60 controls

හැම control එකක්ම අලුත් page එකකින් click කරලා, ඒකෙන් dialog එකක් ඇරුණාද, toast එකක් ආවාද, section එකකට scroll වුණාද, page එක update වුණාද කියලා මැන්නා. Link ඒවායේ target එක තියෙනවද (HTTP 200 / section id) බැලුවා. `mailto:` links click නොකර format එක පමණක් බැලුවා.

| # | වර්ගය | Control එක | ක්ලික් කළාම වුණ දේ | |
| --- | --- | --- | --- | --- |
| 1 | a | Skip to content | scroll to #home | ✅ |
| 2 | a | Find your next little thing ↗ | scroll to #articles | ✅ |
| 3 | a | Dodoo. | scroll to #home | ✅ |
| 4 | a | Home | scroll to #home | ✅ |
| 5 | a | My pets | scroll to #pets | ✅ |
| 6 | a | Adoption | scroll to #adoption | ✅ |
| 7 | a | Care centers | scroll to #care | ✅ |
| 8 | a | Health assistant | scroll to #health | ✅ |
| 9 | a | Articles | scroll to #articles | ✅ |
| 10 | a | Shop | scroll to #shop | ✅ |
| 11 | button | ⌕ | dialog "What are you looking for?" | ✅ |
| 12 | button | ♙ My account | dialog "Let's make their day." | ✅ |
| 13 | button | ▱ 0 | dialog "Your little finds" | ✅ |
| 14 | a | Meet your Dodoo ↗ | scroll to #pets | ✅ |
| 15 | a | Find a new best friend ↗ | scroll to #adoption | ✅ |
| 16 | a | ♡ Add your pet ↗ | scroll to #pets | ✅ |
| 17 | a | ⌂ Find a new friend ↗ | scroll to #adoption | ✅ |
| 18 | a | ✳ Find great care ↗ | scroll to #care | ✅ |
| 19 | a | ✿ Shop the good stuff ↗ | scroll to #shop | ✅ |
| 20 | button | Personalise ↗ | dialog "Let’s make Dodoo yours" | ✅ |
| 21 | button | No thanks | NO VISIBLE EFFECT | ⚠️ |
| 22 | button | ＋ Add a pet | dialog "Let's make their day." | ✅ |
| 23 | a | Meet all our lovely pets ↗ | scroll to #adoption-grid | ✅ |
| 24 | button | ♡ | toast "Milo saved for later" | ✅ |
| 25 | button | ↗ | dialog "Let's make their day." | ✅ |
| 26 | button | ♡ | toast "Luna saved for later" | ✅ |
| 27 | button | ↗ | dialog "Let's make their day." | ✅ |
| 28 | button | ♡ | toast "Biscuit saved for later" | ✅ |
| 29 | button | ↗ | dialog "Let's make their day." | ✅ |
| 30 | button | ♡ | toast "Coco saved for later" | ✅ |
| 31 | button | ↗ | dialog "Let's make their day." | ✅ |
| 32 | button | Find care ↗ | dialog "Care around you" | ✅ |
| 33 | button | Use my location ↗ | dialog "Care around you" | ✅ |
| 34 | a | Ask Dodoo ↗ | scroll to #health | ✅ |
| 35 | button | Ask a question... ↑ | dialog "Ask Dodoo" | ✅ |
| 36 | a | All the good reads ↗ | scroll to #articles | ✅ |
| 37 | a | WELLBEING | opens /articles/qa-test-article-about-hydration-mx5njxw8 (HTTP 200) | ✅ |
| 38 | a | ↗ | opens /articles/qa-test-article-about-hydration-mx5njxw8 (HTTP 200) | ✅ |
| 39 | a | WELLBEING | opens /articles/sample-signs-dog-feels-best (HTTP 200) | ✅ |
| 40 | a | ↗ | opens /articles/sample-signs-dog-feels-best (HTTP 200) | ✅ |
| 41 | a | DISEASES | opens /articles/sample-tick-fever-basics (HTTP 200) | ✅ |
| 42 | a | ↗ | opens /articles/sample-tick-fever-basics (HTTP 200) | ✅ |
| 43 | a | Shop all the good stuff ↗ | scroll to #product-grid | ✅ |
| 44 | button | + | toast "A very cozy bed added to your bag" | ✅ |
| 45 | button | + | toast "Good dog, good treats added to your bag" | ✅ |
| 46 | button | + | toast "The everyday walk set added to your bag" | ✅ |
| 47 | button | Count me in ↗ | status "Check your inbox to confirm your subscription." | ✅ |
| 48 | a | Dodoo. | scroll to #home | ✅ |
| 49 | a | My pets | scroll to #pets | ✅ |
| 50 | a | Adoption | scroll to #adoption | ✅ |
| 51 | a | Care centers | scroll to #care | ✅ |
| 52 | a | Health assistant | scroll to #health | ✅ |
| 53 | a | Articles | scroll to #articles | ✅ |
| 54 | a | Shop | scroll to #shop | ✅ |
| 55 | a | Orders & returns | opens /terms#orders (HTTP 200) | ✅ |
| 56 | a | My account | scroll to #pets | ✅ |
| 57 | a | Contact us | external link (not clicked) | ✅ |
| 58 | a | Support | external link (not clicked) | ✅ |
| 59 | a | Privacy | opens /privacy (HTTP 200) | ✅ |
| 60 | a | Terms | opens /terms (HTTP 200) | ✅ |

### 4.3 Accessibility audit (automatic)

| Page | අකුරු මැනුව ගණන | 12px ට අඩු | Contrast අඩු | නමක් නැති button | Label නැති field | alt නැති image | Duplicate id | h1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Home (desktop) | 189 | 0 | 15 | 0 | 0 | 0 | 0 | 1 |
| Home (mobile 390px) | 175 | 0 | 15 | 0 | 0 | 0 | 0 | 1 |
| Article | 36 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| Privacy | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |

Home page එකේ "contrast අඩු" 15ම decorative ලකුණු (✳ ✿ ♥ ⓘ සහ brand එකේ තිත). සැබෑ අකුරු කිසිවක් WCAG AA (4.5:1) අසමත් නැහැ.

### 4.4 සටහන් — "NO EFFECT" සහ browser console

- **"No thanks" (sweep #21):** sweep එක තත්පර 1.1කට පස්සේ බලද්දී "For you" list එක තාම ඇදිලා නොතිබුණා. ඒකම flow test **H3** එකෙන් (තත්පර 8ක් බලාගෙන) පෙන්නුවා වැඩ කරනවා කියලා. ඒක timing ගැටලුවක්, bug එකක් නෙවෙයි.
- **Browser console errors:** ඔක්කොම හිතාමතා negative tests (වැරදි password → 401, කෙටි password → 400, නැති article → 404, දෙවැනි listing → 409, සාමාන්‍ය user admin API → 403). Checkout test (Q1) එකේ errors ආවේ PayHere ගේම sandbox page එකෙන්. **අපේ app එකේ අනපේක්ෂිත error එකක්වත් නැහැ.**

## 5. Test කරද්දී හොයාගත්ත bugs (හැම එකක්ම හදලා, නැවත test කළා)

| # | Bug | හේතුව / හදපු විදිහ |
| --- | --- | --- |
| 1 | Admin විසින් care center / article save කළාම "Cannot read properties of null (reading 'reset')" කියලා error එකක් පෙන්නුවා (data save වුණත්) | `await` එකකට පස්සේ `e.currentTarget` null. Form එක variable එකක තියාගත්තා |
| 2 | Admin modal එකේ form submit handlers ඇරුණේ review list එක load වුණාට පස්සේ | Handlers මුලින් register කරලා list එක පස්සේ load කරනවා |
| 3 | Tick fever (බල්ලන්) article එකේ cover image එකේ **බළලෙක්** | Image බලන්නේ නැතුව දාපු වැරදි image/alt. හැම image එකක්ම බලලා හරි ඒවා තෝරා, alt text ඇත්ත ඒවා කළා |
| 4 | Landing page care image එකේ alt "veterinarian examining a dog" (ඒත් එය බළලෙක්) | alt text නිවැරදි කළා |
| 5 | Article card වල photos වල මුහුණු කැපුණා | `object-position` මුහුණ ඉහළට; කැපුණු මුහුණක් තිබුණු photo එකක් මුළු මුහුණම ඇති photo එකකට මාරු කළා |
| 6 | Clinic card එකේ දුරකථන අංකයයි "Directions" link එකයි එකට ගැටී තිබුණා | CSS (`.care-list span{display:block}` නිසා) |
| 7 | Home page එකේ quick-links, care, articles, footer පෙට්ටි අළු/beige (ලා කොළ නෙවෙයි) | පාට ලා කොළ කළා |
| 8 | Newsletter එකේ වාක්‍යයේ contrast 4.34:1 (අවශ්‍ය 4.5) | අකුරු පාට තද කළා |
| 9 | Reset-password page එකේ brand "dodoo." (small letters) + emoji logo | "Dodoo." + 5-toe paw logo |
| 10 | Article page එකේ කුඩා "Keep reading" cards වලටත් 1400px image (2.3 MB) ඇද ගත්තා | ඕනේ ප්‍රමාණයට පමණක් ඉල්ලනවා (cover 1000px, card 600px) |

## 6. Test කළේ නැති / සීමා

| දේ | හේතුව |
| --- | --- |
| **සැබෑ PayHere payment එකක්** | PayHere merchant account (sandbox) නැහැ. Checkout flow එක order හදලා PayHere ගේ page එකට යවනවා, hash එකත් PayHere ගේ සූත්‍රයට ගැලපෙනවා, බොරු signed notifications හරියට handle වෙනවා (regression). ඒත් සැබෑ sandbox payment එකක් කළේ නැහැ. සටහන: Checkout test එකේදී **බොරු නමක්, address එකක්, දුරකථන අංකයක්** PayHere ගේ sandbox එකට (බොරු merchant id එකකින්) යැවුණා. |
| **වෙනත් browsers / සැබෑ දුරකථන** | Chrome (headless, desktop 1280px සහ phone-sized 390px) විතරයි. Safari, Firefox, සැබෑ phone, screen reader (NVDA/VoiceOver) test කළේ නැහැ. |
| **Lighthouse / load test / වේගය** | Lighthouse එකක් හෝ බර load test එකක් run කළේ නැහැ. |
| **Gemini photo analysis** | Photo upload validation (වැරදි file, 4 files) test කළා; photo එක Gemini ගේ ඇත්ත විශ්ලේෂණයට යවා ඒ උත්තරයේ ගුණාත්මකභාවය පරීක්ෂා කළේ නැහැ. |
| **Reminder emails වේලාවට යෑම** | `/api/cron/reminders` endpoint එක test කළා. පැයෙන් පැයට call කරන scheduler එක තාම ඔයාගේ පැත්තෙන් set කරලා නැහැ. |
| **සැබෑ host එකේ දේවල්** | HTTPS, HSTS, proxy IP header (`TRUSTED_IP_HEADER`) සහ sign-in rate limit එක fake `X-Forwarded-For` වලින් මග හැරීම (කලින් D-06) සැබෑ host එකක් නැතිව පරීක්ෂා කරන්න බැහැ. |
| **Email link එක (localhost)** | Confirm/reset/verify email වල link වල `http://localhost:3000` තියෙනවා. ඒවා ඔයාගේ computer එකේ, server run වෙද්දී විතරක් වැඩ කරනවා. දුරකථනයෙන් ඇරියොත් "site can't be reached". Deploy කරද්දී `APP_URL` ඇත්ත address එකට මාරු කරන්න ඕනේ. |
| **Data** | Clinics 5ක් **බොරු sample ඒවා** ("(sample)" නමේ තියෙනවා). සැබෑ clinics Admin panel එකෙන් එකතු කරන්න. Articles පශු වෛද්‍යවරයෙක් review කරලා නැහැ; Privacy/Terms draft. |
| **PDF එකේ සිංහල** | PDF එකේ සිංහල අකුරු "?" ලෙස පෙනෙනවා (Sinhala font එකක් embed කරලා නැහැ). |

## 7. නැවත run කරන්න

```bash
# API regression (throw-away database එකක් ඕනේ, නමේ "qa" හෝ "test" තියෙන්න ඕනේ)
BASE=http://localhost:3100 DATABASE_URL=postgresql://.../dodoo_qa CRON_SECRET=... PAYHERE_MERCHANT_SECRET=... node qa/regression.mjs
```
Browser tests: `qa/ui-test.mjs` (flows | sweep) සහ `qa/a11y-audit.mjs`. ඒවාට Node 20+ (`--experimental-websocket`), ඔයාගේ Chrome, Mailpit (localhost:8025) සහ localhost:3100 හි QA server එකක් ඕනේ. උදා: `node --experimental-websocket qa/ui-test.mjs <output-folder> flows`.

## 8. පසු එකතුව (එදිනම) — Bug 11: verify නොකළ account එකට email නොයෑම

| | |
| --- | --- |
| **ගැටලුව** | දැනටමත් ලියාපදිංචි (නමුත් verify නොකළ) email එකකින් ආයෙත් sign-up කළාම "Check your email" කියලා පෙන්නුවත් **email එකක් යැවුණේ නැහැ**. (Better Auth හිතාමතාම එහෙමයි: account තියෙනවද කියලා අනුන්ට හෙළි නොවෙන්න.) පරිශීලකයාට ඉන්න ක්‍රමයක් තිබුණේ නැහැ. |
| **හදපු විදිහ** | `lib/auth.ts`: `emailVerification.sendOnSignIn: true`. Verify නොකළ account එකකට **password හරි** නම් sign-in කළාම අලුත් verification link එකක් යනවා (වැරදි password එකට කිසිවක් යන්නේ නැහැ, ඒ නිසා account තියෙනවද කියලා හොරෙන් බලන්න බැහැ). UI එකේ "Your email isn’t verified yet. We just sent a new verification link…" පණිවිඩයත්, sign-up "Check your email" කොටසේ "දැනටමත් sign up කළා නම් sign in කරන්න" උපදෙසත් එකතු කළා. |
| **තහවුරු කිරීම** | QA එකේ: sign-up → email 1; එකම email එකෙන් ආයෙත් sign-up → තවමත් 1; sign-in (verify නැතිව) → 403 + email 2; වැරදි password → 401, email තවමත් 2. UI test **D4** pass. |

## 12. 2026-12-04: pets, adoption, payment-to-delivery, HTTPS

| Suite | Result |
|---|---|
| `pets-adoption.mjs` (new) | 95/95 |
| `payments.mjs` (new) | 56/56 |
| `ui-test.mjs pa` (new, 390 and 1280 px) | 18/18 |
| `regression.mjs` (updated) | 168/168 |
| `ui-test.mjs flows` | 64/65 (G3 needs a Gemini key that the QA server intentionally does not have) |
| `ui-test.mjs sweep` | 80 controls, 0 browser problems |
| `a11y-audit.mjs` | 4 pages, 0 problems |
| `https-production.mjs` | 5/5 |
| `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |

Old tests changed because the behaviour changed: the petId-based `POST /api/adoption` and the "Find a new home" button (regression D-05, REQ-3, REQ-6; UI N2, N5, O1, P3, Q2), plus data set-up that no longer comes from a seeded database. Not tested: the `s3` storage driver, a real PayHere sandbox payment (PayHere cannot reach this computer), the production HTTPS setup on a real domain.

## 13. 2026-12-03: stock after payment, free delivery, admin dashboard

| Suite | Result |
|---|---|
| `payments.mjs` (extended) | 68/68 |
| `admin-dashboard.mjs` (new) | 43/43 |
| `pets-adoption.mjs` | 95/95 |
| `regression.mjs` (updated) | 168/168 |
| `ui-test.mjs pa` (PA + new PB flows) | 27/28 on one database; the failure is a PA name collision from re-running on the same database (see qa/README.md) |
| `ui-test.mjs flows` | 63/65 (G3 needs a Gemini key; A4 Unsplash photos did not load in headless Chrome here) |
| `ui-test.mjs sweep` | 80 controls, 0 browser problems |
| `a11y-audit.mjs` | 13 pages incl. 9 admin pages, 0 problems |

Found by the tests: a layout's `notFound()` did not stop an admin PAGE from running, so a signed-out visitor's 404 response still carried the income numbers. Every admin page now calls `requireStaff()` before reading data.
