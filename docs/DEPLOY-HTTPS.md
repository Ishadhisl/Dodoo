# HTTPS for Dodoo

> **Status: the local part is tested on the owner's computer. The production part is NOT tested: it needs a real domain and a server.**

## What "Not secure" means

Chrome shows **Not secure** for any page served over plain `http://` (except `localhost`). It is a label about the connection, not about Dodoo's code: nothing between the browser and the server is encrypted. The only real fix for customers is a **real domain with a public TLS certificate** (`https://`). Nothing you do on your own computer changes what customers see.

## 1. On your own computer (done)

`https://dodoo.local:3000` works with no label because a locally trusted certificate is installed on this machine only.

1. `mkcert` is installed (`winget install FiloSottile.mkcert`) and its local CA is trusted by Windows (`mkcert -install`, you confirm one Windows dialog).
2. The certificate lives in `certs/` (git-ignored; never commit it): `mkcert -cert-file certs/dodoo.local.pem -key-file certs/dodoo.local-key.pem dodoo.local localhost 127.0.0.1 ::1`
3. Start the site with `npm run dev:https`, open `https://dodoo.local:3000`.
4. `.env` must have `APP_URL` and `BETTER_AUTH_URL` set to `https://dodoo.local:3000` (cookies change, so everyone signs in again).
5. `npm run dev` (plain http) keeps working if you set those two values back to `http://dodoo.local:3000`.

Other people's devices (a phone, a friend) do not trust your local CA, so they still see a warning. That is expected.

## 2. For customers: a real domain (not tested)

1. Buy or use a domain, point its DNS `A`/`AAAA` record at your server.
2. Run the Docker image (`node server.js`, plain http on port 3000) **behind a reverse proxy that terminates TLS**. The simplest is Caddy, which gets and renews Let's Encrypt certificates by itself. Minimal `Caddyfile`:

```
dodoo.example.com {
    encode gzip
    reverse_proxy 127.0.0.1:3000 {
        header_up X-Forwarded-Proto {scheme}
        header_up X-Real-IP {remote_host}
    }
}
```

3. Environment of the app (names only; put the values on the server, never in git):
   - `APP_URL=https://dodoo.example.com` and `BETTER_AUTH_URL=https://dodoo.example.com` (the app refuses to start in production if either is plain http, except localhost)
   - `TRUSTED_IP_HEADER=x-real-ip` (Caddy overwrites that header, so a visitor cannot fake their address; see `lib/auth.ts`), optionally `TRUSTED_PROXIES`
   - `BETTER_AUTH_SECRET`, `DATABASE_URL`, mail settings, `CRON_SECRET`
4. What turns on automatically in production over https: `Strict-Transport-Security`, the `upgrade-insecure-requests` CSP directive, and `Secure; HttpOnly; SameSite=Lax` session cookies.
   The CSP header is fixed when the site is **built**: build the image with `APP_URL` already set to the https domain, otherwise `upgrade-insecure-requests` is left out.
5. Check it: `curl -sI https://dodoo.example.com | findstr /i "strict-transport content-security"` and an SSL Labs test.

## 3. PayHere live checklist

- [ ] PayHere **live** merchant account approved (business details and bank account given to PayHere).
- [ ] Your real domain is added and approved in PayHere (Settings, Domains & Credentials) and you copied **that domain's** Merchant Secret.
- [ ] `PAYHERE_MERCHANT_ID` and `PAYHERE_MERCHANT_SECRET` are the live values and `PAYHERE_SANDBOX=false`. The sandbox secret is never reused.
- [ ] `notify_url` (`APP_URL/api/payments/payhere/notify`) is a **public https** address: PayHere's servers cannot reach your computer.
- [ ] One real low-value payment tested end to end, then refunded in the PayHere dashboard.
