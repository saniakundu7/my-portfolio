export const config = { maxDuration: 60 };

const SUPABASE_URL = process.env.SUPABASE_URL || "https://rjmkuescftmslqchvrbx.supabase.co";
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  "sb_publishable_CfC4B-dBj3KFzCpR4BHhXA_6ZPyZBkI";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "saniakundu7@gmail.com";
const SITE_URL = (process.env.SITE_URL || "https://saniakundu.vercel.app").replace(/\/+$/, "");
const STORAGE_BUCKET = "portfolio";
const STORAGE_BLOG_FOLDER = "blog";

const DEFAULT_SETTINGS = {
  enabled: true,
  language: "English",
  categories: ["AI", "Web Development", "Digital Marketing", "Career"],
  targetReader:
    "Beginners, students and small business owners in India who want practical, honest guidance on AI, websites and digital marketing.",
  authorPoints: [
    "I build websites, AI tools and digital marketing projects for students and small businesses.",
    "I work on AI and web projects at Brain Buzz and learn by shipping real projects at Disha Institute.",
    "I explain technology in simple language with real examples, no hype.",
  ],
  authorName: "Sania Kundu",
  tone: "Friendly, practical, honest. No clickbait, no fake promises.",
  saveAsDraft: false,
};

function slugify(text) {
  return (text || "")
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function todayISODate() {
  return new Date().toISOString().split("T")[0];
}

function dayOfYear(date) {
  const start = new Date(Date.UTC(date.getUTCFullYear(), 0, 0));
  return Math.floor((date - start) / 86400000);
}

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 20000);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    let data = null;
    try {
      data = await res.json();
    } catch {}
    return { res, data };
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, options, timeoutMs, maxRetries = 2) {
  let lastErr = "";
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const { res, data } = await fetchJson(url, options, timeoutMs);
    if (res.ok) return { res, data };
    const status = res.status || 0;
    lastErr = (data && (data.error || data.message || data.error_description)) || "HTTP " + status;
    if (status === 429 || status === 402 || status === 503) {
      if (attempt < maxRetries) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      return { res, data, _quota: true, _error: lastErr };
    }
    return { res, data, _error: lastErr };
  }
  return { res: { ok: false, status: 0 }, data: null, _quota: true, _error: lastErr };
}

const DAILY_LIMIT_SECTION = "blog_agent_usage";
const MAX_DAILY_GENERATIONS = 10;
const COOLDOWN_MS = 60000;

async function readDailyUsage() {
  try {
    const url = SUPABASE_URL + "/rest/v1/site_content?section=eq." + encodeURIComponent(DAILY_LIMIT_SECTION) + "&select=content,updated_at";
    const { res, data } = await fetchJson(url, { method: "GET", headers: await supabaseHeaders(SUPABASE_ANON_KEY) }, 8000);
    if (!res.ok || !Array.isArray(data) || !data.length) return { date: todayISODate(), count: 0, lastGen: 0 };
    const parsed = parseContent(data[0] && data[0].content);
    if (!parsed || typeof parsed !== "object") return { date: todayISODate(), count: 0, lastGen: 0 };
    if (parsed.date !== todayISODate()) return { date: todayISODate(), count: 0, lastGen: 0 };
    return { date: parsed.date, count: parsed.count || 0, lastGen: parsed.lastGen || 0 };
  } catch {
    return { date: todayISODate(), count: 0, lastGen: 0 };
  }
}

async function writeDailyUsage(usage) {
  try {
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
    if (!serviceKey) return;
    const url = SUPABASE_URL + "/rest/v1/site_content?on_conflict=section";
    const { res } = await fetchJson(url, {
      method: "POST",
      headers: { ...(await supabaseHeaders(serviceKey)), Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{ section: DAILY_LIMIT_SECTION, content: JSON.stringify(usage), updated_at: new Date().toISOString() }]),
    }, 10000);
    return res.ok;
  } catch {}
}

async function supabaseHeaders(key, extra) {
  return {
    apikey: key,
    Authorization: "Bearer " + key,
    "Content-Type": "application/json",
    ...(extra || {}),
  };
}

async function readSiteContent(section) {
  const url =
    SUPABASE_URL +
    "/rest/v1/site_content?section=eq." +
    encodeURIComponent(section) +
    "&select=content,updated_at";
  const { res, data } = await fetchJson(url, {
    method: "GET",
    headers: await supabaseHeaders(SUPABASE_ANON_KEY),
  }, 8000);
  if (!res.ok || !Array.isArray(data) || !data.length) return null;
  return data[0];
}

function parseContent(raw) {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  return {};
}

