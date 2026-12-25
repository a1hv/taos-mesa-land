/**
 * Runs on Cloudflare Workers. Cloudflare serves the site's files itself and
 * sends only /api/* here (see run_worker_first in wrangler.toml).
 *
 *   GET  /api/inquiry   says whether the forms can send mail yet
 *   POST /api/inquiry   checks a form and emails it to the owner
 *
 * It needs three things, set up once (steps in README.md):
 *   SEND_EMAIL   the email binding, in wrangler.toml
 *   FORM_FROM    the sender, an address on taosmesa.land, in wrangler.toml
 *   FORM_TO      the inbox that gets the messages, stored as a secret so that
 *                it never appears in the public code
 */
const MAX_BODY = 20000; // characters; a normal message is far smaller
const EMAIL = /^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/;

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname !== "/api/inquiry") return json({ ok: false, error: "Not found." }, 404);
    if (request.method === "GET") return json({ ready: isReady(env) });
    if (request.method === "POST") return handleForm(request, env);
    return json({ ok: false, error: "Not allowed." }, 405, { Allow: "GET, POST" });
  },
};

const isReady = (env) => Boolean(env.SEND_EMAIL && env.FORM_FROM && env.FORM_TO);

async function handleForm(request, env) {
  // Accept forms only from this site's own pages.
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return answer(request, 403, "That form isn’t from this site.");
  if (!isReady(env)) return answer(request, 503, "Messages aren’t open yet.");
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY * 4) return answer(request, 413, "That message is too long.");

  let form;
  try {
    form = await request.formData();
  } catch {
    return answer(request, 400, "The form couldn’t be read.");
  }

  // People can't see the "website" box, so only bots fill it in. Drop those quietly.
  if (form.get("website")) return answer(request, 200);

  const name = oneLine(form.get("name"), 120);
  const email = oneLine(form.get("email"), 200);
  const message = text(form.get("message"), 5000);
  if (!name || !message) return answer(request, 400, "Please fill in your name and message.");
  if (!EMAIL.test(email)) return answer(request, 400, "Please check your email address.");

  const parcel = oneLine(form.get("parcel"), 200);
  const rows = [
    ["Name", name],
    ["Email", email],
    ["Phone", oneLine(form.get("phone"), 40)],
    ["Parcel", parcel],
    ["About", oneLine(form.get("topic"), 120)],
    ["Sent from", oneLine(form.get("form-name"), 60)],
  ].filter(([, value]) => value);

  try {
    await env.SEND_EMAIL.send({
      from: { email: env.FORM_FROM, name: "Taos Mesa Land website" },
      to: env.FORM_TO,
      replyTo: email,
      subject: `Website message: ${parcel || name}`.slice(0, 180),
      text: rows.map(([label, value]) => `${label}: ${value}`).join("\n") + `\n\n${message}\n`,
    });
  } catch (err) {
    // Log the reason, never the visitor's details.
    console.error("Form email failed:", err && err.code, err && err.message);
    return answer(request, 502, "Our mail service had a problem.");
  }
  return answer(request, 200);
}

/** Keep a value on one line, so nothing typed in a form can add email headers. */
const oneLine = (value, max) =>
  (typeof value === "string" ? value : "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, max);

/** Keep line breaks, drop other control characters. */
const text = (value, max) =>
  (typeof value === "string" ? value : "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim().slice(0, max);

/** The site's script asks for JSON. A browser without scripts gets a page. */
function answer(request, status, error) {
  const ok = status === 200;
  if ((request.headers.get("Accept") || "").includes("application/json")) {
    return json(ok ? { ok } : { ok, error }, status);
  }
  if (ok) return new Response(null, { status: 303, headers: { Location: "/thanks.html" } });
  return new Response(
    `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Message not sent</title><body style="font:18px/1.6 system-ui;max-width:34rem;margin:15vh auto;padding:0 24px"><h1>Your message didn’t go through</h1><p>${error} Use your browser’s Back button to try again.</p>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}
