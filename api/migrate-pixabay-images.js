export const config = { maxDuration: 60 };

const SUPABASE_URL = process.env.SUPABASE_URL || "https://rjmkuescftmslqchvrbx.supabase.co";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_CfC4B-dBj3KFzCpR4BHhXA_6ZPyZBkI";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "saniakundu7@gmail.com";
const STORAGE_BUCKET = "portfolio";
const STORAGE_BLOG_FOLDER = "blog";

function slugify(text) {
  return (text || "")
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 20000);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    let data = null;
    try { data = await res.json(); } catch {}
    return { res, data };
  } finally { clearTimeout(timer); }
}

async function supabaseHeaders(key, extra) {
  return {
    apikey: key,
    Authorization: "Bearer " + key,
    "Content-Type": "application/json",
    ...(extra || {}),
  };
}

function isPixabayImageUrl(url) {
  try { return new URL(url).hostname.indexOf("pixabay.com") >= 0; } catch { return false; }
}

async function downloadImage(url) {
  try {
    const { res, data } = await fetchJson(url, { method: "GET" }, 15000);
    if (!res.ok || !data) return { ok: false, error: "Download failed: " + res.status };
    const buffer = Buffer.from(await res.arrayBuffer());
    const contentType = res.headers.get("content-type") || "image/jpeg";
    return { ok: true, buffer, contentType };
  } catch (err) {
    return { ok: false, error: err.message || "Download error" };
  }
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
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token) {
    try { if (await checkAdminJwt(token)) return { ok: true, token }; } catch {}
  }
  return { ok: false };
}

async function getExistingPosts() {
  const url = SUPABASE_URL + "/rest/v1/site_content?section=eq.blog&select=content,updated_at";
  const { res, data } = await fetchJson(url, { method: "GET", headers: await supabaseHeaders(SUPABASE_ANON_KEY) }, 8000);
  if (!res.ok || !Array.isArray(data) || !data.length) return [];
  try {
    const parsed = JSON.parse(data[0].content || "{}");
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch { return []; }
}

async function saveBlogItems(items) {
  if (!SUPABASE_SERVICE_ROLE_KEY) {
    return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not configured" };
  }
  const body = JSON.stringify([{ section: "blog", content: JSON.stringify({ items }), updated_at: new Date().toISOString() }]);
  const { res, data } = await fetchJson(
    SUPABASE_URL + "/rest/v1/site_content?on_conflict=section",
    {
      method: "POST",
      headers: { ...(await supabaseHeaders(SUPABASE_SERVICE_ROLE_KEY)), Prefer: "resolution=merge-duplicates,return=minimal" },
      body: body,
    },
    10000
  );
  if (!res.ok) {
    const msg = (data && (data.message || data.hint)) || "unknown error";
    return { ok: false, error: "Supabase write failed (" + res.status + "): " + msg };
  }
  return { ok: true, count: items.length };
}

export default async function handler(req, res) {
  const auth = await authenticate(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: "Unauthorized. Admin login required." });
  }

  try {
    const posts = await getExistingPosts();
    const targetTitles = [
      "Freelancing for Students Beginner Guide",
      "Boost Your Blog with an AI Content Generator"
    ];
    const targetPosts = posts.filter(p => targetTitles.includes(p.title));
    if (targetPosts.length === 0) {
      return res.status(200).json({ ok: true, message: "No matching posts found to migrate", migrated: 0 });
    }

    const results = [];
    for (const post of targetPosts) {
      if (!post.image || !isPixabayImageUrl(post.image)) {
        results.push({ slug: post.slug, title: post.title, skipped: true, reason: "No Pixabay image to migrate" });
        continue;
      }
      const processed = await processPixabayImage(post.image, post.slug, post.altText || "");
      if (processed.permanentUrl) {
        post.image = processed.permanentUrl;
        results.push({ slug: post.slug, title: post.title, success: true, newUrl: processed.permanentUrl });
      } else {
        results.push({ slug: post.slug, title: post.title, success: false, error: processed.imageError });
      }
    }

    const saveResult = await saveBlogItems(posts);
    return res.status(200).json({ ok: saveResult.ok, migrated: results.filter(r => r.success).length, results, save: saveResult });
  } catch (err) {
    console.error("migrate-pixabay-images error:", err);
    return res.status(500).json({ ok: false, error: err.message || "Migration failed" });
  }
}