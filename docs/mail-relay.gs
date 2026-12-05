// Dodoo mail relay: sends the site's emails (verify email, password reset, order mails) from YOUR Gmail over HTTPS.
// Why: Render's free plan blocks normal SMTP, so the site cannot use Gmail SMTP there. See docs/DEPLOY-FREE.md, section 4.
//
// Setup (once):
//  1. https://script.google.com -> New project. Delete the sample code and paste this whole file.
//  2. Replace SECRET below with a long random string (make one with:  node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))").
//     The same string goes into Render as MAIL_RELAY_SECRET. Keep this project private and never share the string.
//  3. Pick the function "authorize" at the top and press Run. Google asks you to allow "send email as you": allow it.
//     (If it says the app is not verified: Advanced -> Go to the project -> Allow. It is your own script.)
//  4. Deploy -> New deployment -> type "Web app" -> Execute as: Me -> Who has access: Anyone -> Deploy.
//  5. Copy the Web app URL (it ends with /exec). It goes into Render as MAIL_RELAY_URL.
// After you change this code, use Deploy -> Manage deployments -> Edit -> New version, otherwise the old code keeps running.
//
// Limits: a normal Gmail account can send about 100 mails per day this way. Sent mails also appear in your Gmail "Sent" folder.

const SECRET = "PASTE-A-LONG-RANDOM-STRING-HERE";

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (SECRET.indexOf("PASTE-") === 0 || typeof data.secret !== "string" || !safeEqual(data.secret, SECRET)) return reply({ ok: false, error: "forbidden" });
    const to = String(data.to || "").trim();
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) return reply({ ok: false, error: "bad recipient" });
    if (MailApp.getRemainingDailyQuota() < 1) return reply({ ok: false, error: "daily mail limit reached" });
    MailApp.sendEmail({
      to: to,
      subject: String(data.subject || "").slice(0, 200),
      body: String(data.text || ""),
      htmlBody: String(data.html || ""),
      name: String(data.name || "Dodoo").slice(0, 60)
    });
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: "failed" });
  }
}

// Compares two strings without stopping at the first difference.
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function reply(object) {
  return ContentService.createTextOutput(JSON.stringify(object)).setMimeType(ContentService.MimeType.JSON);
}

// Run this once from the editor to give the script permission to send mail.
function authorize() {
  Logger.log("Mails you can still send today: " + MailApp.getRemainingDailyQuota());
}
