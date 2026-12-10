# Sania Kundu – Portfolio

Personal portfolio: AI, digital marketing and web projects (Disha Institute, Brain Buzz).

## Files

- `index.html` – public portfolio. Loads saved content from Supabase `site_content`.
- `blog.html` – blog listing page with featured post, category filter, search, pagination.
- `blog-post.html` – single blog post with hero image, table of contents, reading time, share buttons, tags, related posts, prev/next navigation.
- `admin.html` – admin panel: login, content editor, enquiry inbox, blog management with Tiptap rich text editor, AI assistance, auto-save, live preview.
- `api/ai.js` – Vercel serverless function for AI features (Groq API).
- `api/send-enquiry.js` – Vercel serverless function for sending enquiry emails via Brevo.
- `api/cron.js` – Vercel serverless function for cron health checks.
- `api/blog-agent.js` – Auto-publish Blog Agent: roz ek naya blog likhkar Blogger + portfolio par publish karta hai (Groq + Pixabay). Vercel Cron se daily 8:30 baje IST chalta hai (`0 3 * * *` UTC) ya admin panel se "Publish One Blog Now" dabane par.
- `supabase-rls.sql` – database tables, security policies and starter content.
- `vercel.json` – Vercel configuration with clean URLs and rewrites.

## Setup

1. Open `supabase-rls.sql` in the Supabase SQL Editor and run it.
2. In Supabase, go to Authentication → Users and create the admin user with email `saniakundu7@gmail.com` (or change the email in `supabase-rls.sql`).
3. Open `admin.html`, sign in, edit a section and press Save.
4. Open `index.html` to see the changes.

### Environment Variables (Vercel)

Add these in Vercel Project Settings → Environment Variables:

- `BREVO_API_KEY` – for sending enquiry emails (get from brevo.com, formerly Sendinblue)
- `TO_EMAIL` – where to send enquiries (default: saniakundu7@gmail.com)
- `FROM_EMAIL` – a sender email verified in Brevo; required for sending
- `FROM_NAME` – sender name (default: "Portfolio")
- `GROQ_API_KEY` – **required for AI features** in admin panel (get from console.groq.com)
- `CRON_SECRET` – secret for cron health check endpoint
- `SITE_URL` – your production URL (e.g., https://saniakundu.vercel.app)
- `PIXABAY_API_KEY` – cover images for auto blogs (from pixabay.com API)
- `BLOG_ID` – Blogger blog ID for auto-publishing (from Blogger dashboard URL)
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REFRESH_TOKEN` – Google OAuth (Blogger API) credentials
- `SUPABASE_URL` / `SUPABASE_ANON_KEY` – Supabase project URL and publishable key (agent reads settings + existing posts)
- `SUPABASE_SERVICE_ROLE_KEY` – **required for the agent to auto-post on the portfolio `/blog`** (Supabase Dashboard → Settings → API → service_role; server-only secret, kabhi commit mat karna). Iske bina agent Blogger par publish karega lekin portfolio par nahi.

Enquiries from the website contact form are stored in the `enquiries` table and emailed through the Vercel API. The GitHub Pages site calls `https://saniakundu.vercel.app/api/send-enquiry`; configure the Vercel environment variables above and redeploy after changing them. The admin panel can search, edit, delete and export enquiries as CSV.

## Blog Features

### Public Pages
- **Blog listing** (`/blog`): Featured hero post, responsive grid, category filter, search, pagination
- **Single post** (`/blog/:slug`): Hero image, readable typography, auto-generated table of contents, reading time, share buttons (WhatsApp, LinkedIn, X, copy link), tags, related posts, previous/next navigation
- **SEO**: Meta tags, Open Graph, Twitter cards, JSON-LD BlogPosting schema, sitemap.xml

### Auto-Publish Blog Agent (`/api/blog-agent`)
- Admin panel → Blog → **🤖 Auto-Publish Blog Agent**: ON/OFF, categories, language, target reader aur experience points save karo — agent roz tumhari inhi settings ke hisaab se likhega
- Roz Vercel Cron (3:00 UTC = 8:30 IST) par ek post: Groq se fresh topic + full blog (purane topics repeat nahi hote), Pixabay se cover image, phir Blogger par live publish + portfolio `/blog` par post + email notification
- "Publish One Blog Now" button se kabhi bhi manual test-run, "Agent Status" se saare API keys configured hain ya nahi check karo
- Note: Vercel Hobby plan par cron daily hi chal sakta hai (zyada frequent ke liye Pro plan chahiye)

### Admin Panel
- **Tiptap rich text editor** with: Bold, Italic, Underline, Strikethrough, Headings 1-3, Bullet/Numbered lists, Quote, Code block, Link, Image upload, Text alignment, Undo/Redo, Clear formatting
- **Dark theme** editor matching the portfolio design
- **Auto-save draft** (2s debounce) with last-saved indicator
- **Live preview** toggle
- **Duplicate slug check** with real-time validation
- **Search & filter** posts by title, slug, category, status
- **Post actions**: Edit, Duplicate, Delete (with confirmation)
- **AI Assistance** (Groq llama-3.3-70b-versatile, server-side only):
  - Generate 5 title options from topic/content
  - Generate 6-8 relevant tags
  - Generate SEO meta title (max 60 chars) with live character counter
  - Generate SEO meta description (max 155 chars) with live character counter
  - Generate excerpt/summary
- **SEO fields**: Meta title, meta description with character counters

## Deploy

### Vercel (frontend + API)

1. Go to `vercel.com/new` and import the `saniakundu7/my-portfolio` repository.
2. Framework Preset: **Other**. Build Command: leave empty. Output Directory: `.`
3. Add environment variables (see above).
4. Deploy. The site opens at `https://<project>.vercel.app`, blog at `/blog`, admin at `/admin.html`.

### Backend

Supabase is the backend (auth, database, storage and enquiries), so no separate server is required. Vercel serverless functions handle AI and email.

### GitHub Pages

Settings → Pages → Deploy from a branch → `main` → `/ (root)`.
Note: API routes and AI features require Vercel.

## Supabase Storage

The `portfolio` bucket is created by `supabase-rls.sql`. Images uploaded via admin panel are stored here and served publicly.