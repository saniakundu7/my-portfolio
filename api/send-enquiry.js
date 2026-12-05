export default async function handler(req, res) {
  const allowedOrigins = new Set([
    "https://saniakundu7.github.io",
    "https://saniakundu.vercel.app",
  ]);
  if (process.env.SITE_URL) {
    try {
      allowedOrigins.add(new URL(process.env.SITE_URL).origin);
    } catch {
      console.error("Invalid SITE_URL configuration");
    }
  }

  const origin = req.headers.origin;
  if (origin && !allowedOrigins.has(origin)) {
    return res.status(403).json({ ok: false, error: "Origin not allowed" });
  }
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }

  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const BREVO_API_KEY = process.env.BREVO_API_KEY;
  const TO_EMAIL = process.env.TO_EMAIL || "saniakundu7@gmail.com";
  const FROM_EMAIL = process.env.FROM_EMAIL;
  const FROM_NAME = process.env.FROM_NAME || "Portfolio";

  if (!BREVO_API_KEY || !FROM_EMAIL) {
    return res.status(500).json({ ok: false, error: "Email service is not fully configured. Set BREVO_API_KEY and FROM_EMAIL." });
  }

  try {
    const { name, email, service, message } = req.body || {};

    if (typeof name !== "string" || !name.trim() ||
        typeof email !== "string" || !email.trim() ||
        typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ ok: false, error: "Missing required fields" });
    }

    const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[char]);
    const safeName = escapeHtml(name.trim());
    const safeEmail = escapeHtml(email.trim());
    const safeService = escapeHtml(typeof service === "string" ? service : "Not specified");
    const safeMessage = escapeHtml(message.trim()).replace(/\r?\n/g, "<br>");

    const emailHtml = `
      <h2>New Enquiry from Portfolio</h2>
      <p><strong>Name:</strong> ${safeName}</p>
      <p><strong>Email:</strong> ${safeEmail}</p>
      <p><strong>Service:</strong> ${safeService}</p>
      <p><strong>Message:</strong><br>${safeMessage}</p>
    `;

    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": BREVO_API_KEY,
        "Accept": "application/json",
      },
      body: JSON.stringify({
        sender: { name: FROM_NAME, email: FROM_EMAIL },
        to: [{ email: TO_EMAIL }],
        subject: "New Enquiry from " + name.trim(),
        htmlContent: emailHtml,
        replyTo: { email: email.trim(), name: name.trim() },
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Brevo error:", data);
      return res.status(response.status).json({ ok: false, error: data.message || "Email send failed" });
    }

    return res.status(200).json({ ok: true, id: data.messageId });
  } catch (err) {
    console.error("Email error:", err);
    return res.status(500).json({ ok: false, error: "Internal server error" });
  }
}