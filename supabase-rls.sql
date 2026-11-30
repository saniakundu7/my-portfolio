-- Enable storage extension
insert into storage.buckets (id, name, public)
values ('portfolio', 'portfolio', true)
on conflict (id) do nothing;

-- Allow public read access to portfolio bucket
drop policy if exists "Public read access" on storage.objects;
create policy "Public read access"
on storage.objects for select
using ( bucket_id = 'portfolio' );

-- Allow authenticated users to upload to portfolio bucket
drop policy if exists "Authenticated upload access" on storage.objects;
create policy "Authenticated upload access"
on storage.objects for insert
with check ( bucket_id = 'portfolio' and auth.role() = 'authenticated' );

-- Allow authenticated users to update their own uploads
drop policy if exists "Authenticated update access" on storage.objects;
create policy "Authenticated update access"
on storage.objects for update
using ( bucket_id = 'portfolio' and auth.role() = 'authenticated' );

-- Allow authenticated users to delete their own uploads
drop policy if exists "Authenticated delete access" on storage.objects;
create policy "Authenticated delete access"
on storage.objects for delete
using ( bucket_id = 'portfolio' and auth.role() = 'authenticated' );

-- site_content table: stores editable portfolio sections
create table if not exists public.site_content (
  section text primary key,
  content jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.site_content enable row level security;

drop policy if exists "Public read site_content" on public.site_content;
create policy "Public read site_content"
on public.site_content for select
to public
using ( true );

drop policy if exists "Authenticated write site_content" on public.site_content;
create policy "Authenticated write site_content"
on public.site_content for all
to authenticated
using ( true )
with check ( true );

-- enquiries table: contact form submissions
create table if not exists public.enquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  service text,
  message text not null,
  created_at timestamptz not null default now()
);

alter table public.enquiries enable row level security;

drop policy if exists "Public insert enquiries" on public.enquiries;
create policy "Public insert enquiries"
on public.enquiries for insert
to public
with check ( true );

drop policy if exists "Authenticated read enquiries" on public.enquiries;
create policy "Authenticated read enquiries"
on public.enquiries for select
to authenticated
using ( true );

drop policy if exists "Authenticated update enquiries" on public.enquiries;
create policy "Authenticated update enquiries"
on public.enquiries for update
to authenticated
using ( true )
with check ( true );

drop policy if exists "Authenticated delete enquiries" on public.enquiries;
create policy "Authenticated delete enquiries"
on public.enquiries for delete
to authenticated
using ( true );
