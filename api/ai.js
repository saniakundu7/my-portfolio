const SUPABASE_URL = process.env.SUPABASE_URL || "https://rjmkuescftmslqchvrbx.supabase.co";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_CfC4B-dBj3KFzCpR4BHhXA_6ZPyZBkI";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "saniakundu7@gmail.com";

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 20000);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    let data = null;
    try { data = await res.json(); } catch {}
    return { res, data };
  } finally {
    clearTimeout(timer);
  }
}

async function checkAdminJwt(token) {
  const { res, data } = await fetchJson(
    SUPABASE_URL + "/auth/v1/user",
    {
      method: "GET",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
    },
    8000
  );
  return res.ok && data && (data.email || "").toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

async function authenticate(req) {
  const auth = req.headers.authorization || "";
  const secret = process.env.CRON_SECRET || "";
  if (secret && auth === "Bearer " + secret) return { ok: true, via: "cron" };
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token) {
    try {
      if (await checkAdminJwt(token)) return { ok: true, via: "admin", token: token };
    } catch {}
  }
  return { ok: false };
}

export default async function handler(req, res) {
  const auth = await authenticate(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: "Unauthorized. Admin login required." });
  }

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

    let lastErr = "";
    for (let attempt = 0; attempt <= 2; attempt++) {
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
          max_tokens: 2000,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const result = data.choices?.[0]?.message?.content || "";
        return res.status(200).json({ ok: true, result: result.trim() });
      }

      const data = await response.json().catch(() => ({}));
      lastErr = (data && (data.error?.message || data.error)) || "HTTP " + response.status;
      if ((response.status === 429 || response.status === 402 || response.status === 503) && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        continue;
      }
      return res.status(response.status).json({ ok: false, error: lastErr || "AI request failed" });
    }
    return res.status(429).json({ ok: false, error: lastErr || "AI quota exceeded" });
  } catch (err) {
    console.error("AI error:", err);
    return res.status(500).json({ ok: false, error: "Internal server error" });
  }
}