async function getSettings() {
  try {
    const row = await readSiteContent("blog_agent");
    const saved = parseContent(row ? row.content : null);
    return { ...DEFAULT_SETTINGS, ...(saved && typeof saved === "object" ? saved : {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

async function getExistingPosts() {
  try {
    const row = await readSiteContent("blog");
    const parsed = parseContent(row ? row.content : null);
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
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

async function callGroq(settings, category, existingPosts, overrides) {
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
  const existingTitles = existingPosts
    .slice(0, 40)
    .map((p) => "- " + (p.title || "") + " [" + (p.slug || "") + "]")
    .join("\n");
  const now = new Date();
  const prompt = [
    "You are the automatic blog agent for " + settings.authorName + ", who works on AI, web development and digital marketing projects (Brain Buzz, Disha Institute).",
    "TASK: Write ONE complete, ready-to-publish blog post for today, " + todayISODate() + ".",
    "Category for this post (do not change): " + category,
    overrides.keyword ? "Focus keyword (do not change): " + overrides.keyword : "Choose one practical, searchable focus keyword (2-5 words) for this category that an Indian beginner would search. Use a topic that has NOT been covered below.",
    "Language: " + settings.language,
    "Target reader: " + settings.targetReader,
    "Tone: " + (settings.tone || DEFAULT_SETTINGS.tone),
    "Author's background points (true facts from admin; use only as general background, NOT as first-person personal stories. NEVER write 'I built', 'my client', 'I remember', 'I follow for every client'. NEVER invent numbers, prices, dates, client names, results, or personal stories): " + JSON.stringify(settings.authorPoints || []),
    "",
    "Already published topics (do NOT repeat or nearly repeat any):",
    existingTitles || "(none yet)",
    "",
    "STRICT RULES:",
    "- 900-1300 words of real, useful content. Short paragraphs of 2-4 lines.",
    "- HTML only in the content part: use h2, h3, p, ul, li, strong, em, blockquote. NO h1 tag (the site adds its own title). No markdown.",
    "- Use 5-8 h2 headings, h3 only under an h2. Include the focus keyword in exactly one h2.",
    "- Put the focus keyword in the title and in the first 2-3 lines of the content.",
    "- Start with a warm intro paragraph, use bullet lists where helpful, add a practical step-by-step section, real-life Indian examples, common mistakes to avoid, and end with a short conclusion.",
    "- Add a <div class=\"faq\"> block with exactly 3 Q&A pairs (<h3>question?</h3><p>answer.</p>), each answer 1-2 short sentences. Questions are what a beginner would search for about the topic. Answers are general safe facts only: no prices, numbers, dates, statistics, client names, or personal stories. Plain HTML only, no markdown. Place this block just before the 'Facts to verify' section.",
    "- Never mention that you are AI or that this was auto-generated. Write as the author herself.",
    "- NO first-person personal stories. Do not write 'I built', 'my client', 'I remember', 'I follow for every client', hotel names, project names, or personal experiences. Write only in general tutorial style: 'you can', 'one way is', 'a beginner can'.",
    "- Mention ONLY tools, features and steps you are sure are real and correct. If you are not sure about a tool, do not mention it at all.",
    "- Do not write any price, number, statistic, date or limit unless you are sure it is correct. If unsure, keep it general (for example: 'limited free tier', 'check the official website').",
    "- Write at beginner level. Do not suggest heavy tools like Python, Google Colab, or model training for beginners.",
    "- Do not invent statistics, prices, rankings or quotes. If unsure, keep it general and practical.",
    "- Do NOT invent any personal story, client name, shop, or city (for example do not make up 'Jaipur ka tailor' or 'Darjeeling ki chai stall').",
    "- At the end of the post (after the FAQ block), add an h2 section 'Facts to verify' with a bulleted list of 3-5 things that must be manually checked before publishing (for example: tool names, free-tier limits, official website links, prices, steps).",
    "- Meta description: maximum 150 characters (hard limit 155). Count every character and keep it short.",
    "",
    "OUTPUT FORMAT (exactly this structure, nothing before JSON_START and nothing after HTML_END):",
    "JSON_START",
    '{"focusKeyword":"...","title":"40-65 chars, includes focus keyword","category":"' + category + '","slug":"3-6 words, lowercase, hyphens only","excerpt":"max 200 chars","metaTitle":"max 60 chars, format: Title | ' + settings.authorName + '","metaDescription":"max 150 chars, focus keyword once, count every character","tags":["3-6 lowercase tags"],"altText":"1 short sentence, 5-15 words"}',
    "JSON_END",
    "HTML_START",
    "...full blog HTML content here...",
    "HTML_END",
  ].join("\n");

  const groqUrl = "https://api.groq.com/openai/v1/chat/completions";
  let groqRes = null;
  for (let attempt = 0; attempt <= 2; attempt++) {
    const result = await fetchWithRetry(
      groqUrl,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + process.env.GROQ_API_KEY,
        },
        body: JSON.stringify({
          model: model,
          messages: [
            {
              role: "system",
              content:
                "You are an expert blog writer who writes in first person as the named author. Follow the output format exactly. Return only the meta JSON block and the HTML block, no markdown code fences.",
            },
            { role: "user", content: prompt },
          ],
          temperature: 0.7,
          max_tokens: 2500,
        }),
      },
      45000
    );
    groqRes = result;
    if (!result._quota && result.res && result.res.ok) break;
    if (attempt < 2) await sleep(1500 * (attempt + 1));
  }
  if (!groqRes || !groqRes.res || !groqRes.res.ok) {
    const errMsg = groqRes && groqRes._error ? groqRes._error : "Groq request failed";
    throw new Error("Groq failed: " + errMsg);
  }
  const data = groqRes.data || {};
  const text = ((data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "").trim();
  if (!text) throw new Error("Groq returned empty response");

  const metaMatch = text.match(/JSON_START([\s\S]*?)JSON_END/);
  const htmlMatch = text.match(/HTML_START([\s\S]*?)HTML_END/);
  let meta = null;
  if (metaMatch) {
    const raw = metaMatch[1].trim().replace(/^```(?:json)?|```$/g, "").trim();
    try {
      meta = JSON.parse(raw);
    } catch {
      const obj = raw.match(/\{[\s\S]*\}/);
      if (obj) {
        try {
          meta = JSON.parse(obj[0]);
        } catch {}
      }
    }
  }
  if (!meta || !meta.title) throw new Error("Could not parse blog metadata from AI output");

  // Hard-enforce meta description <= 155 chars: ask AI once to shorten, else truncate at last whole word + "."
  if (meta.metaDescription && String(meta.metaDescription).length > 155) {
    var shortened = await shortenMetaDescription(String(meta.metaDescription), meta.focusKeyword || "");
    if (shortened && String(shortened).length <= 155) {
      meta.metaDescription = shortened;
    } else {
      meta.metaDescription = enforceMetaDesc(String(meta.metaDescription));
    }
  }
  if (meta.metaDescription && String(meta.metaDescription).length > 155) {
    meta.metaDescription = enforceMetaDesc(String(meta.metaDescription));
  }

  let html = "";
  if (htmlMatch) {
    html = htmlMatch[1].trim();
  } else {
    // Fallback 1: content inside ```html ... ``` code fence
    const fenceMatch = text.match(/```(?:html)?\s*\n([\s\S]*?)\n```/);
    if (fenceMatch) html = fenceMatch[1].trim();
    // Fallback 2: from first HTML tag to end
    if (!html || html.length < 100) {
      const tagIdx = text.search(/<(h[1-6]|p|ul|ol|blockquote|div|section)/i);
      if (tagIdx >= 0) html = text.slice(tagIdx).trim();
    }
  }
  html = html.replace(/^```(?:html)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (!html || html.length < 400) throw new Error("AI content too short or missing");

  return { meta, html };
}

function cleanHtml(html) {
  return html
    .replace(/<h1[\s\S]*?<\/h1>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son\w+="[^"]*"/gi, "")
    .trim();
}

function enforceMetaDesc(text) {
  if (!text) return text;
  var s = String(text).trim();
  if (s.length <= 155) return s;
  var cut = s.lastIndexOf(" ", 154);
  if (cut <= 0) cut = 154;
  var out = s.slice(0, cut).trim();
  if (!out) out = s.slice(0, 154).trim();
  if (!/[.!?]$/.test(out)) out += ".";
  return out;
}

async function shortenMetaDescription(desc, keyword) {
  try {
    const groqUrl = "https://api.groq.com/openai/v1/chat/completions";
    const model = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
    var body = JSON.stringify({
      model: model,
      messages: [
        { role: "system", content: "You are an SEO expert. Shorten the meta description to maximum 150 characters. Return only the shortened description text, no quotes, no markdown." },
        { role: "user", content: "Shorten this meta description to <=150 characters, keep the focus keyword \"" + (keyword || "") + "\" if it fits naturally: " + desc }
      ],
      temperature: 0.3,
      max_tokens: 200
    });
    var result = await fetchWithRetry(groqUrl, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.GROQ_API_KEY }, body: body }, 30000);
    if (!result.res || !result.res.ok) return null;
    var data = result.data || {};
    var txt = ((data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "").trim();
    return txt || null;
  } catch {
    return null;
  }
}

function publishChecklist(post, image) {
  const missing = [];
  const ogCover = SITE_URL + "/og-cover.jpg";
  if (!image || image === ogCover) missing.push("featured image (real image, not og-cover fallback)");
  if (!post.seoTitle || post.seoTitle.length > 60) missing.push("SEO title (<= 60 chars)");
  if (!post.seoDescription || post.seoDescription.length > 155) missing.push("meta description (<= 155 chars)");
  if (!Array.isArray(post.tags) || post.tags.length < 1) missing.push("at least 1 tag");
  if (!post.excerpt) missing.push("excerpt");
  if (!post.altText) missing.push("image alt text");
  return missing;
}

function uniqueSlug(base, existingPosts) {
  let slug = slugify(base) || "blog-post";
  const taken = new Set(existingPosts.map((p) => p.slug));
  let candidate = slug;
  let n = 2;
  while (taken.has(candidate)) {
    candidate = slug + "-" + n;
    n += 1;
  }
  return candidate;
}

function cleanSearchWords(text, maxWords) {
  var stop = ["a", "an", "the", "for", "to", "of", "in", "on", "and", "or", "how", "with", "your", "you", "best", "simple", "easy", "guide", "tips", "ways", "small", "business", "learn", "learning", "start", "getting"];
  return (text || "")
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(function (w) { return w && stop.indexOf(w) < 0; })
    .slice(0, maxWords || 5)
    .join(" ")
    .trim();
}

function pixabayCategory(blogCategory) {
  var c = (blogCategory || "").toLowerCase();
  if (c.indexOf("market") >= 0 || c.indexOf("business") >= 0 || c.indexOf("career") >= 0) return "business";
  if (c.indexOf("web") >= 0 || c.indexOf("develop") >= 0 || c.indexOf("programming") >= 0 || c.indexOf("computer") >= 0) return "computer";
  if (/(^|\W)ai(\W|$)/.test(c)) return "computer";
  return "computer";
}

function pixabaySearchQueries(keyword, title, tags) {
  var queries = [];
  var seen = {};
  function add(q) {
    q = (q || "").trim();
    if (!q || seen[q]) return;
    seen[q] = true;
    queries.push(q);
  }
  // 1. Specific keywords from title: 3-word, then 2-word phrases, then singles
  var titleWords = cleanSearchWords(title, 8).split(/\s+/).filter(Boolean);
  for (var n = 3; n >= 2; n--) {
    for (var i = 0; i + n <= titleWords.length; i++) {
      add(titleWords.slice(i, i + n).join(" "));
    }
  }
  titleWords.forEach(add);
  // 2. Keywords from tags
  if (Array.isArray(tags)) {
    tags.forEach(function (t) { add(cleanSearchWords(t, 3)); });
  }
  // 3. Focus keyword fallback
  add(cleanSearchWords(keyword, 4));
  return queries.slice(0, 6);
}

var PIXABAY_BAD_WORDS = ["scrabble", "tile", "tiles", "alphabet", "font", "abstract", "texture", "pattern", "background", "airplane", "airplanes", "aircraft", "plane", "planes", "jet", "jets", "helicopter", "military", "war", "wars", "warfare", "weapon", "weapons", "gun", "guns", "soldier", "soldiers", "army", "navy", "battle", "tank", "missile", "warship", "ship", "ships", "boat", "boats", "animal", "animals", "dog", "cat", "bird", "birds", "horse", "fish", "wildlife"];
var PIXABAY_PREFERRED_WORDS = ["laptop", "computer", "website", "business", "smartphone", "office", "student"];

function tagTokens(tags) {
  return (tags || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function hasWord(tokens, word) {
  return tokens.indexOf(word) >= 0 || tokens.indexOf(word + "s") >= 0;
}

function evaluatePixabayHit(hit, focusWords) {
  var tokens = tagTokens(hit.tags || "");
  var bad = PIXABAY_BAD_WORDS.some(function (w) { return tokens.indexOf(w) >= 0; });
  var preferredHits = 0;
  PIXABAY_PREFERRED_WORDS.forEach(function (w) { if (hasWord(tokens, w)) preferredHits++; });
  var focusHits = 0;
  focusWords.forEach(function (w) { if (w.length > 2 && hasWord(tokens, w)) focusHits++; });
  var width = hit.imageWidth || 0;
  return {
    image: hit.fullHDURL || hit.largeImageURL || hit.webformatURL || hit.imageURL || "",
    width: width,
    bad: bad,
    focusHits: focusHits,
    preferredHits: preferredHits,
    score: preferredHits * 2 + focusHits,
    relevant: focusHits >= 1 || preferredHits >= 2,
    hd: !width || width >= 1200,
  };
}

function isPixabayImageUrl(url) {
  try {
    return new URL(url).hostname.indexOf("pixabay.com") >= 0;
  } catch {
    return false;
  }
}

async function downloadImage(url) {
  let lastError = "";
  for (let attempt = 0; attempt <= 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, { method: "GET", signal: controller.signal });
      if (!res.ok) {
        lastError = "HTTP " + res.status;
        try { await res.text(); } catch {}
        if (attempt < 2) await sleep(1500 * (attempt + 1));
        continue;
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      const contentType = res.headers.get("content-type") || "image/jpeg";
      return { ok: true, buffer, contentType };
    } catch (e) {
      lastError = e && e.message ? e.message : String(e);
      if (attempt < 2) await sleep(1500 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: "Download failed: " + lastError };
}

async function uploadToSupabaseStorage(buffer, contentType, fileName) {
  if (!SUPABASE_SERVICE_ROLE_KEY) {
    return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not configured" };
  }
  const storageUrl = SUPABASE_URL + "/storage/v1/object/" + STORAGE_BUCKET + "/" + STORAGE_BLOG_FOLDER + "/" + fileName;
  const { res, data } = await fetchJson(
    storageUrl,
    {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: "Bearer " + SUPABASE_SERVICE_ROLE_KEY,
        "Content-Type": contentType,
        "x-upsert": "true",
      },
      body: buffer,
    },
    20000
  );
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || "Upload failed";
    return { ok: false, error: "Supabase storage upload failed (" + res.status + "): " + msg };
  }
  const publicUrl = SUPABASE_URL + "/storage/v1/object/public/" + STORAGE_BUCKET + "/" + STORAGE_BLOG_FOLDER + "/" + fileName;
  return { ok: true, publicUrl };
}

async function processPixabayImage(pixabayUrl, slug, altText) {
  if (!pixabayUrl || !isPixabayImageUrl(pixabayUrl)) {
    return { permanentUrl: "", imageError: "Invalid or non-Pixabay URL" };
  }
  const download = await downloadImage(pixabayUrl);
  if (!download.ok) {
    return { permanentUrl: "", imageError: "Download failed: " + download.error };
  }
  const ext = download.contentType.split("/")[1] || "jpg";
  const safeAlt = (altText || slug || "blog").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 50);
  const fileName = safeAlt + "-" + Date.now() + "." + ext;
  const upload = await uploadToSupabaseStorage(download.buffer, download.contentType, fileName);
  if (!upload.ok) {
    return { permanentUrl: "", imageError: "Upload failed: " + upload.error };
  }
  return { permanentUrl: upload.publicUrl, imageError: "" };
}

async function fetchPixabayImage(keyword, altText, blogCategory, title, tags) {
  const key = process.env.PIXABAY_API_KEY;
  if (!key) return { image: "", imageError: "PIXABAY_API_KEY not configured" };
  var category = pixabayCategory(blogCategory);
  var usedImages = new Set();
  try {
    var existing = await getExistingPosts();
    existing.forEach(function (p) { if (p.image) usedImages.add(p.image); });
  } catch {}
  var focusWords = cleanSearchWords((keyword || "") + " " + (title || ""), 10).split(/\s+/).filter(Boolean);

  // 1. Topic-specific queries from title/tags/keyword
  var queries = pixabaySearchQueries(keyword, title, tags);
  if (category && queries.indexOf(category) < 0) queries.push(category);
  // 2. Broad fallback queries when topic-specific ones return nothing
  var broadQueries = ["artificial intelligence", "digital art", "technology", "computer", "blogging"];
  broadQueries.forEach(function (q) { if (queries.indexOf(q) < 0) queries.push(q); });

  var lastResort = "";
  var tried = 0;
  var maxSearches = 6;
  for (var i = 0; i < queries.length; i++) {
    // Prioritize topic-specific (first 3), then broad fallbacks; cap total searches
    if (i >= 3 && broadQueries.indexOf(queries[i]) < 0) continue;
    if (tried >= maxSearches) break;
    var q = encodeURIComponent(queries[i].slice(0, 60));
    // Broad fallbacks: skip category filter (Pixabay category too restrictive for generic terms)
    var useCategory = (i < 3) || (queries[i] === category);
    var url =
      "https://pixabay.com/api/?key=" + key +
      "&q=" + q +
      "&image_type=photo&orientation=horizontal&order=popular" +
      (useCategory ? "&category=" + category : "") +
      "&per_page=20&safesearch=true";
    let pixRes = null;
    for (let attempt = 0; attempt <= 2; attempt++) {
      const result = await fetchWithRetry(url, { method: "GET" }, 8000);
      pixRes = result;
      if (!result._quota && result.res && result.res.ok) break;
      if (attempt < 2) await sleep(1500 * (attempt + 1));
    }
    if (!pixRes || !pixRes.res || !pixRes.res.ok) {
      console.log("[Pixabay] request failed q=" + queries[i] + " status=" + (pixRes && pixRes.res ? pixRes.res.status : 0) + " err=" + (pixRes && pixRes._error ? pixRes._error : "no response"));
      tried++; continue;
    }
    const data = pixRes.data || {};
    if (!data || !Array.isArray(data.hits)) {
      console.log("[Pixabay] invalid response q=" + queries[i] + " status=" + (pixRes.res.status || 0));
      tried++; continue;
    }
    console.log("[Pixabay] q=" + queries[i] + " hits=" + data.hits.length + " status=" + (pixRes.res.status || 0));
    tried++;
    for (var j = 0; j < data.hits.length; j++) {
      var ev = evaluatePixabayHit(data.hits[j], focusWords);
      if (ev.bad || !ev.image || !ev.hd) continue;
      if (usedImages.has(ev.image)) continue;
      if (!lastResort) lastResort = ev.image;
      if (!ev.relevant) continue;
      return { image: ev.image, imageError: "" };
    }
  }
  if (lastResort) return { image: lastResort, imageError: "" };
  return { image: "", imageError: "No relevant Pixabay image found" };
}

async function publishToBlogger(post, html) {
  const blogId = process.env.BLOG_ID;
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
  if (!blogId || !clientId || !clientSecret || !refreshToken) {
    return { ok: false, error: "Blogger env vars missing (BLOG_ID / GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN)" };
  }
  const tokenRes = await fetchJson(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }).toString(),
    },
    10000
  );
  if (!tokenRes.res.ok || !tokenRes.data || !tokenRes.data.access_token) {
    return { ok: false, error: "Google token refresh failed: " + ((tokenRes.data && tokenRes.data.error_description) || tokenRes.res.status) };
  }
  const accessToken = tokenRes.data.access_token;
  let content = html;
  if (post.image) {
    content =
      '<p><img src="' + post.image + '" alt="' + String(post.altText || post.title).replace(/"/g, "&quot;") + '" style="max-width:100%;height:auto;" /></p>\n' + html;
  }
  const labels = [...new Set([post.categories[0], ...(post.tags || [])].filter(Boolean))];
  const { res, data } = await fetchJson(
    "https://www.googleapis.com/blogger/v3/blogs/" + encodeURIComponent(blogId) + "/posts?isDraft=false",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
      body: JSON.stringify({ kind: "blogger#post", title: post.title, content: content, labels: labels }),
    },
    15000
  );
  if (!res.ok) {
    return { ok: false, error: "Blogger publish failed (" + res.status + "): " + ((data && data.error && data.error.message) || "unknown error") };
  }
  return { ok: true, id: data.id, url: data.url };
}

async function saveBlogItems(items, adminToken) {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!serviceKey && !adminToken) {
    return {
      ok: false,
      skipped: true,
      error:
        "SUPABASE_SERVICE_ROLE_KEY Vercel me missing hai. Vercel Settings > Environment Variables me Supabase Dashboard (Settings > API > service_role) ki key add karke redeploy karo, phir post portfolio /blog par bhi auto dikhega. Blogger par publish ho gaya hai.",
    };
  }
  const body = JSON.stringify([
    { section: "blog", content: JSON.stringify({ items: items }), updated_at: new Date().toISOString() },
  ]);
  const headers = adminToken
    ? { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + adminToken, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }
    : { ...(await supabaseHeaders(serviceKey)), Prefer: "resolution=merge-duplicates,return=minimal" };
  const { res, data } = await fetchJson(
    SUPABASE_URL + "/rest/v1/site_content?on_conflict=section",
    {
      method: "POST",
      headers: headers,
      body: body,
    },
    10000
  );
  if (!res.ok) {
    const msg = (data && (data.message || data.hint)) || "unknown error";
    const hint = /permission denied/i.test(msg)
      ? " Supabase SQL Editor mein ye chalao: grant all on public.site_content to service_role;"
      : "";
    return { ok: false, error: "Supabase write failed (" + res.status + "): " + msg + hint };
  }
  return { ok: true, count: items.length };
}

async function publishToSupabase(post, existingPosts, adminToken) {
  return saveBlogItems([...existingPosts, post], adminToken);
}

async function notifyByEmail(post, { status, reason, link, bloggerResult }) {
  const apiKey = process.env.BREVO_API_KEY;
  const fromEmail = process.env.FROM_EMAIL;
  if (!apiKey || !fromEmail) return { ok: false, skipped: true };
  const toEmail = process.env.TO_EMAIL || ADMIN_EMAIL;
  const statusLabel = status === "published" ? "Published" : "Draft";
  const siteLink = link || (post.slug ? SITE_URL + "/blog/" + post.slug : SITE_URL + "/admin.html");
  const reasonHtml = reason ? "<p><strong>Reason (saved as draft):</strong> " + reason + "</p>" : "";
  const html =
    "<h2>Blog Agent ran: " + post.title + "</h2>" +
    "<p><strong>Status:</strong> " + statusLabel + "</p>" +
    reasonHtml +
    "<p><strong>Category:</strong> " + post.categories.join(", ") + "</p>" +
    "<p><strong>Link:</strong> <a href=\"" + siteLink + "\">" + siteLink + "</a></p>" +
    (bloggerResult && bloggerResult.url ? "<p><strong>Blogger:</strong> <a href=\"" + bloggerResult.url + "\">" + bloggerResult.url + "</a></p>" : "") +
    "<p>" + (post.excerpt || "") + "</p>";
  try {
    const { res } = await fetchJson(
      "https://api.brevo.com/v3/smtp/email",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "api-key": apiKey, Accept: "application/json" },
        body: JSON.stringify({
          sender: { name: process.env.FROM_NAME || "Sania Kundu Blog Agent", email: fromEmail },
          to: [{ email: toEmail }],
          subject: "Blog Agent: " + post.title + " (" + statusLabel + ")",
          htmlContent: html,
        }),
      },
      8000
    );
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}

export default async function handler(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  const action = url.searchParams.get("action") || (req.body && req.body.action) || "";
  const auth = await authenticate(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: "Unauthorized. Cron secret ya admin login required hai." });
  }

  // Daily generation limit + cooldown
  const usage = await readDailyUsage();
  if (usage.count >= MAX_DAILY_GENERATIONS) {
    return res.status(429).json({
      ok: false,
      error: "Daily blog generation limit reached (" + MAX_DAILY_GENERATIONS + " per day). Try again tomorrow.",
      dailyLimit: true,
    });
  }
  const now = Date.now();
  if (usage.lastGen && now - usage.lastGen < COOLDOWN_MS) {
    return res.status(429).json({
      ok: false,
      error: "Cooldown active. Wait " + Math.ceil((COOLDOWN_MS - (now - usage.lastGen)) / 1000) + " seconds before generating again.",
      cooldown: true,
    });
  }

  try {
    const settings = await getSettings();

    if (action === "status") {
      const existing = await getExistingPosts();
      return res.status(200).json({
        ok: true,
        via: auth.via,
        configured: {
          groq: !!process.env.GROQ_API_KEY,
          pixabay: !!process.env.PIXABAY_API_KEY,
          blogger: !!(process.env.BLOG_ID && process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN),
          supabaseWrite: !!(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY),
          brevo: !!(process.env.BREVO_API_KEY && process.env.FROM_EMAIL),
          cronSecret: !!process.env.CRON_SECRET,
        },
        settings: {
          enabled: settings.enabled !== false,
          language: settings.language,
          categories: settings.categories,
          targetReader: settings.targetReader,
          authorName: settings.authorName,
        },
        existingPosts: existing.length,
        siteUrl: SITE_URL,
      });
    }

    const body = req.method === "POST" && req.body && typeof req.body === "object" ? req.body : {};
    const force = url.searchParams.get("force") === "1" || body.force === true;
    const dryRun = url.searchParams.get("dryRun") === "1" || body.dryRun === true;

    // Alternate-day gate: publish only every other day
    const today = todayISODate();
    const yesterday = new Date(Date.now() - 86400000).toISOString().split("T")[0];
    const lastPublishDate = settings.lastPublishDate || "";
    if (!force && !dryRun) {
      if (lastPublishDate === today) {
        return res.status(200).json({ ok: true, skipped: true, reason: "Aaj pehle hi publish ho chuka hai. Kal publish hoga." });
      }
      if (lastPublishDate === yesterday) {
        return res.status(200).json({ ok: true, skipped: true, reason: "Kal publish hua tha — alternate day pe next blog publish hoga." });
      }
    }

    if (settings.enabled === false && !force && !dryRun) {
      return res.status(200).json({ ok: true, skipped: true, reason: "Auto blog agent disabled hai (admin panel se ON karo, ya force=true se abhi publish karo)." });
    }

    if (!process.env.GROQ_API_KEY) {
      return res.status(500).json({ ok: false, error: "GROQ_API_KEY Vercel me configured nahi hai." });
    }
    const hasBlogger = !!(process.env.BLOG_ID && process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN);
    const hasSupabaseWrite = !!(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY);
    if (!hasBlogger && !hasSupabaseWrite && !dryRun) {
      return res.status(500).json({
        ok: false,
        error: "Publish destination configured nahi hai. Blogger ke liye BLOG_ID + GOOGLE_* vars, ya portfolio ke liye SUPABASE_SERVICE_ROLE_KEY add karo.",
      });
    }

    const categories = Array.isArray(settings.categories) && settings.categories.length ? settings.categories : DEFAULT_SETTINGS.categories;
    const now = new Date();
    const rotatedCategory = categories[dayOfYear(now) % categories.length];
    const category = body.category && categories.includes(body.category) ? body.category : rotatedCategory;

    const existingPosts = await getExistingPosts();
    const overrides = { keyword: body.keyword || url.searchParams.get("keyword") || "" };

    const { meta, html } = await callGroq(settings, category, existingPosts, overrides);
    const cleanContent = cleanHtml(html);
    const slug = uniqueSlug(meta.slug || meta.title, existingPosts);
    const tags = Array.isArray(meta.tags) ? meta.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 6) : [];

    const pix = await fetchPixabayImage(meta.focusKeyword || "", meta.altText || "", category, meta.title || "", tags);
    let image = pix.image || "";
    let imageError = pix.imageError || "";
    if (image) {
      try {
        const processed = await processPixabayImage(image, slug, meta.altText || "");
        if (processed.permanentUrl) {
          image = processed.permanentUrl;
          imageError = "";
        } else {
          imageError = processed.imageError || "Image processing failed";
          console.log("[Pixabay] processPixabayImage failed for slug=" + slug + " err=" + processed.imageError);
          image = "";
        }
      } catch (e) {
        imageError = e && e.message ? e.message : String(e);
        console.log("[Pixabay] processPixabayImage error for slug=" + slug + " err=" + imageError);
        image = "";
      }
    }
    if (!image) {
      // Generic topic image fallback (not og-cover intro card) — runs for draft & publish alike
      try {
        var generic = await fetchPixabayImage(category || "technology", meta.altText || "", category, category || "technology", []);
        if (generic.image) {
          var processed = await processPixabayImage(generic.image, slug, meta.altText || (category || "blog"));
          if (processed.permanentUrl) {
            image = processed.permanentUrl;
            imageError = "";
          } else {
            console.log("[Pixabay] generic processPixabayImage failed for slug=" + slug + " err=" + processed.imageError);
          }
        } else {
          console.log("[Pixabay] generic fetchPixabayImage returned no image for slug=" + slug + " err=" + generic.imageError);
        }
      } catch (e) {
        console.log("[Pixabay] generic fallback error: " + (e && e.message ? e.message : String(e)));
      }
      if (!image) {
        image = SITE_URL + "/og-cover.jpg";
        imageError = "";
        console.log("[Pixabay] all fallbacks exhausted, using og-cover for slug=" + slug);
      }
    }

    const post = {
      id: "auto-" + Date.now(),
      title: String(meta.title || "").trim(),
      slug: slug,
      categories: [category],
      date: todayISODate(),
      excerpt: String(meta.excerpt || "").slice(0, 200),
      content: cleanContent,
      image: image,
      tags: tags,
      seoTitle: String(meta.metaTitle || "").slice(0, 60),
      seoDescription: String(meta.metaDescription || "").slice(0, 155),
      updated_at: new Date().toISOString(),
      author: settings.authorName || DEFAULT_SETTINGS.authorName,
      hideGoogle: false,
      source: "blog-agent",
      focusKeyword: String(meta.focusKeyword || ""),
      altText: String(meta.altText || "") || String((category || "blog") + " blog post: " + (meta.title || "")).slice(0, 120),
    };

    let shouldPublish = false;
    let publishReason = "";
    const isManualPublish = auth.via === "admin";
    if (isManualPublish) {
      // Manual "Publish One Blog Now" always publishes (checklist only); ignore auto-publish saveAsDraft
      const missing = publishChecklist(post, image);
      if (missing.length > 0) {
        shouldPublish = false;
        publishReason = "Checklist failed: " + missing.join(", ");
      } else {
        shouldPublish = true;
        publishReason = "";
      }
    } else if (settings.saveAsDraft === true) {
      // Scheduled cron: respect auto-publish saveAsDraft setting
      shouldPublish = false;
      publishReason = "Save as draft is ON";
    } else {
      const missing = publishChecklist(post, image);
      if (missing.length > 0) {
        shouldPublish = false;
        publishReason = "Checklist failed: " + missing.join(", ");
      } else {
        shouldPublish = true;
        publishReason = "";
      }
    }
    post.published = shouldPublish;

    if (dryRun) {
      return res.status(200).json({
        ok: true,
        dryRun: true,
        status: shouldPublish ? "published" : "draft",
        reason: publishReason,
        post: { ...post, content: undefined, contentLength: cleanContent.length },
        imageError: imageError || null,
      });
    }

    const blogger = shouldPublish
      ? (hasBlogger ? await publishToBlogger(post, cleanContent) : { ok: false, skipped: true, error: "Blogger env vars missing" })
      : { ok: false, skipped: true, error: "Saved as draft; Blogger publish skipped" };
    if (blogger.ok && blogger.url) post.bloggerUrl = blogger.url;

    const site = await publishToSupabase(post, existingPosts, auth.via === "admin" ? auth.token : "");

    const statusLabel = shouldPublish ? "published" : "draft";
    const link = shouldPublish ? (SITE_URL + "/blog/" + post.slug) : (SITE_URL + "/admin.html");
    const email = await notifyByEmail(post, { status: statusLabel, reason: publishReason, link: link, bloggerResult: blogger });

    const siteOk = site.ok;
    if (siteOk) {
      settings.lastPublishDate = today;
      try {
        const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
        if (serviceKey) {
          await fetchJson(SUPABASE_URL + "/rest/v1/site_content?on_conflict=section", {
            method: "POST",
            headers: { ...(await supabaseHeaders(serviceKey)), Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify([{ section: "blog_agent", content: JSON.stringify(settings), updated_at: new Date().toISOString() }]),
          }, 10000);
        }
      } catch {}
      usage.count += 1;
      usage.lastGen = Date.now();
      await writeDailyUsage(usage);
    }
    return res.status(siteOk ? 200 : 502).json({
      ok: siteOk,
      via: auth.via,
      status: statusLabel,
      reason: publishReason,
      title: post.title,
      slug: post.slug,
      category: category,
      keyword: post.focusKeyword,
      date: post.date,
      image: image || null,
      imageError: imageError || null,
      excerpt: post.excerpt,
      tags: post.tags,
      siteUrl: SITE_URL + "/blog/" + post.slug,
      blogger: blogger,
      site: site,
      email: email,
    });
  } catch (err) {
    console.error("blog-agent error:", err);
    return res.status(500).json({ ok: false, error: err.message || "Blog agent failed" });
  }
}
