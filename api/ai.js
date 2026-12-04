export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const GROQ_API_KEY = process.env.GROQ_API_KEY;
  if (!GROQ_API_KEY) {
    return res.status(500).json({ ok: false, error: "Groq API key not configured" });
  }

  try {
    const { prompt, system } = req.body || {};
    if (!prompt) {
      return res.status(400).json({ ok: false, error: "Prompt is required" });
    }

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + GROQ_API_KEY,
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
        messages: [
          { role: "system", content: system || "You are a helpful assistant." },
          { role: "user", content: prompt }
        ],
        temperature: 0.7,
        max_tokens: 4000,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Groq API error:", data);
      return res.status(response.status).json({ ok: false, error: data.error?.message || "AI request failed" });
    }

    const result = data.choices?.[0]?.message?.content || "";
    return res.status(200).json({ ok: true, result: result.trim() });
  } catch (err) {
    console.error("AI error:", err);
    return res.status(500).json({ ok: false, error: "Internal server error" });
  }
}