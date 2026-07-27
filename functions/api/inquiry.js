/**
 * Cloudflare Pages Function — handles both site forms
 * (general-contact and parcel-inquiry) posted to /api/inquiry.
 *
 * Setup (one time, see README "Forms on Cloudflare Pages"):
 *   1. Cloudflare dashboard → Email Routing: enable on the taosmesa.land
 *      zone and verify your destination address (e.g. alhv@pm.me).
 *   2. Add a `send_email` binding named SEND_EMAIL to this Pages project
 *      (wrangler.toml snippet in the README).
 *   3. Set the FORM_FROM and FORM_TO environment variables in the Pages
 *      project settings, e.g.
 *        FORM_FROM = forms@taosmesa.land   (must be on the zone)
 *        FORM_TO   = your verified destination address
 *
 * If the binding isn't configured yet, the function still redirects the
 * visitor to /thanks.html and logs the submission, so the form never
 * hard-fails while you finish setup.
 */
import { EmailMessage } from "cloudflare:email";

export async function onRequestPost(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const thanks = new Response(null, {
    status: 303,
    headers: { Location: `${url.origin}/thanks.html` },
  });

  let form;
  try {
    form = await request.formData();
  } catch {
    return thanks;
  }

  // Honeypot: bots fill the hidden "bot-field"; drop silently.
  if (form.get("bot-field")) return thanks;

  const fields = {};
  for (const [k, v] of form.entries()) {
    if (k === "bot-field" || k === "form-name") continue;
    fields[k] = String(v).slice(0, 2000);
  }
  const formName = form.get("form-name") || "website-form";
  const parcel = fields.parcel || fields.slug || "";
  const subject = parcel
    ? `[taosmesa.land] ${formName}: ${parcel}`
    : `[taosmesa.land] ${formName}`;

  const body = Object.entries(fields)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");

  if (env.SEND_EMAIL && env.FORM_FROM && env.FORM_TO) {
    const raw =
      `From: Taos Mesa Land <${env.FORM_FROM}>\r\n` +
      `To: ${env.FORM_TO}\r\n` +
      (fields.email ? `Reply-To: ${fields.email}\r\n` : "") +
      `Subject: ${subject}\r\n` +
      `Content-Type: text/plain; charset=utf-8\r\n\r\n` +
      body + `\r\n`;
    try {
      await env.SEND_EMAIL.send(new EmailMessage(env.FORM_FROM, env.FORM_TO, raw));
    } catch (e) {
      console.error("form email failed:", e, "\nsubmission:\n" + body);
    }
  } else {
    console.log("form submission (email binding not configured):\n" + body);
  }

  return thanks;
}
