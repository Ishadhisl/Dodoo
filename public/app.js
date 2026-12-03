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
    const isJson = typeof options.body === 'string';
    const response = await fetch(url, { cache: 'no-store', ...options, headers: { ...(isJson ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(result.message || result.error || 'Something went wrong. Please try again.'), { status: response.status, fields: result.fields || null });
    return result;
  }

  // ---------- broken photos become a paw placeholder ----------
  const PAW = '<svg class="icon" aria-hidden="true"><use href="#i-paw"/></svg>';
  function pawPlaceholder(img) {
    if (!(img instanceof HTMLImageElement) || img.dataset.fallback) return;
    img.dataset.fallback = '1';
    const ph = document.createElement('span');
    ph.className = 'photo-placeholder'; ph.setAttribute('role', 'img'); ph.setAttribute('aria-label', img.alt || 'No photo available'); ph.innerHTML = PAW;
    img.replaceWith(ph);
  }
  document.addEventListener('error', (e) => pawPlaceholder(e.target), true);
  // photos that already failed before this script started
  document.querySelectorAll('img').forEach((img) => { if (img.complete && img.naturalWidth === 0 && img.src) pawPlaceholder(img); });

  // ---------- dialogs (D-11) ----------
  let lastFocus = null;
  const modalCleanups = [];
  const runCleanups = () => { modalCleanups.splice(0).forEach((fn) => { try { fn(); } catch { /* ignore */ } }); };
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function modal(content) {
    runCleanups();
    const root = $('#modal-root');
    if (!root.firstChild) lastFocus = document.activeElement;
    const titled = content.replace('<h2>', '<h2 id="modal-title">');
    root.innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1"><button type="button" class="modal-close" aria-label="Close dialog"><svg class="icon" aria-hidden="true"><use href="#i-close"/></svg></button>${titled}</section></div>`;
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
    runCleanups();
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
      button.classList.toggle('saved', on); button.setAttribute('aria-pressed', String(on)); button.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-heart"/></svg>';
    });
  }

  // ---------- cart (D-17) ----------
  let cart = readJson('dodoo-cart', []);
  // Older versions stored [{name, price}] in dollars: drop anything that isn't the current shape.
  if (!Array.isArray(cart) || cart.some((i) => typeof i?.priceMinor !== 'number' || typeof i?.qty !== 'number')) cart = [];
  function updateCart() {
    const count = cart.reduce((n, i) => n + i.qty, 0);
    const badge = $('.cart-count'); badge.textContent = count; badge.dataset.count = String(count);
    $('.cart-button').setAttribute('aria-label', `Shopping bag, ${count} ${count === 1 ? 'item' : 'items'}`);
    localStorage.setItem('dodoo-cart', JSON.stringify(cart));
  }
  function addToCart(index) {
    const p = products[index]; if (!p) return;
    const key = p.id || `sample:${p.name}`;
    const line = cart.find((i) => i.key === key);
    const stock = typeof p.stock === 'number' ? p.stock : null;       // samples have no stock number
    if (stock !== null && stock < 1) { showToast(`${p.name} is out of stock.`); return; }
    const cap = stock === null ? 20 : Math.min(20, stock);
    if (line) { if (line.qty >= cap) { showToast(`Only ${cap} available.`); return; } line.qty += 1; line.maxQty = cap; }
    else cart.push({ key, name: p.name, priceMinor: p.priceMinor, currency: p.currency, qty: 1, ...(stock === null ? {} : { maxQty: cap }) });
    updateCart();
    showToast(`${p.name} added to your bag`);
  }
  // Prices and stock are re-read from the server every time the bag opens, so the bag never shows stale numbers.
  async function refreshCart() {
    if (!cart.some((i) => !i.key.startsWith('sample:'))) return '';
    try {
      const { data } = await api('/api/products');
      const byId = new Map(data.map((p) => [p.id, p]));
      const notes = [];
      cart = cart.filter((i) => {
        if (i.key.startsWith('sample:')) return true;
        const p = byId.get(i.key);
        if (!p || p.stockQuantity < 1) { notes.push(`${i.name} is no longer available and was removed.`); return false; }
        if (p.priceMinor !== i.priceMinor) { notes.push(`The price of ${i.name} is now ${formatPrice(p.priceMinor, p.currency)}.`); i.priceMinor = p.priceMinor; }
        if (i.qty > p.stockQuantity) { notes.push(`Only ${p.stockQuantity} of ${i.name} left, so we lowered the quantity.`); i.qty = p.stockQuantity; }
        i.maxQty = Math.min(20, p.stockQuantity);
        return true;
      });
      updateCart();
      return notes.join(' ');
    } catch { return ''; }
  }
  async function cartModal(skipRefresh) {
    const note = skipRefresh === true ? '' : await refreshCart();
    if (!cart.length) {
      modal(`<div class="eyebrow">A VERY GOOD BAG <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Your little finds</h2>${note ? `<p class="modal-note" role="status">${escapeText(note)}</p>` : ''}<div class="empty-state">Your bag's taking a little nap. Find something lovely in the shop.</div><a class="button button-dark" href="#shop" id="shop-link">Browse the shop <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></a>`);
      $('#shop-link').addEventListener('click', closeModal);
      return;
    }
    const totals = cart.reduce((t, i) => ({ ...t, [i.currency]: (t[i.currency] || 0) + i.priceMinor * i.qty }), {});
    const rows = cart.map((i, idx) => `<article class="cart-row"><div><strong>${escapeText(i.name)}</strong><span>${escapeText(formatPrice(i.priceMinor * i.qty, i.currency))}</span></div><div class="qty"><button type="button" data-qty="${idx}" data-delta="-1" aria-label="One less ${escapeText(i.name)}"><svg class="icon" aria-hidden="true"><use href="#i-minus"/></svg></button><span aria-label="Quantity">${i.qty}</span><button type="button" data-qty="${idx}" data-delta="1" aria-label="One more ${escapeText(i.name)}"><svg class="icon" aria-hidden="true"><use href="#i-plus"/></svg></button><button type="button" class="cart-remove" data-remove="${idx}">Remove</button></div></article>`).join('');
    const dialog = modal(`<div class="eyebrow">A VERY GOOD BAG <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Your little finds</h2>${note ? `<p class="modal-note" role="status">${escapeText(note)}</p>` : ''}<div class="care-list">${rows}</div><p><strong>Items: ${Object.entries(totals).map(([c, m]) => escapeText(formatPrice(m, c))).join(' + ')}</strong><br><small>Free delivery all over Sri Lanka.</small></p><p class="modal-note">${currentAccount ? 'You pay securely on PayHere (cards, eZ Cash, mCash, bank transfer). Dodoo never sees your card details.' : 'Only signed-in customers can buy. You will be asked to sign in or create an account first, and your bag stays here.'}</p><button type="button" class="button button-dark" id="checkout-button">${currentAccount ? 'Continue to checkout' : 'Sign in to check out'} <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button>`);
    dialog.addEventListener('click', (e) => {
      const q = e.target.closest('[data-qty]'), r = e.target.closest('[data-remove]');
      if (q) {
        const line = cart[+q.dataset.qty]; line.qty += +q.dataset.delta;
        if (line.qty < 1) cart.splice(+q.dataset.qty, 1);
        else { const cap = line.maxQty || 20; if (line.qty > cap) showToast(`Only ${cap} available.`); line.qty = Math.min(line.qty, cap); }
        updateCart(); cartModal(true);
      }
      if (r) { cart.splice(+r.dataset.remove, 1); updateCart(); cartModal(true); }
    });
    $('#checkout-button').addEventListener('click', checkoutModal);
  }

  // ---------- checkout with PayHere ----------
  const LK_MOBILE = /^(?:\+94|0)7\d{8}$/;
  // Lines of the bag that the shop can no longer supply (read fresh from the shop). Nothing is reserved: stock is confirmed when payment is received.
  async function stockIssues() {
    try {
      const { data } = await api('/api/products');
      const byId = new Map(data.map((p) => [p.id, p]));
      return cart.map((i, idx) => {
        if (i.key.startsWith('sample:')) return null;
        const p = byId.get(i.key), stock = p ? p.stockQuantity : 0;
        if (!p || stock < 1) return { idx, name: i.name, stock: 0 };
        return i.qty > stock ? { idx, name: i.name, stock } : null;
      }).filter(Boolean);
    } catch { return []; }
  }
  async function checkoutModal() {
    if (cart.some((i) => i.key.startsWith('sample:'))) { showToast('Sample products can’t be ordered. Remove them from your bag first.'); return; }
    if (!currentAccount) { requireSignIn('Sign in to check out.', checkoutModal); return; }
    let rates = [];
    try { rates = (await api('/api/delivery-rates')).data; } catch { /* handled below */ }
    if (!rates.length) { showToast('Delivery is not available right now. Please try again later.'); return; }
    const currency = cart[0].currency;
    const subtotal = cart.reduce((n, i) => n + i.priceMinor * i.qty, 0);
    const issues = await stockIssues();
    const issuesHtml = issues.length ? `<div class="bag-issues" role="alert"><p><strong>Please fix your bag before paying:</strong></p><ul>${issues.map((x) => `<li>${escapeText(x.name)}: ${x.stock ? `only ${x.stock} left` : 'out of stock'} ${x.stock ? `<button type="button" class="text-link" data-fix="${x.idx}" data-use="${x.stock}">Use ${x.stock}</button> ` : ''}<button type="button" class="cart-remove" data-drop="${x.idx}">Remove</button></li>`).join('')}</ul></div>` : '';
    const dlg = modal(`<div class="eyebrow">ALMOST THERE <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Delivery details</h2>${issuesHtml}<form class="modal-form" id="checkout-form" novalidate><label>First name<input name="firstName" required maxlength="60" autocomplete="given-name"></label><label>Last name<input name="lastName" required maxlength="60" autocomplete="family-name"></label><label>Mobile number (we call this if there is a delivery problem)<input name="phone" required type="tel" inputmode="tel" autocomplete="tel" placeholder="077 123 4567"></label><label>Delivery address<input name="address" required maxlength="200" autocomplete="street-address" placeholder="House no, street"></label><label>District<select name="district" required><option value="">Choose your district</option>${rates.map((r) => `<option value="${escapeText(r.district)}">${escapeText(r.district)}</option>`).join('')}</select></label><label>City / town<input name="city" required maxlength="80" autocomplete="address-level2"></label><label>Postal code (optional)<input name="postalCode" inputmode="numeric" maxlength="10" autocomplete="postal-code"></label><dl class="checkout-summary"><div><dt>Items</dt><dd>${escapeText(formatPrice(subtotal, currency))}</dd></div><div><dt>Delivery</dt><dd id="fee-line">Free</dd></div><div><dt><strong>Total</strong></dt><dd><strong id="total-line">${escapeText(formatPrice(subtotal, currency))}</strong></dd></div></dl><button class="button button-dark" type="submit"${issues.length ? ' disabled' : ''}>Pay with PayHere <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button><p class="modal-status" id="checkout-status" role="status" aria-live="polite"></p></form><p class="modal-note">Free delivery all over Sri Lanka. Prices are checked again on our server, and stock is confirmed when your payment is received.</p>`);
    const form = $('#checkout-form'), status = $('#checkout-status');
    // Fix a bag line that the shop can no longer supply, then check again.
    dlg.addEventListener('click', (e) => {
      const use = e.target.closest('[data-fix]'), drop = e.target.closest('[data-drop]');
      if (!use && !drop) return;
      if (use) { const line = cart[+use.dataset.fix]; if (line) { line.qty = +use.dataset.use; line.maxQty = +use.dataset.use; } }
      else cart.splice(+drop.dataset.drop, 1);
      updateCart();
      if (cart.length) checkoutModal(); else cartModal(true);
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const button = $('button[type="submit"]', form), f = Object.fromEntries(new FormData(form));
      for (const k of ['firstName', 'lastName', 'address', 'city']) if (!String(f[k] || '').trim()) { status.textContent = 'Please fill in every field.'; form.elements[k].focus(); return; }
      if (!LK_MOBILE.test(String(f.phone).replace(/[\s-]/g, ''))) { status.textContent = 'Enter a Sri Lankan mobile number such as 077 123 4567.'; form.elements.phone.focus(); return; }
      if (!f.district) { status.textContent = 'Choose your district.'; form.elements.district.focus(); return; }
      if (f.postalCode && !/^\d+$/.test(f.postalCode)) { status.textContent = 'Postal code can only have digits.'; form.elements.postalCode.focus(); return; }
      if (!f.postalCode) delete f.postalCode;
      // PayHere ties its merchant secret to the address of the shop. From any other address (e.g. localhost) it answers "Unauthorized payment request".
      if (pageData.appOrigin && pageData.appOrigin !== location.origin) { status.textContent = `Payments only work when the shop is opened at ${pageData.appOrigin}. Please open that address and try again.`; return; }
      button.disabled = true; status.textContent = 'Preparing your order…';
      try {
        const { data } = await api('/api/orders', { method: 'POST', body: JSON.stringify({ items: cart.map((i) => ({ productId: i.key, quantity: i.qty })), shipping: f }) });
        const pay = document.createElement('form');
        pay.method = 'POST'; pay.action = data.checkout.action; pay.hidden = true;
        for (const [k, v] of Object.entries(data.checkout.fields)) { const input = document.createElement('input'); input.type = 'hidden'; input.name = k; input.value = v; pay.append(input); }
        document.body.append(pay); pay.submit();
      } catch (error) { status.textContent = error.message; button.disabled = false; }
    });
  }
  const ORDER_TEXT = { PENDING: 'Waiting for payment', PAID: 'Paid', PROCESSING: 'Packing your order', SHIPPED: 'Shipped', DELIVERED: 'Delivered', CANCELLED: 'Cancelled', REFUNDED: 'Refunded' };
  async function ordersModal() {
    modal(`<div class="eyebrow">YOUR ORDERS <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>My orders</h2><p id="orders-status">Loading…</p><div class="inbox-list" id="orders-list"></div>`);
    try {
      const { data } = await api('/api/orders');
      const list = $('#orders-list'); if (!list) return;
      $('#orders-status').textContent = data.length ? '' : 'No orders yet.';
      // "Unpaid" = still waiting for payment, or cancelled before it was ever paid. Nothing was charged by Dodoo for those.
      const unpaid = (o) => o.status === 'PENDING' || (o.status === 'CANCELLED' && !o.paidAt);
      const card = (o) => {
        const a = o.shippingAddress || {};
        const where = [[a.firstName, a.lastName].filter(Boolean).join(' '), a.address, [a.city, a.postalCode].filter(Boolean).join(' '), a.district].filter(Boolean).join(', ');
        const note = unpaid(o) ? '<p class="modal-note">Not paid. Nothing was charged by Dodoo.</p>'
          : o.status === 'PAID' ? '<p class="modal-note">Payment received. We will pack it soon.</p>'
          : o.status === 'CANCELLED' ? '<p class="modal-note">This order was cancelled and nothing is being sent.</p>' : '';
        return `<article class="inbox-item${unpaid(o) ? ' order-muted' : ''}"><strong>Order ${escapeText(o.id.slice(-8).toUpperCase())}</strong> <span class="status-pill status-${escapeText(o.status.toLowerCase())}">${escapeText(unpaid(o) && o.status === 'CANCELLED' ? 'Cancelled (not paid)' : (ORDER_TEXT[o.status] || o.status))}</span><small> · ${escapeText(new Date(o.createdAt).toLocaleDateString())}</small><p>${o.items.map((i) => `${escapeText(i.productName)} × ${i.quantity}`).join('<br>')}</p><small>Delivery: ${o.shippingMinor ? escapeText(formatPrice(o.shippingMinor, o.currency)) : 'Free'}</small><br><strong>${escapeText(formatPrice(o.totalMinor, o.currency))}</strong>${where ? `<p>Deliver to: ${escapeText(where)}${a.phone ? ` · ${escapeText(a.phone)}` : ''}</p>` : ''}${note}${o.trackingNumber ? `<p>Shipped with ${escapeText(o.carrier || 'courier')}. Tracking number: <strong>${escapeText(o.trackingNumber)}</strong></p>` : ''}</article>`;
      };
      const paid = data.filter((o) => !unpaid(o)), others = data.filter(unpaid);
      list.innerHTML = paid.map(card).join('') + (others.length ? `<details class="unpaid-group"><summary>Unpaid / cancelled (${others.length})</summary>${others.map(card).join('')}</details>` : '');
    } catch (error) { $('#orders-status').textContent = error.message; }
  }

  // ---------- account ----------
  function drawOwnedPets(all = []) {
    const dash = $('#pets-dashboard'); if (!dash) return;
    dash.innerHTML = all.map((p) => `<button type="button" class="owned-pet" data-pet="${escapeText(p.id)}" aria-label="Open ${escapeText(p.name)}'s profile"><span aria-hidden="true">${p.photos && p.photos[0] ? `<img src="${escapeText(p.photos[0])}" alt="" width="48" height="48">` : '<svg class="icon" aria-hidden="true"><use href="#i-paw"/></svg>'}</span><div><strong>${escapeText(p.name)}</strong><small>${escapeText([p.species, p.breed].filter(Boolean).join(' · '))}</small></div></button>`).join('') + `<button type="button" class="add-pet-card" data-action="add-pet"><span aria-hidden="true"><svg class="icon" aria-hidden="true"><use href="#i-plus"/></svg></span>Add a pet</button>`;
  }
  async function loadAccount() {
    try {
      const data = await api('/api/auth/get-session');
      currentAccount = data?.user || null;
    } catch { currentAccount = null; }
    const adminLink = $('.admin-link'); if (adminLink) adminLink.hidden = !isStaff();
    const label = $('.account-label');
    if (label) label.textContent = currentAccount?.name?.split(' ')[0] || 'My account';
    if (!currentAccount) { drawOwnedPets([]); return; }
    try { drawOwnedPets((await api('/api/pets')).data || []); } catch { drawOwnedPets([]); }
  }

  function accountModal(mode = 'signin', note = '') {
    if (currentAccount) {
      modal(`<div class="eyebrow">YOUR DODOO ACCOUNT <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Hello, ${escapeText(currentAccount.name || 'friend')}.</h2><p>${escapeText(currentAccount.email)}</p><p id="notif-summary" class="modal-note">Checking for messages…</p><div class="modal-actions">${isStaff() ? '<a class="button button-dark" href="/admin">Admin dashboard</a>' : ''}<button type="button" class="button button-dark" id="inbox-button">My listings &amp; inquiries <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button><button type="button" class="button" id="orders-button">My orders</button><button type="button" class="button" id="signout-button">Sign out</button></div>`);
      $('#orders-button').addEventListener('click', ordersModal);
      api('/api/notifications').then((r) => { const s = $('#notif-summary'); if (s) s.textContent = r.unread ? `You have ${r.unread} new notification${r.unread === 1 ? '' : 's'}.` : 'No new notifications.'; }).catch(() => { const s = $('#notif-summary'); if (s) s.textContent = ''; });
      $('#inbox-button').addEventListener('click', inboxModal);
      $('#signout-button').addEventListener('click', async () => { await fetch('/api/auth/sign-out', { method: 'POST' }); currentAccount = null; await loadAccount(); closeModal(); showToast('You’re signed out.'); });
      return;
    }
    const signup = mode === 'signup';
    const links = signup
      ? `<div class="account-links"><button class="account-link" type="button" data-account-mode="signin">Already have an account? <strong>Sign in</strong><span aria-hidden="true"><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button></div>`
      : `<div class="account-links"><button class="account-link" type="button" data-action="password-reset">Forgot your password?<strong>Reset it</strong><span aria-hidden="true"><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button><button class="account-link account-link-accent" type="button" data-account-mode="signup">New to Dodoo?<strong>Create an account</strong><span aria-hidden="true"><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button></div>`;
    modal(`<div class="eyebrow">WELCOME TO DODOO <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>${signup ? 'Make room for more love.' : "Let's make their day."}</h2><p>${note ? escapeText(note) : signup ? 'Create a secure account to keep all their little things in one happy place.' : 'Sign in to see your pets, saved listings, and reminders.'}</p><form class="modal-form" id="account-form" data-mode="${signup ? 'signup' : 'signin'}">${signup ? '<label>Your name<input name="name" required maxlength="80" autocomplete="name" placeholder="Your name"></label>' : ''}<label>Email address<input name="email" type="email" required autocomplete="email" placeholder="you@example.com"></label><label>Password<input name="password" type="password" required minlength="8" maxlength="128" autocomplete="${signup ? 'new-password' : 'current-password'}" placeholder="At least 8 characters"></label><button class="button button-dark" type="submit">${signup ? 'Create account' : 'Sign in'} <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button><p class="modal-status" id="account-status" role="status" aria-live="polite"></p></form>${links}<p class="modal-note">${signup ? 'We’ll send a verification email — check your spam folder if it doesn’t arrive.' : 'Your pet profiles stay private to your account.'}</p>`);
    $$('[data-account-mode]').forEach((b) => b.addEventListener('click', () => accountModal(b.dataset.accountMode)));
    $('#account-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget, button = $('button[type="submit"]', form), status = $('#account-status');
      button.disabled = true; button.textContent = 'Please wait…'; status.textContent = '';
      const data = Object.fromEntries(new FormData(form));
      try {
        await api(form.dataset.mode === 'signup' ? '/api/auth/sign-up/email' : '/api/auth/sign-in/email', { method: 'POST', body: JSON.stringify({ ...data, callbackURL: location.origin }) });
        if (form.dataset.mode === 'signup') {
          modal(`<div class="eyebrow">ONE LITTLE LAST STEP <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Check your email</h2><p>We sent a verification link to <strong>${escapeText(data.email)}</strong>. Open the link to activate your account.</p><p class="mailpit-note">It can take a minute. If you can’t find it, check your spam folder. <strong>Already signed up with this email before?</strong> We don’t send a second link when you sign up again. Go back and <em>sign in</em> instead: if the email isn’t verified yet, we’ll send a new link. (Local testing without a real email setup? The email is in Mailpit at <strong>localhost:8025</strong>.)</p><button class="button button-dark" type="button" id="back-to-signin">Back to sign in</button>`);
          $('#back-to-signin').addEventListener('click', () => accountModal('signin'));
          return;
        }
        closeModal(); await loadAccount(); showToast('You’re signed in. Welcome back!');
        if (afterSignIn) { const next = afterSignIn; afterSignIn = null; next(); } else if (isStaff()) location.assign('/admin');
      } catch (error) {
        // Better Auth answers "Invalid origin" when the page was opened from an address Dodoo does not trust (an old http:// bookmark, a LAN address...).
        status.textContent = /invalid origin/i.test(error.message || '')
          ? 'This page is opened from an address Dodoo does not recognise. Please open https://dodoo.local:3000 and try again.'
          : error.status === 403 && /verif/i.test(error.message)
          ? 'Your email isn’t verified yet. We just sent a new verification link to your inbox — open it (check spam too), then sign in again.'
          : (error.message || 'Sign-in is not available right now.');
        button.disabled = false; button.innerHTML = `${signup ? 'Create account' : 'Sign in'} <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span>`;
      }
    });
  }
  let afterSignIn = null;
  const isStaff = () => ['ADMIN', 'MODERATOR'].includes(currentAccount?.role);
  function requireSignIn(why, next) { afterSignIn = next; accountModal('signin', why); }

  function passwordResetModal() {
    modal(`<div class="eyebrow">A FRESH START <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Reset your password</h2><p>We’ll email you a secure reset link. Resetting signs you out on every other device.</p><form class="modal-form" id="reset-form"><label>Email address<input type="email" name="email" required autocomplete="email" placeholder="you@example.com"></label><button class="button button-dark" type="submit">Send reset link <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button><p class="modal-status" id="reset-status" role="status" aria-live="polite"></p></form><button class="text-link reset-back" type="button" data-action="account">Back to sign in</button>`);
    $('#reset-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget, button = $('button[type="submit"]', form), status = $('#reset-status');
      button.disabled = true; status.textContent = 'Sending…';
      try {
        await api('/api/auth/request-password-reset', { method: 'POST', body: JSON.stringify({ email: new FormData(form).get('email'), redirectTo: `${location.origin}/reset-password` }) });
        modal(`<div class="eyebrow">CHECK YOUR EMAIL <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>If that email is registered…</h2><p>A password reset link is on its way.</p><button class="button button-dark" type="button" id="reset-back-signin">Back to sign in</button>`);
        $('#reset-back-signin').addEventListener('click', () => accountModal('signin'));
      } catch (error) { status.textContent = error.message || 'Could not send a reset link just now.'; button.disabled = false; }
    });
  }

  // ---------- forms: inline validation + photo pickers (shared by every pet / rehome form) ----------
  // The rules below mirror lib/pet-input.ts. The server checks everything again.
  const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const MAX_PHOTOS = 5;
  const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
  const PRICE_RE = /(?:^|[^a-z0-9])(?:rs\.?|lkr|රු\.?)\s*\d/i;
  const NO_PRICE = 'Please remove prices. Adoption on Dodoo is free.';
  const FIELD_ALIAS = { birthMonth: 'birthYear', birthDay: 'birthYear', birthDate: 'birthYear' };
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const SPECIES_OPTIONS = [['DOG', 'Dog'], ['CAT', 'Cat'], ['BIRD', 'Bird'], ['SMALL_ANIMAL', 'Small animal'], ['REPTILE', 'Reptile'], ['OTHER', 'Other']];
  const SEX_LABEL = { MALE: 'Male', FEMALE: 'Female', UNKNOWN: 'Not sure' };
  const noAngle = (s) => !/[<>]/.test(s);
  function normalizeLkMobile(value) {
    const c = String(value).replace(/[\s-]/g, '');
    return /^(?:\+94|0)7\d{8}$/.test(c) ? `+94${c.slice(c.startsWith('+94') ? 3 : 1)}` : null;
  }
  const fieldBox = (name, label, control, hint = '') => `<label>${label}${control}${hint ? `<small class="field-hint">${hint}</small>` : ''}<small class="field-error" id="err-${name}" role="alert"></small></label>`;
  const SVG_PLUS = '<svg class="icon" aria-hidden="true"><use href="#i-plus"/></svg>';
  const SVG_CLOSE = '<svg class="icon" aria-hidden="true"><use href="#i-close"/></svg>';
  const SVG_ARROW = '<svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg>';

  function setFieldError(form, rawName, message) {
    const name = FIELD_ALIAS[rawName] || rawName;
    const out = form.querySelector(`#err-${name}`);
    const control = form.querySelector(`[name="${name}"]`);
    if (out) out.textContent = message || '';
    if (control) {
      if (message) { control.setAttribute('aria-invalid', 'true'); control.setAttribute('aria-describedby', `err-${name}`); }
      else control.removeAttribute('aria-invalid');
    }
  }
  // Shows { fieldName: message } under the fields, focuses the first invalid one. Returns true when there is nothing to show.
  function showErrors(form, errors) {
    $$('.field-error', form).forEach((s) => { s.textContent = ''; });
    $$('[aria-invalid]', form).forEach((c) => c.removeAttribute('aria-invalid'));
    const entries = Object.entries(errors || {});
    for (const [name, message] of entries) setFieldError(form, name, message);
    const bad = $('[aria-invalid="true"]', form);
    if (bad) { bad.focus(); return false; }
    if (entries.length) { const st = $('.modal-status', form); if (st) st.textContent = entries[0][1]; return false; }
    return true;
  }
  // An error disappears as soon as the user edits that field.
  function liveClear(form) {
    const clear = (e) => { if (e.target.name && e.target.type !== 'file') setFieldError(form, e.target.name, ''); };
    form.addEventListener('input', clear);
    form.addEventListener('change', clear);
  }
  const formValues = (form) => { const o = {}; for (const [k, v] of new FormData(form)) if (typeof v === 'string') o[k] = v.trim(); return o; };
  // Disables the submit button while sending; server field errors are shown inline, anything else in the status line.
  async function withSubmit(form, work) {
    const button = $('button[type="submit"]', form), status = $('.modal-status', form);
    if (button) button.disabled = true;
    if (status) status.textContent = '';
    try { return await work(); }
    catch (error) {
      if (error.fields) showErrors(form, error.fields);
      else if (status) status.textContent = error.message || 'Something went wrong. Please try again.';
      return undefined;
    } finally { if (button) button.disabled = false; }
  }

  function birthFields(pet, { approximate = false } = {}) {
    const now = new Date().getFullYear();
    const d = pet && pet.birthDate ? new Date(pet.birthDate) : null;
    const cy = d ? d.getUTCFullYear() : undefined, cm = d ? d.getUTCMonth() + 1 : undefined;
    const cd = d && !(approximate && d.getUTCDate() === 1) ? d.getUTCDate() : undefined;
    const sel = (v, cur) => (cur !== undefined && String(v) === String(cur) ? ' selected' : '');
    const years = Array.from({ length: 41 }, (_, i) => now - i);
    return `<fieldset class="date-fields"><legend>${approximate ? 'Approximate birth date' : 'Birth date, if known'}</legend><div class="date-row"><select name="birthYear" aria-label="Year"><option value="">Year</option>${years.map((v) => `<option${sel(v, cy)}>${v}</option>`).join('')}</select><select name="birthMonth" aria-label="Month"><option value="">Month</option>${MONTH_NAMES.map((m, i) => `<option value="${i + 1}"${sel(i + 1, cm)}>${m}</option>`).join('')}</select><select name="birthDay" aria-label="Day"><option value="">${approximate ? 'Day (optional)' : 'Day'}</option>${Array.from({ length: 31 }, (_, i) => `<option${sel(i + 1, cd)}>${i + 1}</option>`).join('')}</select></div><small class="field-error" id="err-birthYear" role="alert"></small></fieldset>`;
  }
  // Days that do not exist in the chosen month are switched off.
  function wireBirthDays(form) {
    const sync = () => {
      const y = +form.birthYear.value, m = +form.birthMonth.value, dayEl = form.birthDay;
      const max = y && m ? new Date(y, m, 0).getDate() : 31;
      [...dayEl.options].forEach((o) => { if (o.value) { o.disabled = +o.value > max; o.hidden = +o.value > max; } });
      if (+dayEl.value > max) dayEl.value = '';
    };
    form.birthYear.addEventListener('change', sync); form.birthMonth.addEventListener('change', sync); sync();
  }
  function birthProblem(v, required) {
    const any = v.birthYear || v.birthMonth || v.birthDay;
    if (required) { if (!v.birthYear) return 'Choose the year.'; if (!v.birthMonth) return 'Choose the month.'; }
    else if (any && !(v.birthYear && v.birthMonth && v.birthDay)) return 'Pick the year, month and day, or leave all three empty.';
    if (!any) return '';
    const y = +v.birthYear, m = +v.birthMonth, dd = +v.birthDay || 1;
    if (new Date(Date.UTC(y, m - 1, dd)).getUTCMonth() !== m - 1) return 'That day doesn’t exist in this month.';
    if (new Date(Date.UTC(y, m - 1, dd)) > new Date()) return 'Birth date can’t be in the future.';
    if (y < new Date().getFullYear() - 40) return 'Birth date can’t be more than 40 years ago.';
    return '';
  }
  const birthIso = (v) => (v.birthYear && v.birthMonth && v.birthDay ? `${v.birthYear}-${String(v.birthMonth).padStart(2, '0')}-${String(v.birthDay).padStart(2, '0')}` : null);

  function petFormFields(pet = {}, { rehome = false } = {}) {
    const opt = (v, label, cur) => `<option value="${v}"${cur === v ? ' selected' : ''}>${label}</option>`;
    const sexes = rehome ? '<option value="">Choose…</option>' : '';
    const weight = pet.weightKg === null || pet.weightKg === undefined ? '' : String(Number(pet.weightKg));
    return `${fieldBox('name', rehome ? 'Pet’s name' : 'Pet’s name', `<input name="name" autocomplete="off" placeholder="e.g. Milo" value="${escapeText(pet.name || '')}">`)}
      ${fieldBox('species', 'Species', `<select name="species"><option value="">Choose one</option>${SPECIES_OPTIONS.map(([v, l]) => opt(v, l, pet.species)).join('')}</select>`)}
      ${fieldBox('breed', 'Breed, if known', `<input name="breed" autocomplete="off" value="${escapeText(pet.breed || '')}">`)}
      ${fieldBox('sex', 'Sex', `<select name="sex">${sexes}${opt('MALE', 'Male', pet.sex)}${opt('FEMALE', 'Female', pet.sex)}${opt('UNKNOWN', 'Not sure', rehome ? pet.sex : (pet.sex || 'UNKNOWN'))}</select>`)}
      ${birthFields(pet, { approximate: rehome })}
      ${fieldBox('weightKg', 'Weight in kg, if known', `<input name="weightKg" inputmode="decimal" autocomplete="off" placeholder="e.g. 12.5" value="${escapeText(weight)}">`)}`;
  }
  function petFieldErrors(v) {
    const e = {};
    if (!v.name) e.name = 'Enter a name.';
    else if (v.name.length > 80) e.name = 'Use 80 characters or fewer.';
    else if (!noAngle(v.name)) e.name = 'A name can’t contain < or >.';
    if (!v.species) e.species = 'Choose a species.';
    if (v.breed && v.breed.length > 100) e.breed = 'Breed must be 100 characters or fewer.';
    else if (v.breed && !noAngle(v.breed)) e.breed = 'Breed can’t contain < or >.';
    if (v.weightKg) {
      if (!/^\d+(\.\d{1,2})?$/.test(v.weightKg)) e.weightKg = 'Enter the weight as a number with at most 2 decimals, e.g. 12.5.';
      else if (+v.weightKg < 0.01) e.weightKg = 'Weight must be more than 0.';
      else if (+v.weightKg > 500) e.weightKg = 'Weight must be 500 kg or less.';
    }
    return e;
  }

  // Photo picker for a NEW record: choose files, see thumbnails, upload after the record exists.
  function photoPickerHtml({ min = 0, max = MAX_PHOTOS, label = 'Photos' } = {}) {
    return `<div class="photo-field"><span class="field-label">${label} ${min ? `(at least ${min}, up to ${max})` : `(optional, up to ${max})`}</span><div class="photo-picker" data-max="${max}"><ul class="photo-thumbs" aria-label="Chosen photos"></ul><label class="button photo-add">${SVG_PLUS} Add photos<input type="file" name="photos" class="sr-file" accept="image/jpeg,image/png,image/webp" multiple></label><span class="photo-count" aria-live="polite"></span></div><small class="field-error" id="err-photos" role="alert"></small></div>`;
  }
  function wirePhotoPicker(form) {
    const box = $('.photo-picker', form), max = +box.dataset.max;
    const input = $('input[type=file]', box), list = $('.photo-thumbs', box), count = $('.photo-count', box), add = $('.photo-add', box);
    const items = [];
    const draw = () => {
      list.innerHTML = items.map((it, i) => `<li class="photo-thumb"><img src="${escapeText(it.url)}" alt="Photo ${i + 1}"><button type="button" class="photo-remove" data-rm="${i}" aria-label="Remove photo ${i + 1}">${SVG_CLOSE}</button></li>`).join('');
      count.textContent = `${items.length} / ${max}`;
      add.hidden = items.length >= max;
    };
    input.addEventListener('change', () => {
      const problems = [];
      for (const file of [...input.files]) {
        if (items.length >= max) { problems.push(`You can add up to ${max} photos.`); break; }
        if (!PHOTO_TYPES.includes(file.type)) { problems.push(`${file.name}: use a JPG, PNG or WebP photo.`); continue; }
        if (file.size > MAX_PHOTO_BYTES) { problems.push(`${file.name} is over 5 MB. Please choose a smaller one.`); continue; }
        items.push({ file, url: URL.createObjectURL(file) });
      }
      input.value = '';
      setFieldError(form, 'photos', problems.join(' '));
      draw();
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rm]'); if (!b) return;
      const [gone] = items.splice(+b.dataset.rm, 1); URL.revokeObjectURL(gone.url);
      setFieldError(form, 'photos', ''); draw();
    });
    modalCleanups.push(() => items.forEach((i) => URL.revokeObjectURL(i.url)));
    draw();
    return { files: () => items.map((i) => i.file), count: () => items.length };
  }

  // Photo manager for an EXISTING record: every add / remove is sent to the server straight away.
  function photoManagerHtml(max = MAX_PHOTOS, label = 'Photos') {
    return `<div class="photo-field"><span class="field-label">${label}</span><div class="photo-manager" data-max="${max}"><ul class="photo-thumbs" aria-label="Current photos"></ul><label class="button photo-add">${SVG_PLUS} Add photos<input type="file" class="sr-file" accept="image/jpeg,image/png,image/webp" multiple></label><span class="photo-count" aria-live="polite"></span></div><p class="modal-status photo-status" role="status" aria-live="polite"></p></div>`;
  }
  function wirePhotoManager(root, { photos, uploadUrl, min = 0, onChange }) {
    const box = $('.photo-manager', root), max = +box.dataset.max;
    const list = $('.photo-thumbs', box), count = $('.photo-count', box), add = $('.photo-add', box), input = $('input[type=file]', box), status = $('.photo-status', root);
    let current = [...photos];
    const draw = () => {
      list.innerHTML = current.map((u, i) => `<li class="photo-thumb"><img src="${escapeText(u)}" alt="Photo ${i + 1}"><button type="button" class="photo-remove" data-rm="${i}" aria-label="Remove photo ${i + 1}">${SVG_CLOSE}</button></li>`).join('');
      count.textContent = `${current.length} / ${max}`;
      add.hidden = current.length >= max;
      if (onChange) onChange(current);
    };
    input.addEventListener('change', async () => {
      const files = [...input.files]; input.value = '';
      for (const [i, file] of files.entries()) {
        if (current.length >= max) { status.textContent = `You can add up to ${max} photos.`; break; }
        if (!PHOTO_TYPES.includes(file.type)) { status.textContent = `${file.name}: use a JPG, PNG or WebP photo.`; continue; }
        if (file.size > MAX_PHOTO_BYTES) { status.textContent = `${file.name} is over 5 MB. Please choose a smaller one.`; continue; }
        status.textContent = `Uploading photo ${i + 1} of ${files.length}…`;
        try {
          const fd = new FormData(); fd.append('file', file);
          current = (await api(uploadUrl, { method: 'POST', body: fd })).data.photos; draw(); status.textContent = '';
        } catch (error) { status.textContent = `${file.name}: ${error.message}`; }
      }
    });
    list.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rm]'); if (!b) return;
      if (min && current.length <= min) { status.textContent = `Keep at least ${min} photo${min > 1 ? 's' : ''}. Add another one first.`; return; }
      if (b.dataset.confirm !== 'yes') { b.dataset.confirm = 'yes'; b.classList.add('confirm'); b.setAttribute('aria-label', 'Tap again to remove this photo'); status.textContent = 'Tap the red button again to remove this photo.'; return; }
      try { current = (await api(uploadUrl, { method: 'DELETE', body: JSON.stringify({ url: current[+b.dataset.rm] }) })).data.photos; draw(); status.textContent = ''; }
      catch (error) { status.textContent = error.message; }
    });
    draw();
  }

  // ---------- pets: private profiles ("My pets") ----------
  function petModal() {
    // Ask for sign-in first so nothing typed is lost.
    if (!currentAccount) { requireSignIn('Sign in first to save a private pet profile.', petModal); return; }
    const dialog = modal(`<div class="eyebrow">YOUR LITTLE COMPANION <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Add your pet</h2><p>Start a happy little home for all their important details. Only you can see it.</p><form class="modal-form" id="pet-form" novalidate>${petFormFields()}${fieldBox('description', 'About them, if you like', '<textarea name="description" rows="3" placeholder="Favourite toy, quirks, routine…"></textarea>')}${photoPickerHtml({ min: 0 })}<button class="button button-dark" type="submit">Save pet <span aria-hidden="true">${SVG_ARROW}</span></button><p class="modal-status" id="pet-status" role="status" aria-live="polite"></p></form><p class="modal-note">Giving a pet away? <button type="button" class="text-link" data-open-rehome>Use Rehome a pet in Adoption.</button> Your private profile is never shown in Adoption.</p>`);
    const form = $('#pet-form');
    wireBirthDays(form); liveClear(form);
    const picker = wirePhotoPicker(form);
    $('[data-open-rehome]', dialog).addEventListener('click', () => rehomeModal());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = formValues(form), errors = petFieldErrors(v);
      if (v.description && v.description.length > 4000) errors.description = 'Keep this under 4000 characters.';
      const bp = birthProblem(v, false); if (bp) errors.birthYear = bp;
      if (!showErrors(form, errors)) return;
      await withSubmit(form, async () => {
        const body = { name: v.name, species: v.species, sex: v.sex || 'UNKNOWN', ...(v.breed ? { breed: v.breed } : {}), ...(v.weightKg ? { weightKg: Number(v.weightKg) } : {}), ...(v.description ? { description: v.description } : {}), ...(birthIso(v) ? { birthDate: new Date(`${birthIso(v)}T00:00:00Z`).toISOString() } : {}) };
        const { data: pet } = await api('/api/pets', { method: 'POST', body: JSON.stringify(body) });
        const failures = [], files = picker.files();
        for (const [i, file] of files.entries()) {
          $('#pet-status').textContent = `Uploading photo ${i + 1} of ${files.length}…`;
          try { const fd = new FormData(); fd.append('file', file); await api(`/api/pets/${encodeURIComponent(pet.id)}/photo`, { method: 'POST', body: fd }); }
          catch (error) { failures.push(`Photo ${i + 1} (${file.name}): ${error.message}`); }
        }
        await loadAccount();
        if (!failures.length) { closeModal(); showToast(`${pet.name} is part of your Dodoo family!`); return; }
        // The pet is saved. Say exactly which photos failed and where to add them again.
        modal(`<div class="eyebrow">ALMOST THERE <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>${escapeText(pet.name)} is saved</h2><p>Some photos could not be uploaded:</p><ul class="problem-list">${failures.map((f) => `<li>${escapeText(f)}</li>`).join('')}</ul><p>You can add them again from ${escapeText(pet.name)}’s profile.</p><div class="modal-actions"><button type="button" class="button button-dark" id="open-new-pet">Open ${escapeText(pet.name)}’s profile</button></div>`);
        $('#open-new-pet').addEventListener('click', () => petDetailModal(pet.id));
      });
    });
  }

  async function petDetailModal(id) {
    let pet;
    try { pet = (await api(`/api/pets/${encodeURIComponent(id)}`)).data; } catch (error) { showToast(error.message); return; }
    const vaccines = Array.isArray(pet.vaccinations) ? pet.vaccinations : [];
    const today = new Date().toISOString().slice(0, 10);
    const reminders = pet.reminders.map((r) => `<li><label><input type="checkbox" data-reminder="${escapeText(r.id)}" ${r.completedAt ? 'checked' : ''}> ${escapeText(new Date(r.dueAt).toLocaleDateString())} — ${escapeText(r.title)}</label> <button type="button" class="cart-remove" data-del-reminder="${escapeText(r.id)}">Delete</button></li>`).join('');
    const dialog = modal(`<div class="eyebrow">${escapeText(pet.species.replace('_', ' '))} <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>${escapeText(pet.name)}</h2>
      <h3>Photos</h3>${photoManagerHtml(MAX_PHOTOS, 'Up to 5 photos, JPG, PNG or WebP')}
      <h3>Details</h3>
      <form class="modal-form" id="pet-details-form" novalidate>${petFormFields(pet)}${fieldBox('description', 'About them', `<textarea name="description" rows="3">${escapeText(pet.description || '')}</textarea>`)}<button class="button button-dark" type="submit">Save details</button><p class="modal-status" role="status" aria-live="polite"></p></form>
      <div class="modal-actions"><a class="button button-dark" href="/api/pets/${encodeURIComponent(pet.id)}/export" download>Download health record (PDF) <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></a></div>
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
      <p class="modal-note">Giving a pet away? <button type="button" class="text-link" id="open-rehome">Use Rehome a pet in Adoption.</button></p>
      <button type="button" class="cart-remove" id="archive-pet">Archive ${escapeText(pet.name)}'s profile</button>`);
    wirePhotoManager(dialog, { photos: pet.photos || [], uploadUrl: `/api/pets/${encodeURIComponent(id)}/photo`, onChange: () => loadAccount() });
    const details = $('#pet-details-form');
    wireBirthDays(details); liveClear(details);
    details.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = formValues(details), errors = petFieldErrors(v);
      if (v.description && v.description.length > 4000) errors.description = 'Keep this under 4000 characters.';
      const bp = birthProblem(v, false); if (bp) errors.birthYear = bp;
      if (!showErrors(details, errors)) return;
      await withSubmit(details, async () => {
        await api(`/api/pets/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name: v.name, species: v.species, sex: v.sex || 'UNKNOWN', breed: v.breed || null, weightKg: v.weightKg ? Number(v.weightKg) : null, description: v.description || null, birthDate: birthIso(v) ? new Date(`${birthIso(v)}T00:00:00Z`).toISOString() : null }) });
        await loadAccount(); showToast('Details saved.'); petDetailModal(id);
      });
    });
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
      } catch (error) { status.textContent = (error.fields && Object.values(error.fields)[0]) || error.message; }
    });
    $('#open-rehome').addEventListener('click', () => rehomeModal());
    $('#archive-pet').addEventListener('click', async (e) => {
      if (e.currentTarget.dataset.confirm !== 'yes') { e.currentTarget.dataset.confirm = 'yes'; e.currentTarget.textContent = 'Tap again to archive this profile.'; return; }
      try { await api(`/api/pets/${encodeURIComponent(id)}`, { method: 'DELETE' }); closeModal(); await loadAccount(); showToast(`${pet.name}'s profile was archived.`); } catch (error) { showToast(error.message); }
    });
  }

  // ---------- adoption: "Rehome a pet" (its own record, reviewed by staff) ----------
  const triOptions = (cur) => `<option value="">Choose…</option>${[['YES', 'Yes'], ['NO', 'No'], ['UNSURE', 'Not sure']].map(([v, l]) => `<option value="${v}"${cur === v ? ' selected' : ''}>${l}</option>`).join('')}`;
  const triFromBool = (b) => (b === true ? 'YES' : b === false ? 'NO' : b === null ? 'UNSURE' : '');
  function rehomeFieldErrors(v, { consent }) {
    const e = petFieldErrors(v);
    if (!v.sex) e.sex = 'Choose male, female or not sure.';
    const bp = birthProblem(v, true); if (bp) e.birthYear = bp;
    if (!v.title) e.title = 'Enter a title.';
    else if (v.title.length < 5) e.title = 'Title needs at least 5 characters.';
    else if (v.title.length > 120) e.title = 'Title must be 120 characters or fewer.';
    else if (!noAngle(v.title)) e.title = 'Title can’t contain < or >.';
    else if (PRICE_RE.test(v.title)) e.title = NO_PRICE;
    if (!v.story) e.story = 'Tell their story.';
    else if (v.story.length < 30) e.story = 'Please write at least 30 characters.';
    else if (v.story.length > 6000) e.story = 'Keep the story under 6000 characters.';
    else if (PRICE_RE.test(v.story)) e.story = NO_PRICE;
    if (v.adoptionDetails && v.adoptionDetails.length > 3000) e.adoptionDetails = 'Keep this under 3000 characters.';
    else if (v.adoptionDetails && PRICE_RE.test(v.adoptionDetails)) e.adoptionDetails = NO_PRICE;
    if (!v.city || v.city.length < 2) e.city = 'Enter the city.';
    else if (v.city.length > 100) e.city = 'City must be 100 characters or fewer.';
    else if (!/^[\p{L}][\p{L}\s.\-]*$/u.test(v.city)) e.city = 'Use letters only (no digits or symbols).';
    if (!v.contactPhone) e.contactPhone = 'Enter a mobile number.';
    else if (!normalizeLkMobile(v.contactPhone)) e.contactPhone = 'Enter a Sri Lankan mobile number, e.g. 071 234 5678.';
    if (!v.neutered) e.neutered = 'Choose Yes, No or Not sure.';
    if (!v.vaccinated) e.vaccinated = 'Choose Yes, No or Not sure.';
    if (consent && !v.consent) e.consent = 'Please confirm the statement to continue.';
    return e;
  }
  function rehomeModal(listing) {
    if (!currentAccount) { requireSignIn('Sign in first, then tell us about the pet you are rehoming.', () => rehomeModal(listing)); return; }
    const editing = !!listing, pet = (listing && listing.pet) || {};
    const live = editing && ['PUBLISHED', 'PAUSED'].includes(listing.status);
    const dialog = modal(`<div class="eyebrow">A NEW CHAPTER <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>${editing ? 'Edit your listing' : 'Rehome a pet'}</h2><p>Adoption on Dodoo is free. Our team reviews every listing before it goes live. This is a separate listing: your private “My pets” profiles are never shown here.</p>${live ? '<p class="warn-note" role="note"><strong>Heads up:</strong> saving changes (or changing photos) sends this listing back for review. It stays hidden until our team approves it again.</p>' : ''}${editing && listing.status === 'REMOVED' ? '<p class="warn-note" role="note">Saving sends this listing to our team for review again.</p>' : ''}
      <form class="modal-form" id="rehome-form" novalidate>
        <h4>About the pet</h4>${petFormFields(pet, { rehome: true })}
        <h4>Health</h4>${fieldBox('neutered', 'Neutered / spayed?', `<select name="neutered">${triOptions(editing ? triFromBool(listing.neutered) : '')}</select>`)}${fieldBox('vaccinated', 'Vaccinated?', `<select name="vaccinated">${triOptions(editing ? triFromBool(listing.vaccinated) : '')}</select>`)}
        <h4>The listing</h4>${fieldBox('title', 'Title', `<input name="title" autocomplete="off" placeholder="${escapeText(pet.name || 'Milo')} is looking for a family" value="${escapeText(listing ? listing.title : '')}">`)}${fieldBox('story', 'Their story', `<textarea name="story" rows="5" placeholder="Personality, routine, who they get on with, why they need a new home…">${escapeText(listing ? listing.story : '')}</textarea>`)}${fieldBox('adoptionDetails', 'Anything the new family should know (optional)', `<textarea name="adoptionDetails" rows="3" placeholder="Food, medicine, home check, how to meet…">${escapeText((listing && listing.adoptionDetails) || '')}</textarea>`)}${fieldBox('city', 'City or town', `<input name="city" autocomplete="address-level2" placeholder="e.g. Colombo" value="${escapeText(listing ? listing.city : '')}">`)}
        <h4>Your contact</h4>${fieldBox('contactPhone', 'Mobile number', `<input name="contactPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="071 234 5678" value="${escapeText((listing && listing.contactPhone) || '')}">`, 'Only you and Dodoo staff can see this number. It is never shown to visitors.')}
        <h4>Photos</h4>${editing ? photoManagerHtml(MAX_PHOTOS, 'Photos (at least 1)') : photoPickerHtml({ min: 1, label: 'Photos' })}
        ${editing ? '' : `<label class="check"><input type="checkbox" name="consent"><span>I am the owner or legal caregiver, I am not selling this animal, and I agree to Dodoo staff reviewing this listing.</span><small class="field-error" id="err-consent" role="alert"></small></label>`}
        <button class="button button-dark" type="submit">${editing ? 'Save and send for review' : 'Send for review'} <span aria-hidden="true">${SVG_ARROW}</span></button><p class="modal-status" id="rehome-status" role="status" aria-live="polite"></p>
      </form>`);
    const form = $('#rehome-form');
    wireBirthDays(form); liveClear(form);
    const picker = editing ? null : wirePhotoPicker(form);
    if (editing) wirePhotoManager(dialog, { photos: pet.photos || [], uploadUrl: `/api/adoption/${encodeURIComponent(listing.id)}/photo`, min: 1 });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = formValues(form), errors = rehomeFieldErrors(v, { consent: !editing });
      if (picker && picker.count() < 1) errors.photos = 'Add at least 1 photo.';
      if (!showErrors(form, errors)) return;
      await withSubmit(form, async () => {
        const body = { name: v.name, species: v.species, sex: v.sex, breed: v.breed || null, weightKg: v.weightKg ? Number(v.weightKg) : null, birthYear: +v.birthYear, birthMonth: +v.birthMonth, birthDay: v.birthDay ? +v.birthDay : null, title: v.title, story: v.story, adoptionDetails: v.adoptionDetails || null, city: v.city, contactPhone: v.contactPhone, neutered: v.neutered, vaccinated: v.vaccinated };
        if (editing) {
          await api(`/api/adoption/${encodeURIComponent(listing.id)}`, { method: 'PATCH', body: JSON.stringify(body) });
          showToast('Saved. Our team will review the changes.');
        } else {
          const fd = new FormData();
          fd.append('data', JSON.stringify({ ...body, consent: true }));
          picker.files().forEach((f) => fd.append('photos', f));
          await api('/api/rehome', { method: 'POST', body: fd });
          showToast('Thank you! We’ll review the listing and let you know when it’s live.');
        }
        inboxModal();
      });
    });
  }

  // Adoption card detail: gallery, story, facts and "Ask about X".
  const yesNo = (b) => (b === true ? 'Yes' : b === false ? 'No' : 'Not sure');
  function adoptionDetailModal(index) {
    const pet = pets[index]; if (!pet) return;
    const photos = pet.photos && pet.photos.length ? pet.photos : (pet.img ? [pet.img] : []);
    const real = !!pet.listingId;
    const gallery = photos.length
      ? `<div class="gallery"><img class="gallery-main" src="${escapeText(photos[0])}" alt="${escapeText(pet.name)}, photo 1">${photos.length > 1 ? `<div class="gallery-thumbs">${photos.map((u, i) => `<button type="button" data-g="${i}" aria-label="Show photo ${i + 1}"${i === 0 ? ' aria-current="true"' : ''}><img src="${escapeText(u)}" alt=""></button>`).join('')}</div>` : ''}</div>`
      : `<div class="gallery"><span class="photo-placeholder" role="img" aria-label="No photo yet">${PAW}</span></div>`;
    const facts = real ? `<dl class="facts"><div><dt>Sex</dt><dd>${escapeText(SEX_LABEL[pet.sex] || 'Not sure')}</dd></div><div><dt>Neutered</dt><dd>${yesNo(pet.neutered)}</dd></div><div><dt>Vaccinated</dt><dd>${yesNo(pet.vaccinated)}</dd></div><div><dt>Where</dt><dd>${escapeText(pet.city || '')}</dd></div></dl>` : '';
    const dialog = modal(`<div class="eyebrow">${escapeText(pet.tag)} <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>${escapeText(pet.name)}</h2><p class="modal-note">${escapeText(pet.meta)}</p>${gallery}${real ? `<p class="story">${escapeText(pet.story || '')}</p>${facts}` : '<p class="modal-note">This is an illustrative sample, not a real listing.</p>'}<div class="modal-actions"><button type="button" class="button button-dark" id="detail-ask">Ask about ${escapeText(pet.name)} <span aria-hidden="true">${SVG_ARROW}</span></button></div>`);
    $('#detail-ask', dialog).addEventListener('click', () => inquire(index));
    dialog.addEventListener('click', (e) => {
      const b = e.target.closest('[data-g]'); if (!b) return;
      $('.gallery-main', dialog).src = photos[+b.dataset.g];
      $$('[data-g]', dialog).forEach((x) => x.removeAttribute('aria-current')); b.setAttribute('aria-current', 'true');
    });
  }

  // ---------- adoption inquiries (D-02) ----------
  function inquire(index) {
    const pet = pets[index]; if (!pet) return;
    if (!pet.listingId) {
      modal(`<div class="eyebrow">A NEW FRIEND? <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>${escapeText(pet.name)} is a sample</h2><p>The pets shown here are illustrative samples, so there is no caregiver to contact yet. Real listings will appear here once caregivers publish them.</p><button type="button" class="button button-dark" id="sample-ok">Got it</button>`);
      $('#sample-ok').addEventListener('click', closeModal);
      return;
    }
    if (!currentAccount) { requireSignIn(`Sign in to send a message about ${pet.name}.`, () => inquire(index)); return; }
    modal(`<div class="eyebrow">A NEW FRIEND? <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Ask about ${escapeText(pet.name)}</h2><p>Your message, name and email (${escapeText(currentAccount.email)}) will be sent to ${escapeText(pet.name)}’s caregiver so they can reply to you.</p><form class="modal-form" id="inquiry-form"><label>A little about you<textarea name="message" required minlength="20" maxlength="3000" placeholder="Tell them about your home and why ${escapeText(pet.name)} caught your eye…"></textarea></label><button class="button button-dark" type="submit">Send inquiry <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button><p class="modal-status" id="inquiry-status" role="status" aria-live="polite"></p></form>`);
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

  // ---------- my listings (status, edit, pause, withdraw, inquiries) ----------
  const LISTING_STATUS = { PENDING_REVIEW: 'Waiting for review', PUBLISHED: 'Live', PAUSED: 'Paused', ADOPTED: 'Adopted', REMOVED: 'Needs changes', DRAFT: 'Draft' };
  function listingCardHtml(l) {
    const thumb = l.pet.photos && l.pet.photos[0] ? `<img class="listing-thumb" src="${escapeText(l.pet.photos[0])}" alt="">` : `<span class="listing-thumb photo-placeholder" aria-hidden="true">${PAW}</span>`;
    const rehome = l.pet.profileKind === 'REHOME';
    const id = escapeText(l.id);
    const btn = (act, label, cls = '') => `<button type="button" class="button ${cls}" data-act="${act}" data-listing="${id}">${label}</button>`;
    const actions = [];
    if (rehome && ['PENDING_REVIEW', 'PUBLISHED', 'PAUSED', 'REMOVED'].includes(l.status)) actions.push(btn('edit', l.status === 'REMOVED' ? 'Edit &amp; resubmit' : 'Edit', 'button-dark'));
    if (l.status === 'PUBLISHED') actions.push(btn('pause', 'Pause'));
    if (l.status === 'PAUSED') actions.push(btn('resume', 'Resume'));
    if (!rehome && l.status === 'REMOVED') actions.push('<button type="button" class="button button-dark" data-act="new">Rehome a pet</button>');
    if (l.status !== 'ADOPTED') actions.push(btn('withdraw', l.status === 'REMOVED' ? 'Remove from my list' : 'Withdraw', 'danger'));
    const inquiries = l.inquiries.length ? l.inquiries.map((q) => `<div class="inbox-item"><strong>${escapeText(q.adopter.name)}</strong> · <a href="mailto:${encodeURIComponent(q.adopter.email)}">${escapeText(q.adopter.email)}</a><small> · ${escapeText(new Date(q.updatedAt).toLocaleDateString())} · ${escapeText(q.status.toLowerCase())}</small><p>${escapeText(q.message)}</p>${['PUBLISHED', 'PAUSED'].includes(l.status) ? `<button type="button" class="text-link" data-adopted="${id}" data-inquiry="${escapeText(q.id)}" data-who="${escapeText(q.adopter.name)}" data-pet-name="${escapeText(l.pet.name)}">${escapeText(q.adopter.name)} adopted ${escapeText(l.pet.name)} — transfer the profile ${SVG_ARROW}</button>` : ''}</div>`).join('') : '<small>No inquiries yet.</small>';
    return `<article class="inbox-item listing-card"><div class="listing-head">${thumb}<div><strong>${escapeText(l.pet.name)} · ${escapeText(l.title)}</strong><br><span class="status-chip chip-${escapeText(l.status.toLowerCase())}">${escapeText(LISTING_STATUS[l.status] || l.status)}</span></div></div>${l.rejectionReason ? `<p class="reject-note" role="note"><strong>${l.status === 'REMOVED' ? 'Please fix this:' : 'Note:'}</strong> ${escapeText(l.rejectionReason)}</p>` : ''}${l.status === 'PENDING_REVIEW' ? '<p class="modal-note">Our team is reviewing it. It is not public yet.</p>' : ''}${actions.length ? `<div class="modal-actions">${actions.join('')}</div>` : ''}${inquiries}</article>`;
  }
  async function inboxModal() {
    modal(`<div class="eyebrow">YOUR LISTINGS <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Listings &amp; inquiries</h2><div class="modal-actions"><button type="button" class="button button-dark" id="inbox-rehome">Rehome a pet</button></div><p id="inbox-status" aria-live="polite">Loading…</p><div class="inbox-list" id="inbox-list"></div>`);
    $('#inbox-rehome').addEventListener('click', () => rehomeModal());
    try {
      const { data } = await api('/api/adoption/mine');
      const list = $('#inbox-list'), status = $('#inbox-status');
      if (!list) return;
      if (!data.length) { status.textContent = 'You have no adoption listings yet. Use “Rehome a pet” to give a pet a new home.'; return; }
      status.textContent = 'Your listings and the people who wrote to you. Reply to them by email.';
      list.innerHTML = data.map(listingCardHtml).join('');
      list.addEventListener('click', async (e) => {
        const act = e.target.closest('[data-act]');
        if (act) {
          const l = data.find((x) => x.id === act.dataset.listing), name = act.dataset.act;
          if (name === 'new') { rehomeModal(); return; }
          if (name === 'edit') { rehomeModal(l); return; }
          if (name === 'withdraw' && act.dataset.confirm !== 'yes') { act.dataset.confirm = 'yes'; act.textContent = 'Tap again to confirm'; return; }
          try {
            if (name === 'withdraw') { await api(`/api/adoption/${encodeURIComponent(l.id)}`, { method: 'DELETE' }); showToast('Listing withdrawn.'); }
            else { await api(`/api/adoption/${encodeURIComponent(l.id)}`, { method: 'PATCH', body: JSON.stringify({ action: name }) }); showToast(name === 'pause' ? 'Listing paused.' : 'Listing is live again.'); }
            inboxModal();
          } catch (error) { showToast(error.message); }
          return;
        }
        const b = e.target.closest('[data-adopted]'); if (!b) return;
        if (b.dataset.confirm !== 'yes') { b.dataset.confirm = 'yes'; b.textContent = `Confirm: move ${b.dataset.petName}'s profile to ${b.dataset.who}? Tap again.`; return; }
        try { await api(`/api/adoption/${encodeURIComponent(b.dataset.adopted)}/complete`, { method: 'POST', body: JSON.stringify({ inquiryId: b.dataset.inquiry }) }); showToast(`${b.dataset.petName} now lives in ${b.dataset.who}'s account.`); await loadAccount(); inboxModal(); }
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
    return `<article class="care-card" data-care="${i}" tabindex="0"><div class="care-card-head"><strong>${escapeText(p.name)}</strong><span class="status status-${escapeText(s.status)}">${escapeText(s.label)}</span></div><span>${p.distanceKm != null ? `<span class="distance">${escapeText(p.distanceKm)} km away</span> · ` : ''}${escapeText(TYPE_LABEL[p.type] || 'Care')} · ${escapeText(p.address)}</span>${p.services?.length ? `<span>${escapeText(p.services.join(', '))}</span>` : ''}${s.today ? `<span>Today: ${escapeText(s.today)}</span>` : ''}<details><summary>Opening hours</summary>${hoursHtml(p.openingHours)}</details><span class="care-links">${p.phone ? `<a href="tel:${escapeText(p.phone.replace(/[^+\d]/g, ''))}">📞 ${escapeText(p.phone)}</a>` : ''}${hasPoint ? `<a href="${mapsDirections(p, origin)}" target="_blank" rel="noopener noreferrer">Directions in Google Maps <svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></a>` : ''}</span></article>`;
  }

  async function careModal(results = [], place = '', origin = null) {
    const withPoints = results.filter((p) => p.latitude != null && p.longitude != null);
    const list = results.map((p, i) => careCard(p, i, origin)).join('');
    const dialog = modal(`<div class="eyebrow">GOOD CARE, CLOSE BY <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>${results.length ? 'Care around you' : (origin ? 'Vet clinics near you' : `Vet clinics ${escapeText(place)}`)}</h2><p>${results.length ? `Verified providers ${escapeText(place)}. “Open now” uses Sri Lanka time and the hours we have on file, so please call ahead.` : `${origin ? 'We don’t have any Dodoo-verified clinics within 25 km of your location yet.' : `We don’t have verified providers ${escapeText(place)} yet.`} Here is what Google Maps shows for veterinary clinics ${origin ? 'near you' : escapeText(place)}:</p><iframe class="care-map care-map-google" title="Veterinary clinics on Google Maps" loading="lazy" referrerpolicy="no-referrer" src="${googleVetEmbed(place, origin)}"></iframe><p><a class="button button-dark" href="${googleVetSearch(place, origin)}" target="_blank" rel="noopener noreferrer">Open in Google Maps <svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></a></p><p class="modal-note">These results come from Google Maps and are not verified by Dodoo. Call ahead to confirm opening hours.`}</p>${withPoints.length ? '<div id="care-map" class="care-map" role="region" aria-label="Map of care centers"></div>' : ''}${list ? `<div class="care-list">${list}</div>` : ''}${results.length ? '<p class="modal-note">Map © OpenStreetMap contributors. Only providers verified by Dodoo are listed. Dodoo does not take bookings — please call the provider.</p>' : ''}`);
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
        const icon = L.divIcon({ className: '', html: `<span class="map-pin map-pin-${status}"><svg class="icon" aria-hidden="true"><use href="#i-paw"/></svg></span>`, iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30] });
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
      modal(`<div class="eyebrow">GOOD CARE, CLOSE BY <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Search is not working right now</h2><p>${escapeText(error.message || 'Something went wrong.')} Please try again in a moment.</p><button type="button" class="button button-dark" id="care-error-ok">OK</button>`);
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
    modal(`<div class="eyebrow">HERE FOR THE LITTLE WORRIES <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Ask Dodoo</h2><p>Tell us what's going on, in English or Sinhala. You can add up to three photos (JPG, PNG or WebP, under 5 MB). Photos are used only for this answer and are not stored.</p><div class="health-thread" aria-live="polite"><div class="chat-bubble assistant-bubble">Hi there! What have you noticed about your pet? If they have trouble breathing, collapse, severe bleeding, or may have eaten something toxic, contact an emergency vet now.</div></div><form class="health-form" id="health-form"><label class="sr-only" for="health-message">Your question</label><textarea id="health-message" required maxlength="2000" placeholder="What's going on with your pet?" data-autofocus></textarea><button type="submit" aria-label="Send question"><svg class="icon" aria-hidden="true"><use href="#i-arrow-up"/></svg></button></form><label class="modal-form"><span>Optional photos</span><input type="file" id="health-files" accept="image/jpeg,image/png,image/webp" multiple></label><p class="modal-note" id="ai-mode" aria-live="polite"></p><p class="modal-note">Informational guidance only. Not a diagnosis or a substitute for veterinary care.</p>`);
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
  // ---------- admin: review listings, write articles (requirements 3, 5) ----------
  // ---------- admin: care centers, opening hours, closures, holidays ----------
  const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const DAY_NAME = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
  const pad2 = (t) => { const [h, m] = String(t).split(':'); return `${h.padStart(2, '0')}:${m}`; };
  function parseDayForForm(text) {
    const t = String(text || '').trim();
    if (!t) return {};
    if (/^closed$/i.test(t)) return { closed: true };
    if (/24\s*(h|hours|hrs)|open 24/i.test(t)) return { h24: true };
    const ranges = [...t.matchAll(/(\d{1,2}:\d{2})\s*(?:-|–|—|to)\s*(\d{1,2}:\d{2})/g)].map((m) => [pad2(m[1]), pad2(m[2])]);
    return { ranges, overnight: ranges.some(([a, b]) => b < a) };
  }
  function dayRowHtml(d, text) {
    const v = parseDayForForm(text), r = v.ranges || [];
    const time = (n, part, val) => `<input type="time" data-${part}="${n}" value="${val || ''}" aria-label="${DAY_NAME[d]} ${part === 'from' ? 'opens' : 'closes'}${n === '2' ? ' (second shift)' : ''}">`;
    return `<div class="day-row" data-day="${d}"><strong>${DAY_NAME[d]}</strong><label class="inline-check"><input type="checkbox" data-closed${v.closed ? ' checked' : ''}> Closed</label><label class="inline-check"><input type="checkbox" data-h24${v.h24 ? ' checked' : ''}> Open 24 hours</label><span class="times">${time('1', 'from', r[0]?.[0])} to ${time('1', 'to', r[0]?.[1])}<span class="shift2">and ${time('2', 'from', r[1]?.[0])} to ${time('2', 'to', r[1]?.[1])}</span></span><label class="inline-check"><input type="checkbox" data-overnight${v.overnight ? ' checked' : ''}> Closes after midnight</label></div>`;
  }
  function syncDayRow(row) {
    const off = $('[data-closed]', row).checked || $('[data-h24]', row).checked;
    $$('input[type="time"], [data-overnight]', row).forEach((el) => { el.disabled = off; });
  }
  function readDayRow(row) {
    const name = DAY_NAME[row.dataset.day];
    if ($('[data-closed]', row).checked) return 'Closed';
    if ($('[data-h24]', row).checked) return 'Open 24 hours';
    const over = $('[data-overnight]', row).checked, out = [];
    for (const n of ['1', '2']) {
      const from = $(`[data-from="${n}"]`, row).value, to = $(`[data-to="${n}"]`, row).value;
      if (!from && !to) continue;
      if (!from || !to) throw new Error(`${name}: fill in both the opening and the closing time.`);
      if (from === to) throw new Error(`${name}: opening and closing time are the same.`);
      if (to < from && !(over && n === '1')) throw new Error(`${name}: closing time must be after opening time. Tick "Closes after midnight" if it really closes after midnight.`);
      out.push(`${from}-${to}`);
    }
    return out.join(', ');
  }
  function copyDayRow(from, to) {
    for (const sel of ['[data-closed]', '[data-h24]', '[data-overnight]']) $(sel, to).checked = $(sel, from).checked;
    for (const n of ['1', '2']) { $(`[data-from="${n}"]`, to).value = $(`[data-from="${n}"]`, from).value; $(`[data-to="${n}"]`, to).value = $(`[data-to="${n}"]`, from).value; }
    syncDayRow(to);
  }
  const TYPES = { VETERINARY: 'Veterinary', EMERGENCY_HOSPITAL: 'Emergency hospital', GROOMING: 'Grooming', BOARDING: 'Boarding', TRAINING: 'Training', OTHER: 'Other' };
  function careFormHtml(c) {
    const v = c || {}, h = v.openingHours || {};
    return `<form class="modal-form" id="care-form"><h4>${c ? `Edit: ${escapeText(c.name)}` : 'Add a care center'}</h4>${c ? '' : '<p class="modal-note">Tip: in Google Maps right-click the place and click the numbers at the top to copy latitude, longitude. Only add clinics you have checked yourself.</p>'}<label>Name<input name="name" required minlength="2" maxlength="150" value="${escapeText(v.name || '')}"></label><label>Type<select name="type">${Object.entries(TYPES).map(([k, n]) => `<option value="${k}"${v.type === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label><label>Address<input name="address" required minlength="5" maxlength="250" value="${escapeText(v.address || '')}"></label><label>City<input name="city" required minlength="2" maxlength="100" placeholder="e.g. Kurunegala" value="${escapeText(v.city || '')}"></label><label>Phone<input name="phone" type="tel" maxlength="40" value="${escapeText(v.phone || '')}"></label><label>Services (comma separated)<input name="services" placeholder="Check-ups, Vaccinations" value="${escapeText((v.services || []).join(', '))}"></label><label>Latitude<input name="latitude" required type="number" step="any" min="-90" max="90" placeholder="7.4863" value="${v.latitude ?? ''}"></label><label>Longitude<input name="longitude" required type="number" step="any" min="-180" max="180" placeholder="80.3647" value="${v.longitude ?? ''}"></label><fieldset class="hours-editor"><legend>Opening hours (Sri Lanka time)</legend><p class="modal-note">For each day choose Closed, Open 24 hours, or set the times. Use the second pair for a split shift (for example a lunch break).</p>${DAY_KEYS.map((d) => dayRowHtml(d, h[d])).join('')}<div class="modal-actions"><button type="button" class="button" data-copy="weekdays">Copy Monday to Tue–Fri</button><button type="button" class="button" data-copy="all">Copy Monday to all days</button></div></fieldset><label class="inline-check"><input type="checkbox" name="closedOnPoya"${v.closedOnPoya ? ' checked' : ''}> Closed on Poya days</label><label class="inline-check"><input type="checkbox" name="closedOnPublicHolidays"${v.closedOnPublicHolidays ? ' checked' : ''}> Closed on public holidays</label>${c ? `<label class="inline-check"><input type="checkbox" name="isActive"${v.isActive ? ' checked' : ''}> Shown to the public</label>` : ''}<div class="modal-actions"><button class="button button-dark" type="submit">${c ? 'Save changes' : 'Add care center'}</button>${c ? '<button type="button" class="button" data-cancel-edit>Cancel</button>' : ''}</div><p class="modal-status" id="care-status" role="status" aria-live="polite"></p></form>`;
  }
  function closuresHtml(c) {
    const list = c.closures.length ? c.closures.map((x) => `<li><span>${escapeText(x.startDate)}${x.endDate ? ` to ${escapeText(x.endDate)}` : ' until further notice'} · ${escapeText(x.reason)}${x.customHours ? ` · special hours ${escapeText(x.customHours)}` : ' · closed'}</span> <button type="button" class="text-link" data-closure-del="${escapeText(x.id)}">Delete</button></li>`).join('') : '<li>No closures.</li>';
    return `<details class="closures"><summary>Closures and special days (${c.closures.length})</summary><ul>${list}</ul><form class="modal-form closure-form" data-provider="${escapeText(c.id)}"><label>First day<input type="date" name="startDate" required></label><label>Last day (empty = until further notice)<input type="date" name="endDate"></label><label>Reason (shown to the public)<input name="reason" required maxlength="160" placeholder="e.g. Closed for renovation"></label><fieldset><legend>Special hours on those days (leave empty = closed all day)</legend><span class="times"><input type="time" name="from" aria-label="Special opening time"> to <input type="time" name="to" aria-label="Special closing time"></span></fieldset><button class="button" type="submit">Add closure</button><p class="modal-status" role="status"></p></form></details>`;
  }
  async function careAdmin() {
    const root = $('#care-admin'); if (!root) return;
    let centers = [], editing = null;
    const draw = () => {
      const c = centers.find((x) => x.id === editing) || null;
      root.innerHTML = `<div class="care-admin-list">${centers.map((x) => `<article class="inbox-item"><strong>${escapeText(x.name)}</strong><small> · ${escapeText(x.city)} · ${x.isActive ? 'shown' : 'hidden'}${x.closedOnPoya ? ' · closed on Poya' : ''}${x.closedOnPublicHolidays ? ' · closed on public holidays' : ''}</small><div class="modal-actions"><button type="button" class="button" data-edit="${escapeText(x.id)}">Edit</button></div>${closuresHtml(x)}</article>`).join('') || '<p>No care centers yet.</p>'}</div>${careFormHtml(c)}`;
      $$('.day-row', root).forEach(syncDayRow);
    };
    const load = async () => { try { centers = (await api('/api/admin/providers')).data; draw(); } catch (e) { root.textContent = e.message; } };
    root.addEventListener('change', (e) => { const row = e.target.closest('.day-row'); if (row) syncDayRow(row); });
    root.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.closest('[data-edit]')) { editing = t.closest('[data-edit]').dataset.edit; draw(); $('#care-form').scrollIntoView({ block: 'start' }); return; }
      if (t.closest('[data-cancel-edit]')) { editing = null; draw(); return; }
      const copy = t.closest('[data-copy]');
      if (copy) { const rows = $$('.day-row', root), mon = rows[0]; rows.slice(1, copy.dataset.copy === 'all' ? 7 : 5).forEach((r) => copyDayRow(mon, r)); return; }
      const del = t.closest('[data-closure-del]');
      if (del) { try { await api(`/api/admin/closures/${encodeURIComponent(del.dataset.closureDel)}`, { method: 'DELETE' }); showToast('Closure deleted.'); await load(); } catch (err) { showToast(err.message); } }
    });
    root.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      if (form.matches('.closure-form')) {
        const f = Object.fromEntries(new FormData(form)), st = $('.modal-status', form);
        try {
          if (f.from && !f.to || !f.from && f.to) throw new Error('Fill in both special times, or leave both empty.');
          await api('/api/admin/closures', { method: 'POST', body: JSON.stringify({ providerId: form.dataset.provider, startDate: f.startDate, endDate: f.endDate || null, reason: f.reason, customHours: f.from ? `${f.from}-${f.to}` : undefined }) });
          showToast('Closure added.'); await load();
        } catch (err) { st.textContent = err.message; }
        return;
      }
      if (!form.matches('#care-form')) return;
      const st = $('#care-status'), fd = new FormData(form), f = Object.fromEntries(fd);
      try {
        const hours = {};
        for (const row of $$('.day-row', form)) { const text = readDayRow(row); if (text) hours[row.dataset.day] = text; }
        const body = { name: f.name, type: f.type, address: f.address, city: f.city, phone: f.phone || undefined, services: String(f.services || '').split(',').map((s) => s.trim()).filter(Boolean), latitude: Number(f.latitude), longitude: Number(f.longitude), hours, closedOnPoya: fd.has('closedOnPoya'), closedOnPublicHolidays: fd.has('closedOnPublicHolidays') };
        if (editing) { body.isActive = fd.has('isActive'); await api(`/api/admin/providers/${encodeURIComponent(editing)}`, { method: 'PATCH', body: JSON.stringify(body) }); showToast('Care center saved.'); editing = null; }
        else { await api('/api/admin/providers', { method: 'POST', body: JSON.stringify(body) }); showToast('Added. It now shows up in care search.'); }
        await load();
      } catch (err) { st.textContent = err.message; }
    });
    load();
  }
  async function holidayAdmin() {
    const root = $('#holiday-admin'); if (!root) return;
    const KIND = { POYA: 'Poya day', PUBLIC: 'Public holiday', OTHER: 'Other' };
    const load = async () => {
      try {
        const { data, warnings } = await api('/api/admin/holidays');
        root.innerHTML = `${warnings.map((w) => `<p class="modal-note" role="alert">${escapeText(w)}</p>`).join('')}<p class="modal-note">Enter dates from the official government holiday calendar. Dodoo never guesses them, because Poya and holiday dates change every year.</p><ul class="holiday-list">${data.map((h) => `<li><span>${escapeText(h.date)} · ${escapeText(KIND[h.kind] || h.kind)} · ${escapeText(h.name)}</span> <button type="button" class="text-link" data-holiday-del="${escapeText(h.id)}">Delete</button></li>`).join('') || '<li>No holidays entered yet.</li>'}</ul><form class="modal-form" id="holiday-form"><label>Date<input type="date" name="date" required></label><label>Name<input name="name" required maxlength="120" placeholder="e.g. Unduvap Full Moon Poya Day"></label><label>Type<select name="kind">${Object.entries(KIND).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><button class="button" type="submit">Add holiday</button><p class="modal-status" id="holiday-status" role="status"></p></form>`;
      } catch (e) { root.textContent = e.message; }
    };
    root.addEventListener('click', async (e) => {
      const del = e.target.closest('[data-holiday-del]'); if (!del) return;
      try { await api(`/api/admin/holidays/${encodeURIComponent(del.dataset.holidayDel)}`, { method: 'DELETE' }); await load(); } catch (err) { showToast(err.message); }
    });
    root.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      try { await api('/api/admin/holidays', { method: 'POST', body: JSON.stringify(f) }); showToast('Holiday saved.'); await load(); } catch (err) { $('#holiday-status').textContent = err.message; }
    });
    load();
  }

  // ---------- admin: photo picker (uploads to /api/admin/media before saving) ----------
  const ADMIN_SPECIES = [['DOG', 'Dogs'], ['CAT', 'Cats'], ['BIRD', 'Birds'], ['SMALL_ANIMAL', 'Small animals'], ['REPTILE', 'Reptiles'], ['OTHER', 'Other pets']];
  const pickerHtml = (id, label, max) => `<div class="photo-picker" id="${id}" data-max="${max}"><span class="picker-label">${label}</span><div class="picker-thumbs"></div><label class="button picker-add"><input type="file" accept="image/jpeg,image/png,image/webp" hidden> Add a photo</label><p class="modal-status" role="status" aria-live="polite"></p></div>`;
  function wirePicker(root, initial = []) {
    const items = [...initial];
    const thumbs = $('.picker-thumbs', root), status = $('.modal-status', root), input = $('input[type="file"]', root), add = $('.picker-add', root);
    const draw = () => {
      thumbs.innerHTML = items.map((it, i) => `<span class="thumb"><img src="${escapeText(it.url)}" alt="Photo ${i + 1} preview"><button type="button" data-rm="${i}" aria-label="Remove photo ${i + 1}"><svg class="icon" aria-hidden="true"><use href="#i-close"/></svg></button></span>`).join('');
      add.hidden = items.length >= +root.dataset.max;
    };
    input.addEventListener('change', async () => {
      const file = input.files[0]; input.value = '';
      if (!file) return;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { status.textContent = 'Use a JPG, PNG or WebP photo.'; return; }
      if (file.size > 5242880) { status.textContent = 'That photo is over 5 MB. Please choose a smaller one.'; return; }
      status.textContent = 'Uploading…';
      try {
        const fd = new FormData(); fd.append('file', file);
        const res = await fetch('/api/admin/media', { method: 'POST', body: fd });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'The upload failed. Please try again.');
        items.push(json.data); status.textContent = ''; draw();
      } catch (error) { status.textContent = error.message; }
    });
    thumbs.addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { items.splice(+b.dataset.rm, 1); draw(); } });
    draw();
    return { items, clear() { items.length = 0; draw(); } };
  }

  // ---------- admin: shop products (list, edit, publish / unpublish, delete) ----------
  async function productAdmin() {
    const root = $('#product-admin'); if (!root) return;
    let products = [], editing = null, picker = null;
    const CATEGORIES = ['Food', 'Walking', 'Home', 'Toys', 'Health', 'Grooming', 'Other'];
    const listHtml = () => products.map((p) => `<article class="inbox-item" data-product-row="${escapeText(p.id)}"><strong>${escapeText(p.name)}</strong><small> · ${escapeText(p.category)} · ${escapeText(formatPrice(p.priceMinor, p.currency))} · stock ${p.stockQuantity} · ${p.isPublished ? 'in the shop' : 'hidden'}</small><div class="modal-actions"><button type="button" class="button" data-p-edit>Edit</button><button type="button" class="button" data-p-toggle>${p.isPublished ? 'Unpublish' : 'Publish'}</button><button type="button" class="button" data-p-delete>Delete</button></div></article>`).join('') || '<p>No products yet.</p>';
    const formHtml = (p) => {
      const v = p || {}, cats = CATEGORIES.includes(v.category) || !v.category ? CATEGORIES : [v.category, ...CATEGORIES];
      return `<form class="modal-form" id="product-form"><h4>${p ? `Edit: ${escapeText(p.name)}` : 'Add a product'}</h4><label>Name<input name="name" required minlength="3" maxlength="160" value="${escapeText(v.name || '')}"></label><label>Short description<textarea name="description" required minlength="10" maxlength="2000" rows="2">${escapeText(v.description || '')}</textarea></label><label>Category<select name="category">${cats.map((c) => `<option${c === v.category ? ' selected' : ''}>${escapeText(c)}</option>`).join('')}</select></label><label>Price (LKR)<input name="priceLkr" type="number" min="1" step="0.01" required value="${p ? (p.priceMinor / 100).toFixed(2) : ''}"></label><label>Stock quantity<input name="stockQuantity" type="number" min="0" step="1" required value="${p ? p.stockQuantity : 10}"></label>${pickerHtml('product-photos', 'Photos (up to 5, JPG / PNG / WebP, max 5 MB each)', 5)}<fieldset class="choice-grid"><legend>Suitable for</legend>${ADMIN_SPECIES.map(([k, n]) => `<label><input type="checkbox" name="suitable" value="${k}"${(v.suitableFor || []).includes(k) ? ' checked' : ''}> ${n}</label>`).join('')}</fieldset><label class="inline-check"><input type="checkbox" name="publish"${!p || p.isPublished ? ' checked' : ''}> Show in the shop</label><div class="modal-actions"><button class="button button-dark" type="submit">${p ? 'Save changes' : 'Add product'}</button>${p ? '<button type="button" class="button" data-p-cancel>Cancel</button>' : ''}</div><p class="modal-status" id="product-status" role="status" aria-live="polite"></p></form>`;
    };
    const draw = () => {
      const p = products.find((x) => x.id === editing) || null;
      root.innerHTML = `<div class="product-admin-list">${listHtml()}</div>${formHtml(p)}`;
      picker = wirePicker($('#product-photos', root), p ? p.imageKeys.map((k, i) => ({ key: k, url: p.imageUrls[i] || k })) : []);
    };
    const load = async () => { try { products = (await api('/api/admin/products')).data; draw(); } catch (e) { root.textContent = e.message; } };
    root.addEventListener('click', async (e) => {
      const row = e.target.closest('[data-product-row]'), id = row?.dataset.productRow, p = products.find((x) => x.id === id);
      if (e.target.closest('[data-p-edit]') && p) { editing = id; draw(); $('#product-form', root).scrollIntoView({ block: 'start' }); return; }
      if (e.target.closest('[data-p-cancel]')) { editing = null; draw(); return; }
      if (e.target.closest('[data-p-toggle]') && p) {
        try { await api(`/api/admin/products/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ publish: !p.isPublished }) }); showToast(p.isPublished ? 'Product hidden from the shop.' : 'Product is back in the shop.'); await load(); } catch (err) { showToast(err.message); }
        return;
      }
      if (e.target.closest('[data-p-delete]') && p) {
        if (!window.confirm(`Delete “${p.name}”? If customers have already ordered it, it is only hidden so their order history keeps working.`)) return;
        try { const { data } = await api(`/api/admin/products/${encodeURIComponent(id)}`, { method: 'DELETE' }); showToast(data.deleted ? 'Product deleted.' : 'It has orders, so it was hidden instead of deleted.'); if (editing === id) editing = null; await load(); } catch (err) { showToast(err.message); }
      }
    });
    root.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target, fd = new FormData(form), f = Object.fromEntries(fd), st = $('#product-status', root);
      const body = { name: f.name, description: f.description, category: f.category, priceLkr: Number(f.priceLkr), stockQuantity: Number(f.stockQuantity), images: picker.items.map((i) => i.key), suitableFor: fd.getAll('suitable'), publish: fd.has('publish') };
      try {
        if (editing) await api(`/api/admin/products/${encodeURIComponent(editing)}`, { method: 'PATCH', body: JSON.stringify(body) });
        else await api('/api/admin/products', { method: 'POST', body: JSON.stringify(body) });
        showToast(editing ? 'Product saved.' : 'Product added. Reload the home page to see it in the shop.'); editing = null; await load();
      } catch (err) { st.textContent = err.message; }
    });
    load();
  }

  // ---------- admin: orders ----------
  async function orderAdmin() {
    const root = $('#order-admin'); if (!root) return;
    const LABEL = { PROCESSING: 'Start processing', SHIPPED: 'Mark as shipped', DELIVERED: 'Mark as delivered', CANCELLED: 'Cancel order', REFUNDED: 'Mark as refunded' };
    let orders = [], filter = '';
    const money = (o, m) => escapeText(formatPrice(m, o.currency));
    const card = (o) => {
      const a = o.shippingAddress || {};
      // The buttons come from the server (the same MOVES table the API enforces): an unpaid order never offers Ship.
      const moves = o.allowedMoves || [];
      return `<article class="inbox-item" data-order-row="${escapeText(o.id)}"><strong>Order ${escapeText(o.id.slice(-8).toUpperCase())}</strong> <span class="status-pill status-${escapeText(o.status.toLowerCase())}">${escapeText(o.status.toLowerCase())}</span><small> · ${escapeText(new Date(o.createdAt).toLocaleString())}</small>${o.attentionNote ? `<p class="reject-note" role="alert"><strong>Needs attention:</strong> ${escapeText(o.attentionNote)}</p>` : ''}<p>${o.items.map((i) => `${escapeText(i.productName)} × ${i.quantity}`).join('<br>')}</p><p><strong>${escapeText([a.firstName, a.lastName].filter(Boolean).join(' '))}</strong> · <a href="tel:${escapeText(a.phone || '')}">${escapeText(a.phone || '')}</a> · ${escapeText(o.user.email)}<br>${escapeText(a.address || '')}, ${escapeText(a.city || '')}${a.postalCode ? ` ${escapeText(a.postalCode)}` : ''} · ${escapeText(a.district || '')}</p><p>Items ${money(o, o.subtotalMinor)} + delivery ${money(o, o.shippingMinor)} = <strong>${money(o, o.totalMinor)}</strong>${o.trackingNumber ? `<br>Shipped with ${escapeText(o.carrier || '')}, tracking ${escapeText(o.trackingNumber)}` : ''}</p>${moves.length ? `<div class="modal-actions">${moves.map((m) => `<button type="button" class="button${m === 'CANCELLED' || m === 'REFUNDED' ? '' : ' button-dark'}" data-o-move="${m}">${LABEL[m]}</button>`).join('')}</div><div class="o-ship" hidden><label>Courier<input name="carrier" placeholder="e.g. Pronto, Domex"><small class="field-error" role="alert"></small></label><label>Tracking number<input name="trackingNumber"><small class="field-error" role="alert"></small></label><button type="button" class="button button-dark" data-o-ship-confirm>Confirm shipped</button></div>` : ''}<p class="modal-status" role="status"></p></article>`;
    };
    const draw = () => {
      root.innerHTML = `<label>Show<select id="order-filter"><option value="">All orders</option>${['PENDING', 'PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED'].map((s) => `<option value="${s}"${s === filter ? ' selected' : ''}>${s.toLowerCase()}</option>`).join('')}</select></label><div class="inbox-list">${orders.map(card).join('') || '<p>No orders here.</p>'}</div>`;
    };
    const load = async () => { try { orders = (await api(`/api/admin/orders${filter ? `?status=${filter}` : ''}`)).data; draw(); } catch (e) { root.textContent = e.message; } };
    const move = async (row, status, extra = {}) => {
      const st = $('.modal-status', row);
      try { await api(`/api/admin/orders/${encodeURIComponent(row.dataset.orderRow)}`, { method: 'PATCH', body: JSON.stringify({ status, ...extra }) }); showToast(`Order is now ${status.toLowerCase()}.`); await load(); }
      catch (err) { st.textContent = err.message; }
    };
    root.addEventListener('change', (e) => { if (e.target.id === 'order-filter') { filter = e.target.value; load(); } });
    root.addEventListener('click', (e) => {
      const row = e.target.closest('[data-order-row]'); if (!row) return;
      const mv = e.target.closest('[data-o-move]');
      if (mv) {
        if (mv.dataset.oMove === 'SHIPPED') { $('.o-ship', row).hidden = false; $('.o-ship input', row).focus(); return; }
        // Cancel and Refund ask for a second tap (no browser pop-up).
        if ((mv.dataset.oMove === 'REFUNDED' || mv.dataset.oMove === 'CANCELLED') && mv.dataset.confirm !== 'yes') {
          mv.dataset.confirm = 'yes';
          $('.modal-status', row).textContent = mv.dataset.oMove === 'REFUNDED' ? 'Only mark an order as refunded after you refunded the money in the PayHere dashboard. Tap the button again to confirm.' : 'The items go back into stock. If the customer already paid, refund them in the PayHere dashboard too. Tap the button again to confirm.';
          return;
        }
        move(row, mv.dataset.oMove);
      }
      if (e.target.closest('[data-o-ship-confirm]')) {
        const c = $('[name="carrier"]', row), t = $('[name="trackingNumber"]', row), errs = $$('.o-ship .field-error', row);
        errs.forEach((x) => { x.textContent = ''; }); c.removeAttribute('aria-invalid'); t.removeAttribute('aria-invalid');
        const carrier = c.value.trim(), trackingNumber = t.value.trim();
        if (carrier.length < 2) { errs[0].textContent = 'Enter the courier name.'; c.setAttribute('aria-invalid', 'true'); c.focus(); return; }
        if (trackingNumber.length < 3) { errs[1].textContent = 'Enter the tracking number.'; t.setAttribute('aria-invalid', 'true'); t.focus(); return; }
        move(row, 'SHIPPED', { carrier, trackingNumber });
      }
    });
    load();
  }

  // ---------- admin: delivery fees per district ----------
  async function deliveryAdmin() {
    const root = $('#delivery-admin'); if (!root) return;
    try {
      const { data, defaultFeeMinor } = await api('/api/admin/delivery');
      root.innerHTML = `<p class="modal-note">Fee in rupees for each district. Leave the fee empty to use the default (${escapeText(formatPrice(defaultFeeMinor, 'LKR'))}). Untick “We deliver here” to stop orders to that district.</p><div class="delivery-grid">${data.map((r) => `<form class="delivery-row" data-district="${escapeText(r.district)}"><strong>${escapeText(r.district)}</strong><label class="sr-only" for="fee-${escapeText(r.district)}">Delivery fee for ${escapeText(r.district)} (LKR)</label><input id="fee-${escapeText(r.district)}" name="fee" type="number" min="0" step="0.01" placeholder="${(defaultFeeMinor / 100).toFixed(2)}" value="${r.feeMinor == null ? '' : (r.feeMinor / 100).toFixed(2)}"><label class="inline-check"><input type="checkbox" name="active"${r.active ? ' checked' : ''}> We deliver here</label><button class="button" type="submit">Save</button><span class="modal-status" role="status"></span></form>`).join('')}</div>`;
      root.addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.target, st = $('.modal-status', form), fee = form.elements.fee.value;
        try {
          await api('/api/admin/delivery', { method: 'PATCH', body: JSON.stringify({ district: form.dataset.district, feeLkr: fee === '' ? null : Number(fee), active: form.elements.active.checked }) });
          st.textContent = 'Saved.';
        } catch (err) { st.textContent = err.message; }
      });
    } catch (e) { root.textContent = e.message; }
  }

  async function adminModal() {
    modal(`<div class="eyebrow">ADMIN <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Waiting for review</h2><div class="inbox-list" id="review-list">Loading…</div><h3>Live listings</h3><div class="inbox-list" id="live-list">Loading…</div><h3>Messages from visitors</h3><div class="inbox-list" id="message-list">Loading…</div><h3>Care centers</h3><div id="care-admin">Loading…</div><h3>Holidays (Poya days and public holidays)</h3><div id="holiday-admin">Loading…</div><h3>Shop products</h3><div id="product-admin">Loading…</div><h3>Orders</h3><div id="order-admin">Loading…</div><h3>Delivery fees</h3><div id="delivery-admin">Loading…</div><h3>Write an article</h3><form class="modal-form" id="article-form"><label>Title<input name="title" required minlength="5" maxlength="180"></label><label>Category<input name="category" required maxlength="80" placeholder="e.g. DISEASES"></label><label>Summary<input name="summary" required minlength="10" maxlength="400"></label><label>Body<textarea name="body" required minlength="50" rows="8"></textarea></label><label>Body formatting: blank line = new paragraph, "## " = heading, "- " = bullet, **bold**, ![caption](https://images.unsplash.com/…) = image</label>${pickerHtml('cover-photo', 'Cover photo (JPG / PNG / WebP, max 5 MB)', 1)}<label>Cover image description (for screen readers)<input name="coverImageAlt" maxlength="200" placeholder="e.g. A beagle resting on a blanket"></label><label>Reviewed by (vet name)<input name="reviewerName" maxlength="120"></label><label><input type="checkbox" name="publish"> Publish now</label><button class="button button-dark" type="submit">Save article</button><p class="modal-status" id="article-status" role="status" aria-live="polite"></p></form>`);
    const list = $('#review-list'), liveList = $('#live-list');
    const adminCard = (l, live) => {
      const photos = l.pet.photos.length ? `<div class="admin-photos">${l.pet.photos.map((u, i) => `<img src="${escapeText(u)}" alt="Photo ${i + 1} of ${escapeText(l.pet.name)}" width="96" height="96">`).join('')}</div>` : '<p class="reject-note">No photos.</p>';
      const facts = `<dl class="facts"><div><dt>Owner</dt><dd>${escapeText(l.owner.name)} (${escapeText(l.owner.email)})</dd></div><div><dt>Contact phone</dt><dd>${l.contactPhone ? `<a href="tel:${escapeText(l.contactPhone)}">${escapeText(l.contactPhone)}</a>` : '—'}</dd></div><div><dt>Neutered</dt><dd>${yesNo(l.neutered)}</dd></div><div><dt>Vaccinated</dt><dd>${yesNo(l.vaccinated)}</dd></div></dl>`;
      const reason = `<div class="review-reason"><input data-reason aria-label="Reason" placeholder="${live ? 'Reason for taking it offline (required)' : 'Reason (required to reject)'}" autocomplete="off"><small class="field-error" role="alert"></small></div>`;
      const buttons = live
        ? `<button type="button" class="button" data-decision="unpublish">Unpublish</button>`
        : `<button type="button" class="button button-dark" data-decision="approve">Approve</button><button type="button" class="button danger" data-decision="reject">Reject</button>`;
      return `<article class="inbox-item admin-listing" data-id="${escapeText(l.id)}"><strong>${escapeText(l.pet.name)} · ${escapeText(l.title)}</strong><small> · ${escapeText([l.pet.species.replace('_', ' ').toLowerCase(), l.pet.breed, SEX_LABEL[l.pet.sex], ageText(l.pet.birthDate), l.city].filter(Boolean).join(' · '))}</small>${photos}<p>${escapeText(l.story)}</p>${l.adoptionDetails ? `<p><em>${escapeText(l.adoptionDetails)}</em></p>` : ''}${facts}${reason}<div class="modal-actions">${buttons}</div></article>`;
    };
    const loadQueue = async () => { try {
      const { data } = await api('/api/admin/listings');
      list.innerHTML = data.length ? data.map((l) => adminCard(l, false)).join('') : '<p>Nothing to review.</p>';
    } catch (error) { list.textContent = error.message; } };
    const loadLive = async () => { try {
      const { data } = await api('/api/admin/listings?status=PUBLISHED');
      liveList.innerHTML = data.length ? data.map((l) => adminCard(l, true)).join('') : '<p>No live listings.</p>';
    } catch (error) { liveList.textContent = error.message; } };
    // Approve / Reject / Unpublish. Reject and Unpublish need a reason of at least 5 characters (checked here and on the server).
    const decide = async (e) => {
      const btn = e.target.closest('[data-decision]'); if (!btn) return;
      const card = btn.closest('.admin-listing'), input = $('[data-reason]', card), err = $('.field-error', card), decision = btn.dataset.decision;
      const reason = input.value.trim();
      err.textContent = ''; input.removeAttribute('aria-invalid');
      if (decision !== 'approve' && reason.length < 5) { err.textContent = 'Write a reason of at least 5 characters.'; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
      btn.disabled = true;
      try {
        await api(`/api/admin/listings/${encodeURIComponent(card.dataset.id)}`, { method: 'POST', body: JSON.stringify({ decision, ...(reason ? { reason } : {}) }) });
        showToast(decision === 'approve' ? 'Listing published.' : decision === 'reject' ? 'Listing rejected. The owner was told why.' : 'Listing taken offline. The owner was told why.');
        await Promise.all([loadQueue(), loadLive()]);
      } catch (error) {
        if (error.fields && error.fields.reason) { err.textContent = error.fields.reason; input.setAttribute('aria-invalid', 'true'); input.focus(); } else showToast(error.message);
        btn.disabled = false;
      }
    };
    list.addEventListener('click', decide);
    liveList.addEventListener('click', decide);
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
    const coverPicker = wirePicker($('#cover-photo'));
    $('#article-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget; const f = Object.fromEntries(new FormData(form));
      try { const { data } = await api('/api/admin/articles', { method: 'POST', body: JSON.stringify({ title: f.title, category: f.category, summary: f.summary, body: f.body, reviewerName: f.reviewerName || undefined, coverImageUrl: coverPicker.items[0]?.key, coverImageAlt: f.coverImageAlt || undefined, publish: f.publish === 'on' }) }); $('#article-status').innerHTML = data.status === 'PUBLISHED' ? `Published: <a href="/articles/${encodeURIComponent(data.slug)}">view article</a>` : 'Saved as draft.'; form.reset(); coverPicker.clear(); }
      catch (error) { $('#article-status').textContent = error.message; }
    });
    loadQueue();
    loadLive();
    loadMessages();
    careAdmin();
    holidayAdmin();
    productAdmin();
    orderAdmin();
    deliveryAdmin();
  }

  // ---------- contact / support ----------
  function contactModal(topic) {
    const topics = ['Question', 'Problem with the site', 'Order or payment', 'Adoption', 'Care centers', 'Other'];
    modal(`<div class="eyebrow">WE'RE HERE <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Contact Dodoo</h2><p class="modal-note">Tell us what you need. We read every message. For an urgent medical problem, call a veterinarian straight away.</p><form class="modal-form" id="contact-form"><label>Your name<input name="name" required minlength="2" maxlength="100" autocomplete="name" data-autofocus value="${escapeText(currentAccount?.name || '')}"></label><label>Email<input name="email" type="email" required maxlength="254" autocomplete="email" value="${escapeText(currentAccount?.email || '')}"></label><label>Topic<select name="topic">${topics.map((t) => `<option${t === topic ? ' selected' : ''}>${t}</option>`).join('')}</select></label><label>Message<textarea name="message" required minlength="10" maxlength="3000" rows="5"></textarea></label><button class="button button-dark" type="submit">Send message <svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></button><p class="modal-note" id="contact-status" role="status"></p></form>`);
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
    modal(`<div class="eyebrow">WELCOME TO DODOO <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>Let’s make Dodoo yours</h2><p>Three quick questions so we can show you the right things. Your answers stay on this device.</p><form class="modal-form" id="prefs-form"><fieldset class="choice-grid"><legend>Which pets do you love?</legend>${[['DOG', 'Dogs'], ['CAT', 'Cats'], ['BIRD', 'Birds'], ['SMALL_ANIMAL', 'Small animals']].map(([v, l]) => `<label><input type="checkbox" name="species" value="${v}" ${has(prefs.species, v) ? 'checked' : ''}> ${l}</label>`).join('')}</fieldset><label>Your city<input name="city" maxlength="100" value="${escapeText(prefs.city || '')}" placeholder="e.g. Colombo"></label><fieldset class="choice-grid"><legend>What brings you here?</legend>${[['adopt', 'Adopting a pet'], ['care', 'Finding a vet or groomer'], ['health', 'Pet health advice'], ['shop', 'Food & supplies']].map(([v, l]) => `<label><input type="checkbox" name="interests" value="${v}" ${has(prefs.interests, v) ? 'checked' : ''}> ${l}</label>`).join('')}</fieldset><div class="modal-actions"><button class="button button-dark" type="submit">Show me my Dodoo <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button><button class="button" type="button" id="prefs-skip">Skip</button></div></form>`);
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
      section.innerHTML = `<div class="personalise-card"><div><div class="eyebrow">NEW HERE? <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2 id="for-you-title">Make Dodoo <em>yours</em></h2><p>Tell us which pets you love and where you live — we’ll show the right pets, vets and reads first. Takes 10 seconds.</p></div><div class="modal-actions"><button type="button" class="button button-dark" id="personalise-yes">Personalise <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button><button type="button" class="button" id="personalise-no">No thanks</button></div></div>`;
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
    const imgOk = (u) => typeof u === 'string' && /^(https:\/\/|\/(media|samples)\/)/.test(u);
    const small = (u) => (/images\.unsplash\.com/.test(u) ? u.replace(/([?&])w=\d+/, '$1w=600') : u);
    const attr = (v) => escapeText(v).replace(/"/g, '&quot;');
    const feedCard = ({ href, img, alt, tag, tone, title, sub, icon }) => `<a class="feed-card" href="${attr(href)}">${imgOk(img) ? `<img src="${attr(small(img))}" alt="${attr(alt || '')}" loading="lazy">` : `<span class="feed-card-ph" aria-hidden="true">${icon}</span>`}<span class="feed-tag feed-tag-${tone}">${tag}</span><strong>${escapeText(title)}</strong><small>${escapeText(sub)}</small></a>`;
    const cards = [
      ...feed.listings.map((l) => feedCard({ href: '#adoption', img: l.pet.photos?.[0], alt: `${l.pet.name}, looking for a home`, tag: 'ADOPT', tone: 'adopt', title: `Meet ${l.pet.name}`, sub: [l.pet.breed || SPECIES_WORD[l.pet.species], ageText(l.pet.birthDate), l.city].filter(Boolean).join(' · '), icon: '🐾' })),
      ...feed.providers.map((p) => feedCard({ href: '#care', tag: 'CARE', tone: 'care', title: p.name, sub: `${p.type.replaceAll('_', ' ').toLowerCase()} · ${p.city}`, icon: '🩺' })),
      ...feed.articles.map((a) => feedCard({ href: `/articles/${encodeURIComponent(a.slug)}`, img: a.coverImageUrl, alt: a.coverImageAlt, tag: a.category, tone: 'read', title: a.title, sub: 'Read the article', icon: '📖' })),
      ...feed.products.map((p) => feedCard({ href: '#shop', img: p.imageKeys?.[0], alt: p.name, tag: 'SHOP', tone: 'shop', title: p.name, sub: formatPrice(p.priceMinor, p.currency), icon: '🛍️' }))
    ];
    const section = feedSection();
    section.innerHTML = cards.length ? `<div class="section-heading"><div><div class="eyebrow">PICKED FOR YOU <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2 id="for-you-title">For <em>you</em></h2><p class="sample-note">Based on ${escapeText(feed.basedOn)}${feed.city ? ` · ${escapeText(feed.city)}` : ''}</p></div><button type="button" class="text-link" id="edit-prefs">Change my interests <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button></div><div class="feed-grid">${cards.join('')}</div>` : '';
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
    modal(`<div class="eyebrow">FIND YOUR DODOO <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>What are you looking for?</h2><form class="modal-form" id="site-search"><label>Search pets, care, articles or shop<input name="q" data-autofocus placeholder="Try “adoption” or “vet”"></label><button class="button button-dark" type="submit">Search <span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></span></button><p class="modal-status" id="search-status" role="status" aria-live="polite"></p></form>`);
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
    const detail = e.target.closest('[data-detail]');
    if (detail && !e.target.closest('[data-save]')) { adoptionDetailModal(+detail.dataset.detail); return; }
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
    if (action === 'rehome') rehomeModal();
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

  // Coming back from PayHere. This page only ASKS the server; an order becomes paid solely through PayHere's signed server notification.
  // The address bar and localStorage are never trusted, so a checkout started on one address and returned to another still works.
  const ORDER_ID = /^[a-z0-9]{20,40}$/i;
  const returnParams = new URLSearchParams(location.search);
  const returnOrder = returnParams.get('order') || returnParams.get('order_id') || '';
  const stripOrderParams = () => { const u = new URL(location.href); u.searchParams.delete('order'); u.searchParams.delete('order_id'); history.replaceState(null, '', u.pathname + u.search + u.hash); };
  if (returnOrder === 'cancelled') { showToast('Payment cancelled — your bag is still here.'); stripOrderParams(); }
  const paymentToTrack = ORDER_ID.test(returnOrder) ? returnOrder : null;
  // Up to 30 seconds of asking the server: Paid / Waiting / Failed. The bag is emptied ONLY when the server says it is paid.
  function trackPayment(orderId) {
    stripOrderParams();
    const short = orderId.slice(-8).toUpperCase();
    const text = {
      paid: ['Paid — thank you!', 'Your payment went through and your order is confirmed. We will email you the details.'],
      waiting: ['Waiting for PayHere…', 'Your payment is being confirmed. This usually takes a few seconds.'],
      failed: ['Payment did not go through', 'The order was cancelled and nothing was charged. Your bag is still here, so you can try again.'],
      late: ['Still waiting', `If PayHere charged you, do not pay again. The status updates by itself; contact us with this order number: ${short}.`],
      missing: ['We could not find that order', 'It is not in the account you are signed in to. Sign in with the account you used to check out, or open My orders.']
    };
    const show = (key) => {
      modal(`<div class="eyebrow">YOUR PAYMENT <span><svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg></span></div><h2>${text[key][0]}</h2><p id="payment-state" data-state="${key}">${escapeText(text[key][1])}</p>${key === 'waiting' ? '' : `<p class="modal-note">Order ${short}</p>`}<div class="modal-actions"><button type="button" class="button button-dark" id="payment-ok">OK</button>${key === 'late' || key === 'paid' || key === 'missing' ? '<button type="button" class="button" id="payment-orders">Open My orders</button>' : ''}</div>`);
      $('#payment-ok').addEventListener('click', closeModal);
      const mine = $('#payment-orders'); if (mine) mine.addEventListener('click', ordersModal);
    };
    const started = Date.now();
    show('waiting');
    const poll = async () => {
      try {
        const { data } = await api(`/api/orders/${encodeURIComponent(orderId)}`);
        if (['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(data.status)) { cart = []; updateCart(); show('paid'); return; }
        if (['CANCELLED', 'REFUNDED'].includes(data.status)) { show('failed'); return; }
      } catch (error) { if (error.status === 404) { show('missing'); return; } /* otherwise keep trying */ }
      if (Date.now() - started > 30000) { show('late'); return; }
      setTimeout(poll, 2000);
    };
    poll();
  }

  paintSaved();
  drawOwnedPets([]);
  updateCart();
  const openAdminFromHash = () => { if (location.hash === '#admin' && isStaff() && !$('#modal-root .modal')) adminModal(); };
  window.addEventListener('hashchange', openAdminFromHash);
  loadAccount().then(() => {
    if (paymentToTrack) { if (currentAccount) trackPayment(paymentToTrack); else requireSignIn('Sign in to see your order status.', () => trackPayment(paymentToTrack)); }
    loadFeed();
    openAdminFromHash();
  });
})();
