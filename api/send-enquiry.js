export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const BREVO_API_KEY = process.env.BREVO_API_KEY;
  const TO_EMAIL = process.env.TO_EMAIL || "saniakundu7@gmail.com";
  const FROM_EMAIL = process.env.FROM_EMAIL || "noreply@yourdomain.com";
  const FROM_NAME = process.env.FROM_NAME || "Portfolio";

  if (!BREVO_API_KEY) {
    return res.status(500).json({ ok: false, error: "Email service not configured" });
  }

  try {
    const { name, email, service, message } = req.body || {};

    if (!name || !email || !message) {
      return res.status(400).json({ ok: false, error: "Missing required fields" });
    }

    const emailHtml = `
      <h2>New Enquiry from Portfolio</h2>
      <p><strong>Name:</strong> ${name}</p>
      <p><strong>Email:</strong> ${email}</p>
      <p><strong>Service:</strong> ${service || "Not specified"}</p>
      <p><strong>Message:</strong><br>${message}</p>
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
        subject: "New Enquiry from " + name,
        htmlContent: emailHtml,
        replyTo: { email: email, name: name },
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