// Dodoo landing page behaviour. The cards themselves are rendered on the server (app/page.tsx);
// this file only adds interactivity.
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const readJson = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || '') ?? fallback; } catch { return fallback; } };
  const pageData = (() => { try { return JSON.parse($('#dodoo-data')?.textContent || '{}'); } catch { return {}; } })();
  const pets = pageData.pets || [];
  const products = pageData.products || [];

  let currentAccount = null;
  let toastTimer;

  // ---------- helpers ----------
  function escapeText(v = '') { const e = document.createElement('span'); e.textContent = String(v); return e.innerHTML; }
  function showToast(msg) { const t = $('.toast'); if (!t) return; t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3200); }
  function formatPrice(minor, currency = 'LKR') {
    try { return new Intl.NumberFormat('en-LK', { style: 'currency', currency }).format(minor / 100); }
    catch { return `${currency} ${(minor / 100).toFixed(2)}`; }
  }
  async function api(url, options = {}) {
    const response = await fetch(url, { cache: 'no-store', ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(result.message || result.error || 'Something went wrong. Please try again.'), { status: response.status });
    return result;
  }

  // ---------- dialogs (D-11) ----------
  let lastFocus = null;
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function modal(content) {
    const root = $('#modal-root');
    if (!root.firstChild) lastFocus = document.activeElement;
    const titled = content.replace('<h2>', '<h2 id="modal-title">');
    root.innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1"><button type="button" class="modal-close" aria-label="Close dialog">×</button>${titled}</section></div>`;
    $('.modal-close', root).addEventListener('click', closeModal);
    $('.modal-backdrop', root).addEventListener('mousedown', (e) => { if (e.target.classList.contains('modal-backdrop')) closeModal(); });
    const dialog = $('.modal', root);
    addPasswordToggles(dialog);
    const first = $('[data-autofocus]', dialog) || $$(FOCUSABLE, dialog).find((el) => !el.classList.contains('modal-close')) || dialog;
    requestAnimationFrame(() => first.focus());
    return dialog;
  }
  const EYE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a19.8 19.8 0 0 1 5.06-5.94M9.9 4.24A10.9 10.9 0 0 1 12 5c7 0 11 7 11 7a19.9 19.9 0 0 1-3.17 4.19M1 1l22 22"/></svg>';
  function addPasswordToggles(root) {
    $$('input[type="password"]', root).forEach((input) => {
      if (input.dataset.pw) return;
      input.dataset.pw = '1';
      const wrap = document.createElement('span'); wrap.className = 'pw-wrap';
      input.parentNode.insertBefore(wrap, input); wrap.append(input);
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'pw-toggle'; btn.setAttribute('aria-label', 'Show password'); btn.setAttribute('aria-pressed', 'false'); btn.innerHTML = EYE;
      btn.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', String(show)); btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); btn.innerHTML = show ? EYE_OFF : EYE;
        input.focus();
      });
      wrap.append(btn);
    });
  }
  function closeModal() {
    $('#modal-root').innerHTML = '';
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
    lastFocus = null;
  }
  // One persistent listener: Escape closes, Tab stays inside the open dialog.
  document.addEventListener('keydown', (e) => {
    const dialog = $('#modal-root .modal');
    if (!dialog) return;
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (e.key !== 'Tab') return;
    const items = $$(FOCUSABLE, dialog).filter((el) => el.offsetParent !== null);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  });

  // ---------- saved pets ----------
  let saved = readJson('dodoo-saved', []);
  if (!Array.isArray(saved)) saved = [];
  const saveKey = (p) => p.listingId || `sample:${p.name}`;
  function paintSaved() {
    $$('[data-save]').forEach((button) => {
      const p = pets[+button.dataset.save]; if (!p) return;
      const on = saved.includes(saveKey(p));
      button.classList.toggle('saved', on); button.setAttribute('aria-pressed', String(on)); button.textContent = on ? '♥' : '♡';
    });
  }

  // ---------- cart (D-17) ----------
  let cart = readJson('dodoo-cart', []);
  // Older versions stored [{name, price}] in dollars: drop anything that isn't the current shape.
  if (!Array.isArray(cart) || cart.some((i) => typeof i?.priceMinor !== 'number' || typeof i?.qty !== 'number')) cart = [];
  function updateCart() {
    $('.cart-count').textContent = cart.reduce((n, i) => n + i.qty, 0);
    localStorage.setItem('dodoo-cart', JSON.stringify(cart));
  }
  function addToCart(index) {
    const p = products[index]; if (!p) return;
    const key = p.id || `sample:${p.name}`;
    const line = cart.find((i) => i.key === key);
    if (line) line.qty = Math.min(line.qty + 1, 20);
    else cart.push({ key, name: p.name, priceMinor: p.priceMinor, currency: p.currency, qty: 1 });
    updateCart();
    showToast(`${p.name} added to your bag`);
  }
  function cartModal() {
    if (!cart.length) {
      modal(`<div class="eyebrow">A VERY GOOD BAG <span>✳</span></div><h2>Your little finds</h2><div class="empty-state">Your bag's taking a little nap. Find something lovely in the shop.</div><a class="button button-dark" href="#shop" id="shop-link">Browse the shop <span>↗</span></a>`);
      $('#shop-link').addEventListener('click', closeModal);
      return;
    }
    const totals = cart.reduce((t, i) => ({ ...t, [i.currency]: (t[i.currency] || 0) + i.priceMinor * i.qty }), {});
    const rows = cart.map((i, idx) => `<article class="cart-row"><div><strong>${escapeText(i.name)}</strong><span>${escapeText(formatPrice(i.priceMinor * i.qty, i.currency))}</span></div><div class="qty"><button type="button" data-qty="${idx}" data-delta="-1" aria-label="One less ${escapeText(i.name)}">−</button><span aria-label="Quantity">${i.qty}</span><button type="button" data-qty="${idx}" data-delta="1" aria-label="One more ${escapeText(i.name)}">+</button><button type="button" class="cart-remove" data-remove="${idx}">Remove</button></div></article>`).join('');
    const dialog = modal(`<div class="eyebrow">A VERY GOOD BAG <span>✳</span></div><h2>Your little finds</h2><div class="care-list">${rows}</div><p><strong>Total: ${Object.entries(totals).map(([c, m]) => escapeText(formatPrice(m, c))).join(' + ')}</strong></p><p class="modal-note">You pay securely on PayHere (cards, eZ Cash, mCash, bank transfer). Dodoo never sees your card details.</p><button type="button" class="button button-dark" id="checkout-button">Continue to checkout <span>↗</span></button>`);
    dialog.addEventListener('click', (e) => {
      const q = e.target.closest('[data-qty]'), r = e.target.closest('[data-remove]');
      if (q) { const line = cart[+q.dataset.qty]; line.qty += +q.dataset.delta; if (line.qty < 1) cart.splice(+q.dataset.qty, 1); else line.qty = Math.min(line.qty, 20); updateCart(); cartModal(); }
      if (r) { cart.splice(+r.dataset.remove, 1); updateCart(); cartModal(); }
    });
    $('#checkout-button').addEventListener('click', checkoutModal);
  }

  // ---------- checkout with PayHere (requirement 2) ----------
  function checkoutModal() {
    if (cart.some((i) => i.key.startsWith('sample:'))) { showToast('Sample products can’t be ordered. Remove them from your bag first.'); return; }
    if (!currentAccount) { requireSignIn('Sign in to check out.', checkoutModal); return; }
    modal(`<div class="eyebrow">ALMOST THERE <span>✳</span></div><h2>Delivery details</h2><form class="modal-form" id="checkout-form"><label>First name<input name="firstName" required maxlength="60" autocomplete="given-name"></label><label>Last name<input name="lastName" required maxlength="60" autocomplete="family-name"></label><label>Mobile number<input name="phone" required type="tel" autocomplete="tel" placeholder="07X XXX XXXX"></label><label>Address<input name="address" required maxlength="200" autocomplete="street-address"></label><label>City<input name="city" required maxlength="80" autocomplete="address-level2"></label><button class="button button-dark" type="submit">Pay with PayHere <span>↗</span></button><p class="modal-status" id="checkout-status" role="status" aria-live="polite"></p></form><p class="modal-note">Prices are checked again on our server. You’ll be taken to PayHere to pay.</p>`);
    $('#checkout-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget, button = $('button[type="submit"]', form), status = $('#checkout-status');
      button.disabled = true; status.textContent = 'Preparing your order…';
      try {
        const { data } = await api('/api/orders', { method: 'POST', body: JSON.stringify({ items: cart.map((i) => ({ productId: i.key, quantity: i.qty })), shipping: Object.fromEntries(new FormData(form)) }) });
        localStorage.setItem('dodoo-pending-order', data.orderId);
        const pay = document.createElement('form');
        pay.method = 'POST'; pay.action = data.checkout.action; pay.hidden = true;
        for (const [k, v] of Object.entries(data.checkout.fields)) { const input = document.createElement('input'); input.type = 'hidden'; input.name = k; input.value = v; pay.append(input); }
        document.body.append(pay); pay.submit();
      } catch (error) { status.textContent = error.message; button.disabled = false; }
    });
  }
  async function ordersModal() {
    modal(`<div class="eyebrow">YOUR ORDERS <span>✳</span></div><h2>My orders</h2><p id="orders-status">Loading…</p><div class="inbox-list" id="orders-list"></div>`);
    try {
      const { data } = await api('/api/orders');
      const list = $('#orders-list'); if (!list) return;
      $('#orders-status').textContent = data.length ? '' : 'No orders yet.';
      list.innerHTML = data.map((o) => `<article class="inbox-item"><strong>Order ${escapeText(o.id.slice(-8).toUpperCase())}</strong><small> · ${escapeText(new Date(o.createdAt).toLocaleDateString())} · ${escapeText(o.status.toLowerCase())}</small><p>${o.items.map((i) => `${escapeText(i.productName)} × ${i.quantity}`).join('<br>')}</p><strong>${escapeText(formatPrice(o.totalMinor, o.currency))}</strong></article>`).join('');
    } catch (error) { $('#orders-status').textContent = error.message; }
  }

  // ---------- account ----------
  function drawOwnedPets(all = []) {
    const dash = $('#pets-dashboard'); if (!dash) return;
    dash.innerHTML = all.map((p) => `<button type="button" class="owned-pet" data-pet="${escapeText(p.id)}" aria-label="Open ${escapeText(p.name)}'s profile"><span aria-hidden="true">${p.species === 'CAT' ? '🐈' : '🐾'}</span><div><strong>${escapeText(p.name)}</strong><small>${escapeText([p.species, p.breed].filter(Boolean).join(' · '))}</small></div></button>`).join('') + `<button type="button" class="add-pet-card" data-action="add-pet"><span aria-hidden="true">＋</span>Add a pet</button>`;
  }
  async function loadAccount() {
    try {
      const data = await api('/api/auth/get-session');
      currentAccount = data?.user || null;
    } catch { currentAccount = null; }
    const label = $('.account-label');
    if (label) label.textContent = currentAccount?.name?.split(' ')[0] || 'My account';
    if (!currentAccount) { drawOwnedPets([]); return; }
    try { drawOwnedPets((await api('/api/pets')).data || []); } catch { drawOwnedPets([]); }
  }

  function accountModal(mode = 'signin', note = '') {
    if (currentAccount) {
      modal(`<div class="eyebrow">YOUR DODOO ACCOUNT <span>✳</span></div><h2>Hello, ${escapeText(currentAccount.name || 'friend')}.</h2><p>${escapeText(currentAccount.email)}</p><p id="notif-summary" class="modal-note">Checking for messages…</p><div class="modal-actions"><button type="button" class="button button-dark" id="inbox-button">My listings &amp; inquiries <span>↗</span></button><button type="button" class="button" id="orders-button">My orders</button><button type="button" class="button" id="signout-button">Sign out</button></div>`);
      $('#orders-button').addEventListener('click', ordersModal);
      api('/api/notifications').then((r) => { const s = $('#notif-summary'); if (s) s.textContent = r.unread ? `You have ${r.unread} new notification${r.unread === 1 ? '' : 's'}.` : 'No new notifications.'; }).catch(() => { const s = $('#notif-summary'); if (s) s.textContent = ''; });
      $('#inbox-button').addEventListener('click', inboxModal);
      $('#signout-button').addEventListener('click', async () => { await fetch('/api/auth/sign-out', { method: 'POST' }); currentAccount = null; await loadAccount(); closeModal(); showToast('You’re signed out.'); });
      return;
    }
    const signup = mode === 'signup';
    const links = signup
      ? `<div class="account-links"><button class="account-link" type="button" data-account-mode="signin">Already have an account? <strong>Sign in</strong><span aria-hidden="true">↗</span></button></div>`
      : `<div class="account-links"><button class="account-link" type="button" data-action="password-reset">Forgot your password?<strong>Reset it</strong><span aria-hidden="true">↗</span></button><button class="account-link account-link-accent" type="button" data-account-mode="signup">New to Dodoo?<strong>Create an account</strong><span aria-hidden="true">↗</span></button></div>`;
    modal(`<div class="eyebrow">WELCOME TO DODOO <span>✳</span></div><h2>${signup ? 'Make room for more love.' : "Let's make their day."}</h2><p>${note ? escapeText(note) : signup ? 'Create a secure account to keep all their little things in one happy place.' : 'Sign in to see your pets, saved listings, and reminders.'}</p><form class="modal-form" id="account-form" data-mode="${signup ? 'signup' : 'signin'}">${signup ? '<label>Your name<input name="name" required maxlength="80" autocomplete="name" placeholder="Your name"></label>' : ''}<label>Email address<input name="email" type="email" required autocomplete="email" placeholder="you@example.com"></label><label>Password<input name="password" type="password" required minlength="8" maxlength="128" autocomplete="${signup ? 'new-password' : 'current-password'}" placeholder="At least 8 characters"></label><button class="button button-dark" type="submit">${signup ? 'Create account' : 'Sign in'} <span>↗</span></button><p class="modal-status" id="account-status" role="status" aria-live="polite"></p></form>${links}<p class="modal-note">${signup ? 'We’ll send a verification email — check your spam folder if it doesn’t arrive.' : 'Your pet profiles stay private to your account.'}</p>`);
    $$('[data-account-mode]').forEach((b) => b.addEventListener('click', () => accountModal(b.dataset.accountMode)));
    $('#account-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget, button = $('button[type="submit"]', form), status = $('#account-status');
      button.disabled = true; button.textContent = 'Please wait…'; status.textContent = '';
      const data = Object.fromEntries(new FormData(form));
      try {
        await api(form.dataset.mode === 'signup' ? '/api/auth/sign-up/email' : '/api/auth/sign-in/email', { method: 'POST', body: JSON.stringify({ ...data, callbackURL: location.origin }) });
        if (form.dataset.mode === 'signup') {
          modal(`<div class="eyebrow">ONE LITTLE LAST STEP <span>✳</span></div><h2>Check your email</h2><p>We sent a verification link to <strong>${escapeText(data.email)}</strong>. Open the link to activate your account.</p><p class="mailpit-note">It can take a minute. If you can’t find it, check your spam folder. <strong>Already signed up with this email before?</strong> We don’t send a second link when you sign up again. Go back and <em>sign in</em> instead: if the email isn’t verified yet, we’ll send a new link. (Local testing without a real email setup? The email is in Mailpit at <strong>localhost:8025</strong>.)</p><button class="button button-dark" type="button" id="back-to-signin">Back to sign in</button>`);
          $('#back-to-signin').addEventListener('click', () => accountModal('signin'));
          return;
        }
        closeModal(); await loadAccount(); showToast('You’re signed in. Welcome back!');
        if (afterSignIn) { const next = afterSignIn; afterSignIn = null; next(); } else if (isStaff()) adminModal();
      } catch (error) {
        status.textContent = error.status === 403 && /verif/i.test(error.message)
          ? 'Your email isn’t verified yet. We just sent a new verification link to your inbox — open it (check spam too), then sign in again.'
          : (error.message || 'Sign-in is not available right now.');
        button.disabled = false; button.innerHTML = `${signup ? 'Create account' : 'Sign in'} <span>↗</span>`;
      }
    });
  }
  let afterSignIn = null;
  const isStaff = () => ['ADMIN', 'MODERATOR'].includes(currentAccount?.role);
  function requireSignIn(why, next) { afterSignIn = next; accountModal('signin', why); }

  function passwordResetModal() {
    modal(`<div class="eyebrow">A FRESH START <span>✳</span></div><h2>Reset your password</h2><p>We’ll email you a secure reset link. Resetting signs you out on every other device.</p><form class="modal-form" id="reset-form"><label>Email address<input type="email" name="email" required autocomplete="email" placeholder="you@example.com"></label><button class="button button-dark" type="submit">Send reset link <span>↗</span></button><p class="modal-status" id="reset-status" role="status" aria-live="polite"></p></form><button class="text-link reset-back" type="button" data-action="account">Back to sign in</button>`);
    $('#reset-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget, button = $('button[type="submit"]', form), status = $('#reset-status');
      button.disabled = true; status.textContent = 'Sending…';
      try {
        await api('/api/auth/request-password-reset', { method: 'POST', body: JSON.stringify({ email: new FormData(form).get('email'), redirectTo: `${location.origin}/reset-password` }) });
        modal(`<div class="eyebrow">CHECK YOUR EMAIL <span>✳</span></div><h2>If that email is registered…</h2><p>A password reset link is on its way.</p><button class="button button-dark" type="button" id="reset-back-signin">Back to sign in</button>`);
        $('#reset-back-signin').addEventListener('click', () => accountModal('signin'));
      } catch (error) { status.textContent = error.message || 'Could not send a reset link just now.'; button.disabled = false; }
    });
  }

  // ---------- pets ----------
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function birthDateFields() {
    const y = new Date().getFullYear();
    const years = Array.from({ length: 31 }, (_, i) => y - i);
    return `<fieldset class="date-fields"><legend>Birth date, if known</legend><div class="date-row"><select name="by_year" aria-label="Year"><option value="">Year</option>${years.map((v) => `<option>${v}</option>`).join('')}</select><select name="by_month" aria-label="Month"><option value="">Month</option>${MONTH_NAMES.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('')}</select><select name="by_day" aria-label="Day"><option value="">Day</option>${Array.from({ length: 31 }, (_, i) => `<option>${i + 1}</option>`).join('')}</select></div><input type="hidden" name="birthDate"><p class="modal-note" id="birth-note" aria-live="polite"></p></fieldset>`;
  }
  function wireBirthDate(form) {
    const sel = (n) => form.querySelector(`[name=${n}]`);
    const sync = () => {
      const y = +sel('by_year').value, m = +sel('by_month').value, dayEl = sel('by_day');
      if (y && m) { const max = new Date(y, m, 0).getDate(); [...dayEl.options].forEach((o) => { if (o.value) { o.disabled = +o.value > max; o.hidden = +o.value > max; } }); if (+dayEl.value > max) dayEl.value = ''; }
      const d = +dayEl.value, note = form.querySelector('#birth-note'), hidden = form.querySelector('[name=birthDate]');
      hidden.value = ''; note.textContent = '';
      if (y && m && d) {
        const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (new Date(`${iso}T00:00:00Z`) > new Date()) { note.textContent = 'Birth date can’t be in the future.'; return; }
        hidden.value = iso;
      } else if (y || m || d) note.textContent = 'Pick the year, month and day — or leave all three empty.';
    };
    ['by_year', 'by_month', 'by_day'].forEach((n) => sel(n).addEventListener('change', sync));
  }
  function petModal() {
    // Ask for sign-in first so nothing typed is lost.
    if (!currentAccount) { requireSignIn('Sign in first to save a private pet profile.', petModal); return; }
    modal(`<div class="eyebrow">YOUR LITTLE COMPANION <span>✳</span></div><h2>Add your pet</h2><p>Start a happy little home for all their important details.</p><form class="modal-form" id="pet-form"><label>Pet's name<input name="name" required maxlength="80" placeholder="e.g. Milo"></label><label>Species<select name="species" required><option value="">Choose one</option><option value="DOG">Dog</option><option value="CAT">Cat</option><option value="BIRD">Bird</option><option value="SMALL_ANIMAL">Small animal</option><option value="REPTILE">Reptile</option><option value="OTHER">Other</option></select></label><label>Breed, if known<input name="breed" maxlength="100" placeholder="e.g. Mixed breed"></label>${birthDateFields()}<label>Weight in kg<input name="weightKg" type="number" min="0.1" max="500" step="0.1" placeholder="Optional"></label><button class="button button-dark" type="submit">Save pet securely <span>↗</span></button><p class="modal-status" id="pet-status" role="status" aria-live="polite"></p></form>`);
    wireBirthDate($('#pet-form'));
    $('#pet-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if ($('#birth-note').textContent) { $('#pet-status').textContent = $('#birth-note').textContent; return; }
      const data = Object.fromEntries(new FormData(e.currentTarget));
      const body = { name: data.name, species: data.species, breed: data.breed || undefined, weightKg: data.weightKg ? Number(data.weightKg) : undefined, birthDate: data.birthDate ? new Date(`${data.birthDate}T00:00:00Z`).toISOString() : undefined };
      try {
        const result = await api('/api/pets', { method: 'POST', body: JSON.stringify(body) });
        closeModal(); await loadAccount();
        showToast(`${result.data.name} is part of your Dodoo family!`); // toast uses textContent: no escaping needed (D-18)
      } catch (error) { $('#pet-status').textContent = error.message || 'Could not save this pet.'; }
    });
  }

  // ---------- adoption inquiries (D-02) ----------
  function inquire(index) {
    const pet = pets[index]; if (!pet) return;
    if (!pet.listingId) {
      modal(`<div class="eyebrow">A NEW FRIEND? <span>✳</span></div><h2>${escapeText(pet.name)} is a sample</h2><p>The pets shown here are illustrative samples, so there is no caregiver to contact yet. Real listings will appear here once caregivers publish them.</p><button type="button" class="button button-dark" id="sample-ok">Got it</button>`);
      $('#sample-ok').addEventListener('click', closeModal);
      return;
    }
    if (!currentAccount) { requireSignIn(`Sign in to send a message about ${pet.name}.`, () => inquire(index)); return; }
    modal(`<div class="eyebrow">A NEW FRIEND? <span>✳</span></div><h2>Ask about ${escapeText(pet.name)}</h2><p>Your message, name and email (${escapeText(currentAccount.email)}) will be sent to ${escapeText(pet.name)}’s caregiver so they can reply to you.</p><form class="modal-form" id="inquiry-form"><label>A little about you<textarea name="message" required minlength="20" maxlength="3000" placeholder="Tell them about your home and why ${escapeText(pet.name)} caught your eye…"></textarea></label><button class="button button-dark" type="submit">Send inquiry <span>↗</span></button><p class="modal-status" id="inquiry-status" role="status" aria-live="polite"></p></form>`);
    $('#inquiry-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget, button = $('button[type="submit"]', form), status = $('#inquiry-status');
      button.disabled = true; status.textContent = 'Sending…';
      try {
        await api(`/api/adoption/${encodeURIComponent(pet.listingId)}/inquiries`, { method: 'POST', body: JSON.stringify({ message: new FormData(form).get('message') }) });
        closeModal(); showToast(`Your message was sent to ${pet.name}’s caregiver.`);
      } catch (error) { status.textContent = error.message; button.disabled = false; }
    });
  }

  async function inboxModal() {
    modal(`<div class="eyebrow">YOUR LISTINGS <span>✳</span></div><h2>Listings &amp; inquiries</h2><p id="inbox-status">Loading…</p><div class="inbox-list" id="inbox-list"></div>`);
    try {
      const { data } = await api('/api/adoption/mine');
      const list = $('#inbox-list'), status = $('#inbox-status');
      if (!list) return;
      if (!data.length) { status.textContent = 'You have no adoption listings yet.'; return; }
      status.textContent = 'People who wrote to you about your listings. Reply to them by email.';
      list.innerHTML = data.map((l) => `<article class="inbox-item"><strong>${escapeText(l.pet.name)} · ${escapeText(l.title)}</strong><small> — ${escapeText(l.status.replaceAll('_', ' ').toLowerCase())}</small>${l.inquiries.length ? l.inquiries.map((q) => `<div class="inbox-item"><strong>${escapeText(q.adopter.name)}</strong> · <a href="mailto:${encodeURIComponent(q.adopter.email)}">${escapeText(q.adopter.email)}</a><small> · ${escapeText(new Date(q.updatedAt).toLocaleDateString())} · ${escapeText(q.status.toLowerCase())}</small><p>${escapeText(q.message)}</p>${l.status === 'PUBLISHED' ? `<button type="button" class="text-link" data-adopted="${escapeText(l.id)}" data-inquiry="${escapeText(q.id)}" data-who="${escapeText(q.adopter.name)}" data-pet-name="${escapeText(l.pet.name)}">${escapeText(q.adopter.name)} adopted ${escapeText(l.pet.name)} — transfer the profile ↗</button>` : ''}</div>`).join('') : '<p>No inquiries yet.</p>'}</article>`).join('');
      list.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-adopted]'); if (!b) return;
        if (b.dataset.confirm !== 'yes') { b.dataset.confirm = 'yes'; b.textContent = `Confirm: move ${b.dataset.petName}'s profile and health records to ${b.dataset.who}? Tap again.`; return; }
        try { await api(`/api/adoption/${encodeURIComponent(b.dataset.adopted)}/complete`, { method: 'POST', body: JSON.stringify({ inquiryId: b.dataset.inquiry }) }); showToast(`${b.dataset.petName} now lives in ${b.dataset.who}'s account. 💚`); await loadAccount(); inboxModal(); }
        catch (error) { showToast(error.message); }
      });
      api('/api/notifications', { method: 'POST' }).catch(() => {});
    } catch (error) { const s = $('#inbox-status'); if (s) s.textContent = error.message; }
  }

  // ---------- care centers (D-07) ----------
  const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  function hoursHtml(hours) {
    if (!hours || typeof hours !== 'object' || !Object.keys(hours).length) return '<span>Opening hours not listed — call ahead.</span>';
    const keys = DAYS.filter((d) => d in hours).concat(Object.keys(hours).filter((k) => !DAYS.includes(k)));
    return `<dl class="hours-list">${keys.map((k) => `<dt>${escapeText(k)}</dt><dd>${escapeText(String(hours[k]))}</dd>`).join('')}</dl>`;
  }
  // Leaflet (OpenStreetMap) is loaded only when the care map is first opened.
  let leafletPromise;
  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (!leafletPromise) {
      leafletPromise = new Promise((resolve, reject) => {
        const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css'; document.head.append(css);
        const js = document.createElement('script'); js.src = '/vendor/leaflet/leaflet.js';
        js.onload = () => resolve(window.L); js.onerror = () => { leafletPromise = null; reject(new Error('map')); };
        document.head.append(js);
      });
    }
    return leafletPromise;
  }
  const TYPE_LABEL = { VETERINARY: 'Vet', EMERGENCY_HOSPITAL: 'Emergency', GROOMING: 'Grooming', BOARDING: 'Boarding', TRAINING: 'Training', OTHER: 'Care' };
  const mapsDirections = (p, origin) => `https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}${origin ? `&origin=${origin.lat},${origin.lng}` : ''}`;

  const googleVetSearch = (place, origin) => origin
    ? `https://www.google.com/maps/search/veterinary+clinic/@${origin.lat},${origin.lng},13z`
    : `https://www.google.com/maps/search/${encodeURIComponent(`veterinary clinic ${place}`)}`;

  // Keyless Google Maps embed: shows Google's own live results (real clinics, pins, hours) with no API key or billing.
  const googleVetEmbed = (place, origin) => origin
    ? `https://www.google.com/maps?q=${encodeURIComponent(`veterinary clinic near ${origin.lat},${origin.lng}`)}&ll=${origin.lat},${origin.lng}&z=13&output=embed`
    : `https://www.google.com/maps?q=${encodeURIComponent(`veterinary clinic ${place}`)}&z=13&output=embed`;

  function careCard(p, i, origin) {
    const s = p.openNow || { status: 'unknown', label: 'Hours not listed — call ahead' };
    const hasPoint = p.latitude != null && p.longitude != null;
    return `<article class="care-card" data-care="${i}" tabindex="0"><div class="care-card-head"><strong>${escapeText(p.name)}</strong><span class="status status-${escapeText(s.status)}">${escapeText(s.label)}</span></div><span>${p.distanceKm != null ? `<span class="distance">${escapeText(p.distanceKm)} km away</span> · ` : ''}${escapeText(TYPE_LABEL[p.type] || 'Care')} · ${escapeText(p.address)}</span>${p.services?.length ? `<span>${escapeText(p.services.join(', '))}</span>` : ''}${s.today ? `<span>Today: ${escapeText(s.today)}</span>` : ''}<details><summary>Opening hours</summary>${hoursHtml(p.openingHours)}</details><span class="care-links">${p.phone ? `<a href="tel:${escapeText(p.phone.replace(/[^+\d]/g, ''))}">📞 ${escapeText(p.phone)}</a>` : ''}${hasPoint ? `<a href="${mapsDirections(p, origin)}" target="_blank" rel="noopener noreferrer">Directions in Google Maps ↗</a>` : ''}</span></article>`;
  }

  async function careModal(results = [], place = '', origin = null) {
    const withPoints = results.filter((p) => p.latitude != null && p.longitude != null);
    const list = results.map((p, i) => careCard(p, i, origin)).join('');
    const dialog = modal(`<div class="eyebrow">GOOD CARE, CLOSE BY <span>✳</span></div><h2>${results.length ? 'Care around you' : (origin ? 'Vet clinics near you' : `Vet clinics ${escapeText(place)}`)}</h2><p>${results.length ? `Verified providers ${escapeText(place)}. “Open now” uses Sri Lanka time and the hours we have on file, so please call ahead.` : `${origin ? 'We don’t have any Dodoo-verified clinics within 25 km of your location yet.' : `We don’t have verified providers ${escapeText(place)} yet.`} Here is what Google Maps shows for veterinary clinics ${origin ? 'near you' : escapeText(place)}:</p><iframe class="care-map care-map-google" title="Veterinary clinics on Google Maps" loading="lazy" referrerpolicy="no-referrer" src="${googleVetEmbed(place, origin)}"></iframe><p><a class="button button-dark" href="${googleVetSearch(place, origin)}" target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a></p><p class="modal-note">These results come from Google Maps and are not verified by Dodoo. Call ahead to confirm opening hours.`}</p>${withPoints.length ? '<div id="care-map" class="care-map" role="region" aria-label="Map of care centers"></div>' : ''}${list ? `<div class="care-list">${list}</div>` : ''}${results.length ? '<p class="modal-note">Map © OpenStreetMap contributors. Only providers verified by Dodoo are listed. Dodoo does not take bookings — please call the provider.</p>' : ''}`);
    dialog.classList.add('wide');
    if (!withPoints.length) return;
    try {
      const L = await loadLeaflet();
      const el = $('#care-map'); if (!el) return; // dialog closed while loading
      const map = L.map(el, { scrollWheelZoom: false });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' }).addTo(map);
      const bounds = [];
      const markers = new Map();
      results.forEach((p, i) => {
        if (p.latitude == null || p.longitude == null) return;
        const status = p.openNow?.status || 'unknown';
        const icon = L.divIcon({ className: '', html: `<span class="map-pin map-pin-${status}">🐾</span>`, iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30] });
        const m = L.marker([p.latitude, p.longitude], { icon, title: p.name }).addTo(map);
        const pop = document.createElement('div');
        const name = document.createElement('strong'); name.textContent = p.name;
        const st = document.createElement('div'); st.textContent = p.openNow?.label || 'Hours not listed'; st.className = `status status-${status}`;
        pop.append(name, st); m.bindPopup(pop);
        markers.set(i, m); bounds.push([p.latitude, p.longitude]);
      });
      if (origin) {
        L.circleMarker([origin.lat, origin.lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#2f6bff', fillOpacity: 1 }).addTo(map).bindPopup('You are here');
      }
      // Show the nearest few so the map is not zoomed out to the whole island.
      const view = origin ? bounds.slice(0, 4).concat([[origin.lat, origin.lng]]) : bounds;
      map.fitBounds(view, { padding: [30, 30], maxZoom: 15 });
      setTimeout(() => map.invalidateSize(), 150);
      dialog.addEventListener('click', (e) => {
        const card = e.target.closest('[data-care]'); if (!card || e.target.closest('a,summary')) return;
        const m = markers.get(+card.dataset.care); if (m) { map.setView(m.getLatLng(), 15); m.openPopup(); el.scrollIntoView({ block: 'nearest' }); }
      });
    } catch {
      const el = $('#care-map'); if (el) el.outerHTML = '<p class="modal-note">The map could not be loaded. The list below still works.</p>';
    }
  }
  async function searchCare(params, place) {
    const result = $('.care-result');
    result.textContent = `Searching verified providers ${place}…`;
    const origin = params.lat && params.lng ? { lat: Number(params.lat), lng: Number(params.lng) } : null;
    try {
      const { data } = await api(`/api/care-centers?${new URLSearchParams(params)}`);
      result.textContent = `${data.length} verified provider${data.length === 1 ? '' : 's'} ${place}.`;
      careModal(data, place, origin);
    } catch (error) {
      result.textContent = '';
      modal(`<div class="eyebrow">GOOD CARE, CLOSE BY <span>✳</span></div><h2>Search is not working right now</h2><p>${escapeText(error.message || 'Something went wrong.')} Please try again in a moment.</p><button type="button" class="button button-dark" id="care-error-ok">OK</button>`);
      $('#care-error-ok').addEventListener('click', closeModal);
    }
  }

  // ---------- health assistant (D-03) ----------
  function addHealthMessage(text, who, urgent = false) {
    const b = document.createElement('div');
    b.className = `chat-bubble ${who === 'user' ? 'user-bubble' : 'assistant-bubble'}`;
    if (urgent) { b.setAttribute('role', 'alert'); b.style.borderLeft = '4px solid #a23c30'; }
    b.textContent = text;
    const thread = $('.health-thread'); if (!thread) return; thread.append(b); thread.scrollTop = thread.scrollHeight;
  }
  let healthHistory = [];
  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ mimeType: file.type, data: String(reader.result).split(',')[1] });
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  function healthModal() {
    healthHistory = [];
    modal(`<div class="eyebrow">HERE FOR THE LITTLE WORRIES <span>✳</span></div><h2>Ask Dodoo</h2><p>Tell us what's going on, in English or Sinhala. You can add up to three photos (JPG, PNG or WebP, under 5 MB). Photos are used only for this answer and are not stored.</p><div class="health-thread" aria-live="polite"><div class="chat-bubble assistant-bubble">Hi there! What have you noticed about your pet? If they have trouble breathing, collapse, severe bleeding, or may have eaten something toxic, contact an emergency vet now.</div></div><form class="health-form" id="health-form"><label class="sr-only" for="health-message">Your question</label><textarea id="health-message" required maxlength="2000" placeholder="What's going on with your pet?" data-autofocus></textarea><button type="submit" aria-label="Send question">↑</button></form><label class="modal-form"><span>Optional photos</span><input type="file" id="health-files" accept="image/jpeg,image/png,image/webp" multiple></label><p class="modal-note" id="ai-mode" aria-live="polite"></p><p class="modal-note">Informational guidance only. Not a diagnosis or a substitute for veterinary care.</p>`);
    $('#health-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const field = $('textarea', e.currentTarget), msg = field.value.trim();
      if (!msg) return;
      const fileInput = $('#health-files');
      const images = await Promise.all([...fileInput.files].slice(0, 3).map(fileToBase64));
      addHealthMessage(images.length ? `${msg}  📷×${images.length}` : msg, 'user'); field.value = ''; fileInput.value = '';
      const thinking = document.createElement('div'); thinking.className = 'chat-bubble assistant-bubble'; thinking.textContent = '…'; $('.health-thread')?.append(thinking);
      try {
        const { data } = await api('/api/assistant', { method: 'POST', body: JSON.stringify({ message: msg, history: healthHistory.slice(-8), images }) });
        thinking.remove();
        healthHistory.push({ role: 'user', text: msg }, { role: 'assistant', text: data.reply });
        addHealthMessage(data.reply, 'assistant', data.level === 'urgent');
        const mode = $('#ai-mode');
        if (mode) mode.textContent = data.source === 'gemini' ? 'Answers by Dodoo AI (Gemini).' : data.level === 'urgent' ? '' : 'AI is not connected yet — showing built-in safety guidance only.';
      } catch (error) {
        thinking.remove();
        // If the check is unavailable, fail safe.
        addHealthMessage(`${error.status === 429 ? error.message + ' ' : ''}I can’t check this right now. If you are worried at all, please contact your veterinarian — and an emergency vet straight away for breathing problems, collapse, bleeding or possible poisoning.`, 'assistant', true);
      }
    });
    $('#health-files').addEventListener('change', (e) => {
      const f = e.target.files;
      if (f.length > 3 || [...f].some((x) => !['image/jpeg', 'image/png', 'image/webp'].includes(x.type) || x.size > 5242880)) { showToast('Use up to 3 JPG, PNG or WebP photos under 5 MB each.'); e.target.value = ''; }
    });
  }

  // ---------- pet profile: health records, reminders, PDF, adoption (requirements 3, 4, 7) ----------
  const listToText = (a = []) => a.join(', ');
  const textToList = (t = '') => t.split(',').map((s) => s.trim()).filter(Boolean);
  async function petDetailModal(id) {
    let pet;
    try { pet = (await api(`/api/pets/${encodeURIComponent(id)}`)).data; } catch (error) { showToast(error.message); return; }
    const vaccines = Array.isArray(pet.vaccinations) ? pet.vaccinations : [];
    const today = new Date().toISOString().slice(0, 10);
    const reminders = pet.reminders.map((r) => `<li><label><input type="checkbox" data-reminder="${escapeText(r.id)}" ${r.completedAt ? 'checked' : ''}> ${escapeText(new Date(r.dueAt).toLocaleDateString())} — ${escapeText(r.title)}</label> <button type="button" class="cart-remove" data-del-reminder="${escapeText(r.id)}">Delete</button></li>`).join('');
    const dialog = modal(`<div class="eyebrow">${escapeText(pet.species.replace('_', ' '))} <span>✳</span></div><h2>${escapeText(pet.name)}</h2>
      <div class="modal-actions"><a class="button button-dark" href="/api/pets/${encodeURIComponent(pet.id)}/export" download>Download health record (PDF) <span>↗</span></a><button type="button" class="button" id="adopt-out">Find ${escapeText(pet.name)} a new home</button></div>
      <h3>Checkups &amp; reminders</h3><ul class="inbox-list" style="list-style:none;padding:0">${reminders || '<li>No reminders yet.</li>'}</ul>
      <form class="modal-form" id="reminder-form"><label>Reminder<input name="title" required minlength="2" maxlength="120" placeholder="e.g. Annual checkup"></label><label>Date<input name="date" type="date" required min="${today}"></label><button class="button" type="submit">Add reminder</button></form>
      <h3>Health record</h3>
      <form class="modal-form" id="health-record-form">
        <label>Vaccinations — one per line: name, date given, next due (optional)<textarea name="vaccinations" rows="4" placeholder="Rabies, 2026-03-01, 2027-03-01">${escapeText(vaccines.map((v) => [v.name, v.date, v.nextDue].filter(Boolean).join(', ')).join('\n'))}</textarea></label>
        <label>Allergies (comma separated)<input name="allergies" value="${escapeText(listToText(pet.allergies))}"></label>
        <label>Medications (comma separated)<input name="medications" value="${escapeText(listToText(pet.medications))}"></label>
        <label>Medical notes<textarea name="medicalNotes" rows="3" maxlength="8000">${escapeText(pet.medicalNotes || '')}</textarea></label>
        <button class="button button-dark" type="submit">Save health record</button><p class="modal-status" id="record-status" role="status" aria-live="polite"></p>
      </form>
      <button type="button" class="cart-remove" id="archive-pet">Archive ${escapeText(pet.name)}'s profile</button>`);
    dialog.addEventListener('change', async (e) => {
      const box = e.target.closest('[data-reminder]'); if (!box) return;
      try { await api(`/api/reminders/${encodeURIComponent(box.dataset.reminder)}`, { method: 'PATCH', body: JSON.stringify({ completed: box.checked }) }); } catch (error) { showToast(error.message); box.checked = !box.checked; }
    });
    dialog.addEventListener('click', async (e) => {
      const del = e.target.closest('[data-del-reminder]'); if (!del) return;
      try { await api(`/api/reminders/${encodeURIComponent(del.dataset.delReminder)}`, { method: 'DELETE' }); petDetailModal(id); } catch (error) { showToast(error.message); }
    });
    $('#reminder-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.currentTarget));
      try { await api(`/api/pets/${encodeURIComponent(id)}/reminders`, { method: 'POST', body: JSON.stringify({ title: f.title, dueAt: new Date(`${f.date}T09:00:00`).toISOString() }) }); showToast('Reminder added — we’ll email you the day before.'); petDetailModal(id); }
      catch (error) { showToast(error.message); }
    });
    $('#health-record-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.currentTarget)), status = $('#record-status');
      const vaccinations = [];
      for (const line of f.vaccinations.split('\n').map((l) => l.trim()).filter(Boolean)) {
        const [name, date, nextDue] = line.split(',').map((s) => s.trim());
        if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || (nextDue && !/^\d{4}-\d{2}-\d{2}$/.test(nextDue))) { status.textContent = `Check this line: “${line}”. Use: name, YYYY-MM-DD, YYYY-MM-DD`; return; }
        vaccinations.push({ name, date, nextDue: nextDue || null });
      }
      try {
        await api(`/api/pets/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ vaccinations, allergies: textToList(f.allergies), medications: textToList(f.medications), medicalNotes: f.medicalNotes || null }) });
        showToast('Health record saved.'); petDetailModal(id);
      } catch (error) { status.textContent = error.message; }
    });
    $('#adopt-out').addEventListener('click', () => adoptionPostModal(pet));
    $('#archive-pet').addEventListener('click', async (e) => {
      if (e.currentTarget.dataset.confirm !== 'yes') { e.currentTarget.dataset.confirm = 'yes'; e.currentTarget.textContent = 'Tap again to archive (this also removes any adoption listing).'; return; }
      try { await api(`/api/pets/${encodeURIComponent(id)}`, { method: 'DELETE' }); closeModal(); await loadAccount(); showToast(`${pet.name}'s profile was archived.`); } catch (error) { showToast(error.message); }
    });
  }

  function adoptionPostModal(pet) {
    modal(`<div class="eyebrow">A NEW CHAPTER <span>✳</span></div><h2>Find ${escapeText(pet.name)} a loving home</h2><p>Our team reviews every listing before it goes live. Interested people will message you here and by email.</p><form class="modal-form" id="adoption-post-form"><label>Title<input name="title" required minlength="5" maxlength="120" value="${escapeText(pet.name)} is looking for a family"></label><label>${escapeText(pet.name)}'s story<textarea name="story" required minlength="30" maxlength="6000" rows="5" placeholder="Personality, routine, who they get on with, why they need a new home…"></textarea></label><label>City<input name="city" required minlength="2" maxlength="100" placeholder="e.g. Colombo"></label><label>Adoption details (optional)<textarea name="adoptionDetails" maxlength="3000" rows="2" placeholder="Vaccinated, neutered, home visit wanted…"></textarea></label><button class="button button-dark" type="submit">Submit for review <span>↗</span></button><p class="modal-status" id="adopt-status" role="status" aria-live="polite"></p></form>`);
    $('#adoption-post-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.currentTarget));
      try { await api('/api/adoption', { method: 'POST', body: JSON.stringify({ petId: pet.id, title: f.title, story: f.story, city: f.city, countryCode: 'LK', adoptionDetails: f.adoptionDetails || undefined }) }); closeModal(); showToast('Thank you! We’ll review the listing and let you know when it’s live.'); }
      catch (error) { $('#adopt-status').textContent = error.message; }
    });
  }

  // ---------- admin: review listings, write articles (requirements 3, 5) ----------
  async function adminModal() {
    modal(`<div class="eyebrow">ADMIN <span>✳</span></div><h2>Waiting for review</h2><div class="inbox-list" id="review-list">Loading…</div><h3>Messages from visitors</h3><div class="inbox-list" id="message-list">Loading…</div><h3>Add a care center</h3><p class="modal-note">Tip: in Google Maps right-click the place → click the numbers at the top to copy latitude, longitude. Only add clinics you have checked yourself.</p><form class="modal-form" id="provider-form"><label>Name<input name="name" required minlength="2" maxlength="150"></label><label>Type<select name="type"><option value="VETERINARY">Veterinary</option><option value="EMERGENCY_HOSPITAL">Emergency hospital</option><option value="GROOMING">Grooming</option><option value="BOARDING">Boarding</option><option value="TRAINING">Training</option><option value="OTHER">Other</option></select></label><label>Address<input name="address" required minlength="5" maxlength="250"></label><label>City<input name="city" required minlength="2" maxlength="100" placeholder="e.g. Kurunegala"></label><label>Phone<input name="phone" type="tel" maxlength="40"></label><label>Services (comma separated)<input name="services" placeholder="Check-ups, Vaccinations"></label><label>Latitude<input name="latitude" required type="number" step="any" min="-90" max="90" placeholder="7.4863"></label><label>Longitude<input name="longitude" required type="number" step="any" min="-180" max="180" placeholder="80.3647"></label><fieldset><legend>Opening hours (24-hour, e.g. 08:00-20:00, or Closed, or Open 24 hours)</legend>${['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => `<label>${d}<input name="hours_${d}" maxlength="60" placeholder="08:00-20:00"></label>`).join('')}</fieldset><button class="button button-dark" type="submit">Add care center</button><p class="modal-status" id="provider-status" role="status" aria-live="polite"></p></form><h3>Add a shop product</h3><form class="modal-form" id="product-form"><label>Name<input name="name" required minlength="3" maxlength="160"></label><label>Short description<textarea name="description" required minlength="10" maxlength="2000" rows="2"></textarea></label><label>Category<select name="category"><option>Food</option><option>Walking</option><option>Home</option><option>Toys</option><option>Health</option><option>Grooming</option><option>Other</option></select></label><label>Price (LKR)<input name="priceLkr" type="number" min="1" step="0.01" required></label><label>Stock quantity<input name="stockQuantity" type="number" min="0" step="1" value="10" required></label><label>Image URL (images.unsplash.com)<input name="imageUrl" type="url" placeholder="https://images.unsplash.com/photo-…"></label><fieldset class="choice-grid"><legend>Suitable for</legend>${[['DOG', 'Dogs'], ['CAT', 'Cats'], ['BIRD', 'Birds'], ['SMALL_ANIMAL', 'Small animals']].map(([v, l]) => `<label><input type="checkbox" name="suitable" value="${v}"> ${l}</label>`).join('')}</fieldset><label class="check-row"><input type="checkbox" name="publish" checked> Show in the shop right away</label><button class="button button-dark" type="submit">Add product</button><p class="modal-status" id="product-status" role="status" aria-live="polite"></p></form><h3>Write an article</h3><form class="modal-form" id="article-form"><label>Title<input name="title" required minlength="5" maxlength="180"></label><label>Category<input name="category" required maxlength="80" placeholder="e.g. DISEASES"></label><label>Summary<input name="summary" required minlength="10" maxlength="400"></label><label>Body<textarea name="body" required minlength="50" rows="8"></textarea></label><label>Body formatting: blank line = new paragraph, "## " = heading, "- " = bullet, **bold**, ![caption](https://images.unsplash.com/…) = image</label><label>Cover image URL (images.unsplash.com)<input name="coverImageUrl" type="url" placeholder="https://images.unsplash.com/photo-…"></label><label>Cover image description (for screen readers)<input name="coverImageAlt" maxlength="200" placeholder="e.g. A beagle resting on a blanket"></label><label>Reviewed by (vet name)<input name="reviewerName" maxlength="120"></label><label><input type="checkbox" name="publish"> Publish now</label><button class="button button-dark" type="submit">Save article</button><p class="modal-status" id="article-status" role="status" aria-live="polite"></p></form>`);
    const list = $('#review-list');
    const loadQueue = async () => { try {
      const { data } = await api('/api/admin/listings');
      list.innerHTML = data.length ? data.map((l) => `<article class="inbox-item"><strong>${escapeText(l.pet.name)} · ${escapeText(l.title)}</strong><small> · ${escapeText(l.city)} · by ${escapeText(l.owner.name)} (${escapeText(l.owner.email)})</small><p>${escapeText(l.story)}</p><div class="modal-actions"><button type="button" class="button button-dark" data-review="${escapeText(l.id)}" data-decision="approve">Approve</button><button type="button" class="button" data-review="${escapeText(l.id)}" data-decision="reject">Reject</button></div></article>`).join('') : '<p>Nothing to review. 🎉</p>';
    } catch (error) { list.textContent = error.message; } };
    const mlist = $('#message-list');
    const loadMessages = async () => { try {
      const { data } = await api('/api/admin/messages');
      mlist.innerHTML = data.length ? data.map((m) => `<article class="inbox-item"><strong>${escapeText(m.topic)}</strong><small> · ${escapeText(m.name)} (<a href="mailto:${escapeText(m.email)}">${escapeText(m.email)}</a>) · ${new Date(m.createdAt).toLocaleString()}</small><p>${escapeText(m.message)}</p><div class="modal-actions"><button type="button" class="button" data-resolve="${escapeText(m.id)}">Mark as done</button></div></article>`).join('') : '<p>No new messages.</p>';
    } catch (error) { mlist.textContent = error.message; } };
    mlist.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-resolve]'); if (!b) return;
      try { await api('/api/admin/messages', { method: 'POST', body: JSON.stringify({ id: b.dataset.resolve }) }); b.closest('.inbox-item').remove(); showToast('Marked as done.'); }
      catch (error) { showToast(error.message); }
    });
    list.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-review]'); if (!b) return;
      try { await api(`/api/admin/listings/${encodeURIComponent(b.dataset.review)}`, { method: 'POST', body: JSON.stringify({ decision: b.dataset.decision }) }); showToast(b.dataset.decision === 'approve' ? 'Listing published.' : 'Listing rejected.'); b.closest('.inbox-item').remove(); }
      catch (error) { showToast(error.message); }
    });
    $('#provider-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget; const f = Object.fromEntries(new FormData(form));
      const hours = {};
      for (const d of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) if (f[`hours_${d}`]) hours[d] = f[`hours_${d}`];
      try {
        await api('/api/admin/providers', { method: 'POST', body: JSON.stringify({ name: f.name, type: f.type, address: f.address, city: f.city, phone: f.phone || undefined, services: String(f.services || '').split(',').map((s) => s.trim()).filter(Boolean), latitude: Number(f.latitude), longitude: Number(f.longitude), hours }) });
        $('#provider-status').textContent = 'Added. It now shows up in care search.'; form.reset();
      } catch (error) { $('#provider-status').textContent = error.message; }
    });
    $('#product-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget, fd = new FormData(form), f = Object.fromEntries(fd);
      const body = { name: f.name, description: f.description, category: f.category, priceLkr: Number(f.priceLkr), stockQuantity: Number(f.stockQuantity), imageUrl: f.imageUrl || undefined, suitableFor: fd.getAll('suitable'), publish: f.publish === 'on' };
      try { await api('/api/admin/products', { method: 'POST', body: JSON.stringify(body) }); $('#product-status').textContent = 'Added. Reload the home page to see it in the shop.'; form.reset(); }
      catch (error) { $('#product-status').textContent = error.message; }
    });
    $('#article-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget; const f = Object.fromEntries(new FormData(form));
      try { const { data } = await api('/api/admin/articles', { method: 'POST', body: JSON.stringify({ title: f.title, category: f.category, summary: f.summary, body: f.body, reviewerName: f.reviewerName || undefined, coverImageUrl: f.coverImageUrl || undefined, coverImageAlt: f.coverImageAlt || undefined, publish: f.publish === 'on' }) }); $('#article-status').innerHTML = data.status === 'PUBLISHED' ? `Published: <a href="/articles/${encodeURIComponent(data.slug)}">view article</a>` : 'Saved as draft.'; form.reset(); }
      catch (error) { $('#article-status').textContent = error.message; }
    });
    loadQueue();
    loadMessages();
  }

  // ---------- contact / support ----------
  function contactModal(topic) {
    const topics = ['Question', 'Problem with the site', 'Order or payment', 'Adoption', 'Care centers', 'Other'];
    modal(`<div class="eyebrow">WE'RE HERE <span>✳</span></div><h2>Contact Dodoo</h2><p class="modal-note">Tell us what you need. We read every message. For an urgent medical problem, call a veterinarian straight away.</p><form class="modal-form" id="contact-form"><label>Your name<input name="name" required minlength="2" maxlength="100" autocomplete="name" data-autofocus value="${escapeText(currentAccount?.name || '')}"></label><label>Email<input name="email" type="email" required maxlength="254" autocomplete="email" value="${escapeText(currentAccount?.email || '')}"></label><label>Topic<select name="topic">${topics.map((t) => `<option${t === topic ? ' selected' : ''}>${t}</option>`).join('')}</select></label><label>Message<textarea name="message" required minlength="10" maxlength="3000" rows="5"></textarea></label><button class="button button-dark" type="submit">Send message ↗</button><p class="modal-note" id="contact-status" role="status"></p></form>`);
    $('#contact-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget, status = $('#contact-status'), f = Object.fromEntries(new FormData(form));
      status.textContent = 'Sending…';
      try {
        await api('/api/contact', { method: 'POST', body: JSON.stringify(f) });
        form.innerHTML = '<p><strong>Thank you!</strong> Your message has been received. We will reply to the email address you gave.</p><button type="button" class="button button-dark" id="contact-done">Close</button>';
        $('#contact-done').addEventListener('click', closeModal);
      } catch (error) { status.textContent = error.message; }
    });
  }

  // ---------- personalised home feed (requirement 9) ----------
  const PREF_KEY = 'dodoo-prefs';
  function onboardingModal() {
    const prefs = readJson(PREF_KEY, {}) || {};
    const has = (list, v) => (list || []).includes(v);
    modal(`<div class="eyebrow">WELCOME TO DODOO <span>✳</span></div><h2>Let’s make Dodoo yours</h2><p>Three quick questions so we can show you the right things. Your answers stay on this device.</p><form class="modal-form" id="prefs-form"><fieldset class="choice-grid"><legend>Which pets do you love?</legend>${[['DOG', 'Dogs'], ['CAT', 'Cats'], ['BIRD', 'Birds'], ['SMALL_ANIMAL', 'Small animals']].map(([v, l]) => `<label><input type="checkbox" name="species" value="${v}" ${has(prefs.species, v) ? 'checked' : ''}> ${l}</label>`).join('')}</fieldset><label>Your city<input name="city" maxlength="100" value="${escapeText(prefs.city || '')}" placeholder="e.g. Colombo"></label><fieldset class="choice-grid"><legend>What brings you here?</legend>${[['adopt', 'Adopting a pet'], ['care', 'Finding a vet or groomer'], ['health', 'Pet health advice'], ['shop', 'Food & supplies']].map(([v, l]) => `<label><input type="checkbox" name="interests" value="${v}" ${has(prefs.interests, v) ? 'checked' : ''}> ${l}</label>`).join('')}</fieldset><div class="modal-actions"><button class="button button-dark" type="submit">Show me my Dodoo <span>↗</span></button><button class="button" type="button" id="prefs-skip">Skip</button></div></form>`);
    $('#prefs-skip').addEventListener('click', () => { localStorage.setItem(PREF_KEY, JSON.stringify({ skipped: true })); closeModal(); loadFeed(); });
    $('#prefs-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      localStorage.setItem(PREF_KEY, JSON.stringify({ species: fd.getAll('species'), city: String(fd.get('city') || '').trim(), interests: fd.getAll('interests') }));
      closeModal(); loadFeed(); $('#for-you')?.scrollIntoView();
    });
  }
  const SPECIES_WORD = { DOG: 'Dog', CAT: 'Cat', BIRD: 'Bird', SMALL_ANIMAL: 'Small animal', REPTILE: 'Reptile', OTHER: 'Pet' };
  function ageText(iso) {
    if (!iso) return '';
    const months = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / (30.44 * 864e5)));
    if (months < 12) return `${months} month${months === 1 ? '' : 's'} old`;
    const years = Math.floor(months / 12);
    return `${years} year${years === 1 ? '' : 's'} old`;
  }
  function feedSection() {
    let section = $('#for-you');
    if (!section) {
      section = document.createElement('section');
      section.id = 'for-you'; section.className = 'section-wrap section-space'; section.setAttribute('aria-labelledby', 'for-you-title');
      $('.quick-links')?.after(section);
    }
    return section;
  }
  async function loadFeed() {
    const prefs = readJson(PREF_KEY, null);
    // First-time visitors see a small, skippable card (not a popup) inviting them to personalise.
    if (!prefs && !currentAccount) {
      const section = feedSection();
      section.innerHTML = `<div class="personalise-card"><div><div class="eyebrow">NEW HERE? <span>✳</span></div><h2 id="for-you-title">Make Dodoo <em>yours</em></h2><p>Tell us which pets you love and where you live — we’ll show the right pets, vets and reads first. Takes 10 seconds.</p></div><div class="modal-actions"><button type="button" class="button button-dark" id="personalise-yes">Personalise <span>↗</span></button><button type="button" class="button" id="personalise-no">No thanks</button></div></div>`;
      $('#personalise-yes').addEventListener('click', onboardingModal);
      $('#personalise-no').addEventListener('click', () => { localStorage.setItem(PREF_KEY, JSON.stringify({ skipped: true })); loadFeed(); });
      return;
    }
    const params = new URLSearchParams();
    if (prefs?.species?.length) params.set('species', prefs.species.join(','));
    if (prefs?.city) params.set('city', prefs.city);
    if (prefs?.interests?.length) params.set('interests', prefs.interests.join(','));
    let feed;
    try { feed = (await api(`/api/feed?${params}`)).data; } catch { return; }
    const imgOk = (u) => typeof u === 'string' && /^https:\/\/images\.unsplash\.com\//.test(u);
    const small = (u) => u.replace(/([?&])w=\d+/, '$1w=600');
    const attr = (v) => escapeText(v).replace(/"/g, '&quot;');
    const feedCard = ({ href, img, alt, tag, tone, title, sub, icon }) => `<a class="feed-card" href="${attr(href)}">${imgOk(img) ? `<img src="${attr(small(img))}" alt="${attr(alt || '')}" loading="lazy">` : `<span class="feed-card-ph" aria-hidden="true">${icon}</span>`}<span class="feed-tag feed-tag-${tone}">${tag}</span><strong>${escapeText(title)}</strong><small>${escapeText(sub)}</small></a>`;
    const cards = [
      ...feed.listings.map((l) => feedCard({ href: '#adoption', img: l.pet.photoKeys?.[0], alt: `${l.pet.name}, looking for a home`, tag: 'ADOPT', tone: 'adopt', title: `Meet ${l.pet.name}`, sub: [l.pet.breed || SPECIES_WORD[l.pet.species], ageText(l.pet.birthDate), l.city].filter(Boolean).join(' · '), icon: '🐾' })),
      ...feed.providers.map((p) => feedCard({ href: '#care', tag: 'CARE', tone: 'care', title: p.name, sub: `${p.type.replaceAll('_', ' ').toLowerCase()} · ${p.city}`, icon: '🩺' })),
      ...feed.articles.map((a) => feedCard({ href: `/articles/${encodeURIComponent(a.slug)}`, img: a.coverImageUrl, alt: a.coverImageAlt, tag: a.category, tone: 'read', title: a.title, sub: 'Read the article', icon: '📖' })),
      ...feed.products.map((p) => feedCard({ href: '#shop', img: p.imageKeys?.[0], alt: p.name, tag: 'SHOP', tone: 'shop', title: p.name, sub: formatPrice(p.priceMinor, p.currency), icon: '🛍️' }))
    ];
    const section = feedSection();
    section.innerHTML = cards.length ? `<div class="section-heading"><div><div class="eyebrow">PICKED FOR YOU <span>✳</span></div><h2 id="for-you-title">For <em>you</em></h2><p class="sample-note">Based on ${escapeText(feed.basedOn)}${feed.city ? ` · ${escapeText(feed.city)}` : ''}</p></div><button type="button" class="text-link" id="edit-prefs">Change my interests <span>↗</span></button></div><div class="feed-grid">${cards.join('')}</div>` : '';
    $('#edit-prefs')?.addEventListener('click', onboardingModal);
  }

  // ---------- site search ----------
  const SEARCH_ROUTES = [
    [/vet|care|clinic|hospital|groom|board|doctor|centre|center|near/, '#care'],
    [/shop|treat|food|bed|toy|buy|order|cart|bag|lead|collar/, '#shop'],
    [/article|read|blog|guide|disease|tick|vaccin|learn/, '#articles'],
    [/health|sick|ill|symptom|vomit|assistant|ask/, '#health'],
    [/adopt|rescue|puppy|kitten|dog|cat|new friend|home for/, '#adoption'],
    [/my pet|profile|add pet|account/, '#pets']
  ];
  function searchModal() {
    modal(`<div class="eyebrow">FIND YOUR DODOO <span>✳</span></div><h2>What are you looking for?</h2><form class="modal-form" id="site-search"><label>Search pets, care, articles or shop<input name="q" data-autofocus placeholder="Try “adoption” or “vet”"></label><button class="button button-dark" type="submit">Search <span>↗</span></button><p class="modal-status" id="search-status" role="status" aria-live="polite"></p></form>`);
    $('#site-search').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('input', e.currentTarget).value.toLowerCase().trim();
      const hit = SEARCH_ROUTES.find(([re]) => re.test(q));
      if (!hit) { $('#search-status').textContent = 'Nothing matched. Try “adoption”, “vet”, “articles” or “shop”.'; return; }
      closeModal(); location.hash = hit[1]; $(hit[1])?.focus?.();
    });
  }

  // ---------- global click handling ----------
  document.addEventListener('click', (e) => {
    const save = e.target.closest('[data-save]');
    if (save) {
      const p = pets[+save.dataset.save]; if (!p) return;
      const key = saveKey(p);
      saved = saved.includes(key) ? saved.filter((x) => x !== key) : [...saved, key];
      localStorage.setItem('dodoo-saved', JSON.stringify(saved)); paintSaved();
      showToast(saved.includes(key) ? `${p.name} saved for later` : `${p.name} removed from saved`);
      return;
    }
    const inquiry = e.target.closest('[data-inquire]');
    if (inquiry) { inquire(+inquiry.dataset.inquire); return; }
    const cityBtn = e.target.closest('[data-city]');
    if (cityBtn) { $('#location-input').value = cityBtn.dataset.city; searchCare({ q: cityBtn.dataset.city }, `near ${cityBtn.dataset.city}`); return; }
    const ownPet = e.target.closest('[data-pet]');
    if (ownPet) { petDetailModal(ownPet.dataset.pet); return; }
    const prod = e.target.closest('[data-product]');
    if (prod) { addToCart(+prod.dataset.product); return; }
    const actionEl = e.target.closest('[data-action]');
    const action = actionEl?.dataset.action;
    if (action && actionEl.tagName === 'A') e.preventDefault();
    if (action === 'account') accountModal();
    if (action === 'cart') cartModal();
    if (action === 'search') searchModal();
    if (action === 'health') healthModal();
    if (action === 'contact') contactModal(actionEl.dataset.topic);
    if (action === 'add-pet') petModal();
    if (action === 'password-reset') passwordResetModal();
    if (action === 'location') {
      if (!navigator.geolocation) { showToast('Location search isn’t available in this browser.'); return; }
      $('.care-result').textContent = 'Getting your location… (allow location access if your browser asks)';
      navigator.geolocation.getCurrentPosition(
        (pos) => searchCare({ lat: pos.coords.latitude.toFixed(4), lng: pos.coords.longitude.toFixed(4) }, 'nearest to you'),
        (err) => {
          const why = err.code === 1
            ? 'Location access is blocked. Click the location/lock icon in the address bar → allow Location, then try again. On Windows also check Settings → Privacy & security → Location.'
            : 'We couldn’t get your location from this device.';
          $('.care-result').innerHTML = `${escapeText(why)} Or pick a city: ${['Colombo', 'Kandy', 'Galle', 'Dehiwala'].map((c) => `<button type="button" class="text-link light-link" data-city="${c}">${c}</button>`).join(' ')}`;
        },
        { timeout: 15000, maximumAge: 300000, enableHighAccuracy: false }
      );
    }
    if (e.target.closest('.main-nav a')) { $('.main-nav').classList.remove('open'); $('.menu-toggle').setAttribute('aria-expanded', 'false'); }
    // "Add your pet" quick link opens the form; the nav "My pets" link just scrolls (to the section).
    if (e.target.closest('.quick-links a[href="#pets"]')) petModal();
  });

  $('#care-search').addEventListener('submit', (e) => {
    e.preventDefault();
    const place = $('#location-input').value.trim();
    if (place.length < 2) { $('#location-input').focus(); return; }
    searchCare({ q: place }, `near ${place}`);
  });

  $('#newsletter-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget, field = $('#newsletter-email'), status = $('.newsletter-status');
    status.textContent = 'Sending confirmation…';
    try {
      await api('/api/newsletter', { method: 'POST', body: JSON.stringify({ email: field.value }) });
      status.textContent = 'Check your inbox to confirm your subscription.'; form.reset();
    } catch (error) { status.textContent = error.message || 'Subscription is unavailable right now.'; }
  });
  const NEWSLETTER_MESSAGES = {
    confirmed: 'You’re subscribed — lovely!',
    invalid: 'That confirmation link expired. Please sign up again.',
    unsubscribed: 'You’ve been unsubscribed. Sorry to see you go!',
    'unsubscribe-invalid': 'That unsubscribe link is not valid. Please use the link from your latest email.'
  };
  const n = new URLSearchParams(location.search).get('newsletter');
  if (n && NEWSLETTER_MESSAGES[n]) { $('.newsletter-status').textContent = NEWSLETTER_MESSAGES[n]; $('.newsletter')?.scrollIntoView(); }

  $('.menu-toggle').addEventListener('click', (e) => {
    const open = $('.main-nav').classList.toggle('open');
    e.currentTarget.setAttribute('aria-expanded', String(open));
    e.currentTarget.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  });

  // Coming back from PayHere. The order is only marked paid when PayHere's server notification arrives.
  const orderParam = new URLSearchParams(location.search).get('order');
  if (orderParam === 'cancelled') showToast('Payment cancelled — your bag is still here.');
  else if (orderParam && orderParam === localStorage.getItem('dodoo-pending-order')) {
    cart = []; localStorage.removeItem('dodoo-pending-order');
    showToast('Thank you! We’ll confirm your order as soon as PayHere tells us the payment went through.');
  }

  paintSaved();
  drawOwnedPets([]);
  updateCart();
  const openAdminFromHash = () => { if (location.hash === '#admin' && isStaff() && !$('#modal-root .modal')) adminModal(); };
  window.addEventListener('hashchange', openAdminFromHash);
  loadAccount().then(() => {
    loadFeed();
    openAdminFromHash();
  });
})();
