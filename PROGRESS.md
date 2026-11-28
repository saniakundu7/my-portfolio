# Portfolio – Progress & Next Steps

Last updated: 28 November 2026

## Live links

- Website: https://saniakundu7.github.io/my-portfolio/
- Admin: https://saniakundu7.github.io/my-portfolio/admin.html
- GitHub repo: https://github.com/saniakundu7/my-portfolio
- Supabase project: https://rjmkuescftmslqchvrbx.supabase.co
- Admin login email: saniakundu7@gmail.com (password Supabase Authentication mein hai)

## Done

- Fixed broken JavaScript in `index.html`.
- Portfolio content now loads from Supabase `site_content` (hero, about, education, tools, projects, services, contact).
- Rebuilt `admin.html`:
  - Supabase login
  - Dashboard with stats and "Publish all sections"
  - Editors for Hero, About, Education, Tools, Projects, Services, Contact
  - Project screenshot upload with auto-compression and preview
  - Enquiries inbox: search, edit, delete, CSV export
- `supabase-rls.sql`:
  - `site_content` table and policies
  - `enquiries` table and policies
  - Seed data for all portfolio sections
  - Admin writes restricted to saniakundu7@gmail.com
- Added `vercel.json` for static Vercel deployment.

## Pending

- Vercel deploy:
  1. Open https://vercel.com/new/clone?repository-url=https://github.com/saniakundu7/my-portfolio
  2. Framework: Other, Build Command: empty, Output Directory: `.`
  3. Deploy. Admin URL will be `/admin.html`.
- Render backend: not required right now because Supabase is the backend. Decide later if a custom API is needed.
- Optional next work: SEO meta tags, Open Graph, sitemap, robots.txt, profile photo editing, page speed.

## Notes

- Project screenshots are saved inside Supabase `site_content` as compressed images.
- After admin edits, click "Save" for that section or "Publish all sections".
- If the admin shows "Missing", run `supabase-rls.sql` in Supabase SQL Editor.
- Do not commit the Supabase secret/service role key. The publishable key in the HTML is safe with RLS.
