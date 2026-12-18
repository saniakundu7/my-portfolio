// Build-time prerenderer for blog posts.
// Fetches published posts from Supabase and generates a static HTML file per post
// with real title, body, canonical URL, and SEO metadata embedded in the initial HTML.
// Uses only SUPABASE_URL and SUPABASE_ANON_KEY (publishable key, already public).

const fs = require("fs");
const path = require("path");

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SITE_URL = process.env.SITE_URL || "https://saniakundu.vercel.app";

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error("FATAL: SUPABASE_URL and SUPABASE_ANON_KEY environment variables are required.");
  process.exit(1);
}

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function fmtDate(d) {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt)) return "";
  return dt.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
}

function readingTime(text) {
  const words = (text || "").trim().split(/\s+/).length;
  const mins = Math.max(1, Math.ceil(words / 200));
  return mins + " min read";
}

function escapeHtml(unsafe) {
  if (unsafe == null) return "";
  return String(unsafe)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeJsString(unsafe) {
  if (unsafe == null) return "";
  return String(unsafe)
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

async function fetchBlogContent() {
  const url = `${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/site_content?select=content&section=eq.blog`;
  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      Accept: "application/json",
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Supabase API failed: ${res.status} ${res.statusText} ${text}`);
  }

  const data = await res.json();
  if (!data || data.length === 0 || !data[0] || !data[0].content) {
    throw new Error("No blog content found in Supabase site_content table");
  }

  let parsed;
  try {
    parsed = JSON.parse(data[0].content);
  } catch (e) {
    throw new Error("Failed to parse blog content JSON: " + e.message);
  }

  return parsed;
}

function buildCategoriesHtml(categories) {
  if (!Array.isArray(categories) || categories.length === 0) return "";
  return categories.map((c) => `<span class="post-cat">${escapeHtml(c)}</span>`).join("");
}

function buildTagsHtml(tags) {
  if (!Array.isArray(tags) || tags.length === 0) return "";
  return tags.map((t) => `<span class="post-tag">${escapeHtml(t)}</span>`).join("");
}

function buildMetaHtml(post) {
  const parts = [];
  if (post.date) {
    parts.push(
      `<span class="post-meta-item"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg><time datetime="${escapeHtml(post.date)}">${fmtDate(post.date)}</time></span>`
    );
  }
  const rt = readingTime(post.content);
  parts.push(
    `<span class="post-meta-item"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>${escapeHtml(rt)}</span>`
  );
  return parts.join("");
}

function buildHeroHtml(post) {
  const altText = post.altText || post.title || "Blog post";
  const imageUrl = post.image || `${SITE_URL}/og-cover.jpg`;
  return `
    <div class="post-hero-img" id="postHeroImg" aria-hidden="false">
      <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(altText)}" loading="eager" onerror="this.onerror=null;this.src='${SITE_URL}/og-cover.jpg';this.alt='';this.style.objectFit='cover'">
    </div>
  `;
}

function buildJsonLd(post, canonicalUrl) {
  const image = post.image || `${SITE_URL}/og-cover.jpg`;
  const excerpt = post.excerpt || "";
  const datePublished = post.date || new Date().toISOString();
  const dateModified = post.updated_at || post.date || new Date().toISOString();
  const jsonld = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: excerpt,
    image: image,
    datePublished: datePublished,
    dateModified: dateModified,
    author: {
      "@type": "Person",
      name: "Sania Kundu",
      url: SITE_URL,
    },
    publisher: {
      "@type": "Organization",
      name: "Sania Kundu Portfolio",
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/favicon.png`,
      },
    },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": canonicalUrl,
    },
  };
  if (Array.isArray(post.tags) && post.tags.length) jsonld.keywords = post.tags.join(", ");
  if (Array.isArray(post.categories) && post.categories.length)
    jsonld.articleSection = post.categories.join(", ");
  return JSON.stringify(jsonld);
}

