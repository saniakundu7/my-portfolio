export default async function handler(req, res) {
  const auth = req.headers.authorization || "";
  const expected = "Bearer " + (process.env.CRON_SECRET || "");

  if (auth !== expected) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }

  try {
    const targets = [
      process.env.SITE_URL || "https://saniakundu7.github.io/my-portfolio/",
      process.env.SITE_URL ? process.env.SITE_URL + "/about" : "https://saniakundu7.github.io/my-portfolio/#about",
      process.env.SITE_URL ? process.env.SITE_URL + "/projects" : "https://saniakundu7.github.io/my-portfolio/#projects",
      process.env.SITE_URL ? process.env.SITE_URL + "/contact" : "https://saniakundu7.github.io/my-portfolio/#contact",
    ];

    const results = [];
    for (const url of targets) {
      try {
        const r = await fetch(url, { method: "GET" });
        results.push({ url, status: r.status, ok: r.ok });
        if (!r.ok) {
          console.log("cron check down:", url, r.status);
        }
      } catch (err) {
        console.log("cron check failed:", url, err.message);
        results.push({ url, status: null, ok: false, error: err.message });
      }
    }

    console.log("cron ran", new Date().toISOString(), results);

    return res.status(200).json({ ok: true, checked: results });
  } catch (err) {
    console.log("cron error:", err);
    return res.status(500).json({ ok: false, error: "internal server error" });
  }
}
