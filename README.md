# Webinar Feedback & E-Certificate

Participants fill in the feedback form, then download their Certificate of Participation as a PDF or PNG straight away.

An admin panel at **`/admin`** (not linked from the public page) lets the admin:

- set the **webinar topic** and **date** printed on certificates (with a live preview), and
- see all **responses**, filter them by webinar, search them, and download a CSV.

Data is stored in [Supabase](https://supabase.com) (free tier is enough). Until Supabase is set up, the site runs in demo mode: it uses the default topic and date from `public/config.js` and doesn't save feedback.

## Set up Supabase (one time)

1. Create a project at supabase.com.
2. **SQL Editor → New query**: paste `supabase/schema.sql` and click **Run**.
3. **Authentication → Users → Add user → Create new user**: enter the admin's email and a password, and tick **Auto Confirm User**.
4. Back in the SQL Editor, give that account admin access:
   ```sql
   insert into public.admins (email) values ('admin-email@example.com');
   ```
5. **Authentication → Sign In / Providers**: turn off **Allow new users to sign up**. Only accounts listed in `admins` can see responses anyway, but this stops strangers creating accounts.
6. **Project Settings → API**: copy the **Project URL** and the **anon public** key into `public/config.js`.

To add another admin, repeat steps 3 and 4.

## Using the admin panel

Open `https://<your-site>/admin` and sign in.

- **Certificate settings**: type the topic (press Enter where you want the line break; quotes are added automatically), pick the date, and click **Save settings**. Certificates downloaded after that use the new topic and date, and the topic heading on the public page changes too.
- **Responses**: each response records which topic and date it was for. Use the dropdown to pick one webinar, the search box to find a person, and **Download CSV** to export what's shown.

## If Supabase is down

Certificates never depend on Supabase being reachable:

- If feedback can't be saved, the participant still gets the certificate (the response is just not recorded).
- The topic and date come from the first of: Supabase → the last ones this browser saw → `public/settings-fallback.json` → the defaults in `public/config.js`. Supabase gets 6 seconds before the next one is used.
- The GitHub Action in `.github/workflows/keep-supabase-awake.yml` runs daily. It reads the settings so the free Supabase project never pauses, and it copies the current topic and date into `public/settings-fallback.json`, which redeploys the site. You can run it on demand from the repo's **Actions** tab (**Keep Supabase awake → Run workflow**), for example right after changing the topic.

## Run locally

```
npm start
```

Then open the URL it prints (usually http://localhost:3000), and `/admin` for the admin panel.

## Deploy on Vercel

`vercel.json` serves the `public/` folder as a static site. You don't need a build step, server or environment variables. The Supabase keys live in `public/config.js`.

## Files

- `public/config.js`: Supabase keys and the fallback topic/date.
- `public/certificate.js`: loads the settings, lays out the name, topic and date (positions, sizes and colours are in `CERT`, in PDF points from the top-left), draws the on-screen preview / PNG, and builds the PDF.
- `public/assets/certificate-blank.pdf`: the original certificate PDF (`webinar Certificate final.pdf`) with the topic text removed. The PDF download writes the name, topic and date onto it as real text with pdf-lib, so it stays sharp at any zoom.
- `public/assets/certificate-blank.jpg`: a high-resolution render of that PDF, used for the preview and the PNG download.
- `public/fonts/`: Playfair Display SemiBold Italic (name) and Arimo Bold (topic and date; same metrics as Arial Bold), both under the SIL Open Font License.
- `public/app.js`: the participant form. `public/admin/`: the admin panel.
- `supabase/schema.sql`: tables and access rules. Anyone can submit feedback and read the current settings. Only signed-in admins can read responses or change the settings.