function buildPrerenderedData(post) {
  // Only include safe fields (no secrets)
  const safe = {
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt || "",
    content: post.content || "",
    date: post.date || "",
    updated_at: post.updated_at || "",
    image: post.image || "",
    altText: post.altText || "",
    categories: Array.isArray(post.categories) ? post.categories : [],
    tags: Array.isArray(post.tags) ? post.tags : [],
    published: post.published,
  };
  return JSON.stringify(safe);
}

function generatePostHtml(template, post, siteUrl) {
  const slug = post.slug || slugify(post.title);
  const canonicalUrl = `${siteUrl}/blog/${slug}`;
  const imageUrl = post.image || `${siteUrl}/og-cover.jpg`;
  const altText = post.altText || post.title || "Blog post";
  const excerpt = post.excerpt || `Read '${post.title}' by Sania Kundu on web development, AI and digital marketing.`;
  const metaDesc = post.excerpt || `Read '${post.title}' by Sania Kundu on web development, AI and digital marketing.`;

  let html = template;

  // Page title
  html = html.replace(
    '<title id="pageTitle">Blog Post | Sania Kundu</title>',
    `<title id="pageTitle">${escapeHtml(post.title)} | Sania Kundu</title>`
  );

  // Meta description (add if missing)
  const existingMetaDesc = html.match(/<meta name="description"[^>]*>/);
  if (existingMetaDesc) {
    html = html.replace(
      existingMetaDesc[0],
      `<meta name="description" content="${escapeHtml(metaDesc)}">`
    );
  } else {
    html = html.replace(
      '<meta name="robots" content="index, follow, max-image-preview:large">',
      `<meta name="description" content="${escapeHtml(metaDesc)}">\n<meta name="robots" content="index, follow, max-image-preview:large">`
    );
  }

  // Canonical URL
  html = html.replace(
    '<link rel="canonical" id="canonicalLink" href="https://saniakundu.vercel.app/blog-post.html">',
    `<link rel="canonical" id="canonicalLink" href="${escapeHtml(canonicalUrl)}">`
  );

  // OG title
  html = html.replace(
    '<meta property="og:title" id="ogTitle" content="Blog Post | Sania Kundu">',
    `<meta property="og:title" id="ogTitle" content="${escapeHtml(post.title)} | Sania Kundu">`
  );

  // OG description
  html = html.replace(
    '<meta property="og:description" id="ogDesc" content="Read the latest blog post by Sania Kundu.">',
    `<meta property="og:description" id="ogDesc" content="${escapeHtml(excerpt)}">`
  );

  // OG URL
  html = html.replace(
    '<meta property="og:url" id="ogUrl" content="https://saniakundu.vercel.app/blog-post.html">',
    `<meta property="og:url" id="ogUrl" content="${escapeHtml(canonicalUrl)}">`
  );

  // OG image
  html = html.replace(
    '<meta property="og:image" id="ogImage" content="https://saniakundu.vercel.app/og-cover.jpg">',
    `<meta property="og:image" id="ogImage" content="${escapeHtml(imageUrl)}">`
  );

  // OG image alt
  html = html.replace(
    '<meta property="og:image:alt" id="ogImageAlt" content="Blog post thumbnail">',
    `<meta property="og:image:alt" id="ogImageAlt" content="${escapeHtml(altText)}">`
  );

  // Twitter title
  html = html.replace(
    '<meta name="twitter:title" id="twitterTitle" content="Blog Post | Sania Kundu">',
    `<meta name="twitter:title" id="twitterTitle" content="${escapeHtml(post.title)} | Sania Kundu">`
  );

  // Twitter description
  html = html.replace(
    '<meta name="twitter:description" id="twitterDesc" content="Read the latest blog post by Sania Kundu.">',
    `<meta name="twitter:description" id="twitterDesc" content="${escapeHtml(excerpt)}">`
  );

  // Twitter image
  html = html.replace(
    '<meta name="twitter:image" id="twitterImage" content="https://saniakundu.vercel.app/og-cover.jpg">',
    `<meta name="twitter:image" id="twitterImage" content="${escapeHtml(imageUrl)}">`
  );

  // Twitter image alt
  html = html.replace(
    '<meta name="twitter:image:alt" id="twitterImageAlt" content="Blog post thumbnail">',
    `<meta name="twitter:image:alt" id="twitterImageAlt" content="${escapeHtml(altText)}">`
  );

  // Article published time
  html = html.replace(
    '<meta property="article:published_time" id="ogPublishedTime" content="">',
    `<meta property="article:published_time" id="ogPublishedTime" content="${escapeHtml(post.date || new Date().toISOString())}">`
  );

  // Article modified time
  html = html.replace(
    '<meta property="article:modified_time" id="ogModifiedTime" content="">',
    `<meta property="article:modified_time" id="ogModifiedTime" content="${escapeHtml(post.updated_at || post.date || new Date().toISOString())}">`
  );

  // Article tags
  const articleTags = Array.isArray(post.tags) && post.tags.length ? post.tags.join(",") : "";
  html = html.replace(
    '<meta property="article:tag" id="ogTags" content="">',
    `<meta property="article:tag" id="ogTags" content="${escapeHtml(articleTags)}">`
  );

  // JSON-LD
  const jsonLd = buildJsonLd(post, canonicalUrl);
  html = html.replace(
    '<script type="application/ld+json" id="jsonLdScript"></script>',
    `<script type="application/ld+json" id="jsonLdScript">${escapeHtml(jsonLd)}</script>`
  );

  // Breadcrumb title
  html = html.replace(
    '<span id="breadcrumbTitle">Post Title</span>',
    `<span id="breadcrumbTitle">${escapeHtml(post.title)}</span>`
  );

  // H1 title
  html = html.replace(
    '<h1 class="post-title" id="postTitle">Post Title</h1>',
    `<h1 class="post-title" id="postTitle">${escapeHtml(post.title)}</h1>`
  );

  // Categories
  html = html.replace(
    '<div class="post-categories" id="postCategories" aria-label="Categories"></div>',
    `<div class="post-categories" id="postCategories" aria-label="Categories">${buildCategoriesHtml(post.categories)}</div>`
  );

  // Meta (date + reading time)
  html = html.replace(
    '<div class="post-meta" id="postMeta"></div>',
    `<div class="post-meta" id="postMeta">${buildMetaHtml(post)}</div>`
  );

  // Hero image
  html = html.replace(
    '<div class="post-hero-img hidden" id="postHeroImg" aria-hidden="true"></div>',
    buildHeroHtml(post)
  );

  // Content (article body)
  html = html.replace(
    '<div class="post-content" id="postContent"></div>',
    `<div class="post-content" id="postContent">${post.content || ""}</div>`
  );

  // Tags
  const tagsHtml = buildTagsHtml(post.tags);
  const tagsDiv = tagsHtml
    ? `<div class="post-tags" id="postTags" aria-label="Tags">${tagsHtml}</div>`
    : '<div class="post-tags hidden" id="postTags" aria-label="Tags"></div>';
  html = html.replace(
    '<div class="post-tags hidden" id="postTags" aria-label="Tags"></div>',
    tagsDiv
  );

  // Inject prerendered data before the inline script block (which calls init()),
  // so init() takes the prerendered branch instead of falling through to Supabase.
  const prerenderedData = buildPrerenderedData(post);
  const dataScript = `<script>window.__PRERENDERED_POST__=${prerenderedData};</script>`;
  html = html.replace(
    '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>\n<script>\nvar SUPABASE_URL="https://rjmkuescftmslqchvrbx.supabase.co",SUPABASE_ANON_KEY="sb_publishable_CfC4B-dBj3KFzCpR4BHhXA_6ZPyZBkI";\nvar sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);',
    '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>\n' +
      dataScript +
      '\n<script>\nvar SUPABASE_URL="https://rjmkuescftmslqchvrbx.supabase.co",SUPABASE_ANON_KEY="sb_publishable_CfC4B-dBj3KFzCpR4BHhXA_6ZPyZBkI";\nvar sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);'
  );

  return html;
}

