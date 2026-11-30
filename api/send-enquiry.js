export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const RESEND_API_KEY = process.env.RESEND_API_KEY;
  const TO_EMAIL = process.env.TO_EMAIL || "saniakundu7@gmail.com";
  const FROM_EMAIL = process.env.FROM_EMAIL || "onboarding@resend.dev";

  if (!RESEND_API_KEY) {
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

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + RESEND_API_KEY,
      },
      body: JSON.stringify({
        from: "Portfolio <" + FROM_EMAIL + ">",
        to: [TO_EMAIL],
        subject: "New Enquiry from " + name,
        html: emailHtml,
        reply_to: email,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Resend error:", data);
      return res.status(response.status).json({ ok: false, error: data.message || "Email send failed" });
    }

    return res.status(200).json({ ok: true, id: data.id });
  } catch (err) {
    console.error("Email error:", err);
    return res.status(500).json({ ok: false, error: "Internal server error" });
  }
}