function generateSitemap(postUrls, siteUrl) {
  const staticUrls = [
    { loc: `${siteUrl}/`, changefreq: "weekly", priority: "1.0" },
    { loc: `${siteUrl}/about`, changefreq: "monthly", priority: "0.7" },
    { loc: `${siteUrl}/projects`, changefreq: "monthly", priority: "0.8" },
    { loc: `${siteUrl}/services`, changefreq: "monthly", priority: "0.8" },
    { loc: `${siteUrl}/contact`, changefreq: "monthly", priority: "0.6" },
    { loc: `${siteUrl}/blog`, changefreq: "daily", priority: "0.8" },
  ];

  const postEntries = postUrls.map((u) => ({ loc: u, changefreq: "weekly", priority: "0.7" }));

  const allUrls = [...staticUrls, ...postEntries];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${allUrls
  .map(
    (u) => `  <url>
    <loc>${escapeHtml(u.loc)}</loc>
    <changefreq>${escapeHtml(u.changefreq)}</changefreq>
    <priority>${escapeHtml(u.priority)}</priority>
  </url>`
  )
  .join("\n")}
</urlset>
`;

  const sitemapPath = path.join(__dirname, "..", "sitemap.xml");
  fs.writeFileSync(sitemapPath, xml);
  console.log(`Generated sitemap.xml with ${allUrls.length} URLs`);
}

async function main() {
  console.log("Starting blog prerendering...");

  let content;
  try {
    content = await fetchBlogContent();
  } catch (err) {
    console.error("FATAL: Failed to fetch blog content from Supabase:", err.message);
    process.exit(1);
  }

  const items = Array.isArray(content.items) ? content.items : [];
  const publishedPosts = items.filter(
    (p) => p && (p.published === true || p.published === "true")
  );

  console.log(`Found ${items.length} total posts, ${publishedPosts.length} published`);

  if (publishedPosts.length === 0) {
    console.warn("WARNING: No published blog posts to prerender");
  }

  // Read the blog-post.html template
  const templatePath = path.join(__dirname, "..", "blog-post.html");
  if (!fs.existsSync(templatePath)) {
    console.error("FATAL: Template file not found: " + templatePath);
    process.exit(1);
  }
  const template = fs.readFileSync(templatePath, "utf8");

  // Create output directory
  const blogDir = path.join(__dirname, "..", "blog");
  fs.mkdirSync(blogDir, { recursive: true });

  const postUrls = [];
  let failures = 0;

  for (const post of publishedPosts) {
    const slug = post.slug || slugify(post.title);
    if (!slug) {
      console.error(`FATAL: Post missing slug and title: ${JSON.stringify(post)}`);
      process.exit(1);
    }

    try {
      const html = generatePostHtml(template, post, SITE_URL);
      const outPath = path.join(blogDir, slug + ".html");
      fs.writeFileSync(outPath, html);
      postUrls.push(`${SITE_URL}/blog/${slug}`);
      console.log(`  OK: blog/${slug}.html`);
    } catch (err) {
      console.error(`  FAIL: blog/${slug}.html - ${err.message}`);
      failures++;
    }
  }

  // Always regenerate sitemap (even if some posts failed)
  try {
    generateSitemap(postUrls, SITE_URL);
  } catch (err) {
    console.error("FATAL: Failed to generate sitemap:", err.message);
    process.exit(1);
  }

  if (failures > 0) {
    console.error(`\nPrerendering completed with ${failures} failure(s).`);
    process.exit(1);
  }

  console.log(`\nPrerendering complete: ${publishedPosts.length} posts generated, sitemap updated.`);
}

main().catch((err) => {
  console.error("FATAL: Unhandled error:", err.message);
  process.exit(1);
});
