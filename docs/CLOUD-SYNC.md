# Setting up cloud sync

Cloud sync lets people sign in with Google so their projects are on every computer they use, and lets them share a project with their team. It is optional: until it is set up, SignalForge works exactly as before, with projects kept in each browser.

Whoever publishes the website does this once. It takes about 20 minutes, and everything used is free.

You need:

- a **Supabase** account (the free cloud database; sign in with GitHub), and
- a **Google Cloud** account (any Google account) for the "Sign in with Google" button.

## 1. Create the cloud database (Supabase)

1. Go to https://supabase.com/dashboard and sign in. Click **New project**.
   - **Organization**: your existing one, plan **Free**. The free plan allows two projects.
   - **Project name**: `signalforge`.
   - **Database password**: click **Generate a password** and save it in your password manager. SignalForge never needs it.
   - **Region**: **Central EU (Frankfurt)** or **West EU (Ireland)**. Supabase has no African region, and the EU's privacy law (GDPR) is generally regarded as adequate protection under POPIA.
   - If the form shows **Security options**, keep the defaults: the Data API switched on, using the `public` schema.
   - Click **Create new project** and wait a minute or two.
2. In the left menu open **SQL Editor** and click **+** (new query).
   - Open [`supabase/migrations/0001_signalforge_sync.sql`](../supabase/migrations/0001_signalforge_sync.sql), copy all of it, paste it into the editor and click **Run**.
   - If Supabase warns about "destructive operations", that is the script safely replacing its own rules: click **Run this query**.
   - You should see **Success. No rows returned**.
   - It is safe to run again later, for example after an update to this file.
3. Note two values, which you will need in steps 3 and 4:
   - **Project URL**: **Project Settings → Data API**. It looks like `https://abcdefghijkl.supabase.co`.
   - **Publishable key**: **Project Settings → API Keys**. It starts with `sb_publishable_`. Older projects show an **anon public** key starting with `eyJ` instead, which also works.
   - **Never** copy the **secret** key (`sb_secret_...`) or **service_role** key anywhere. The website build refuses them.

## 2. Make a "Sign in with Google" client (Google Cloud)

1. Go to https://console.cloud.google.com, open the project picker at the top and click **New project**.
   - Name it `SignalForge` and click **Create**.
   - Make sure it is selected in the project picker.
2. Open the menu ☰ and go to **APIs & Services → OAuth consent screen**. This may be labelled **Google Auth Platform**. Click **Get started**.
   - **App name**: `SignalForge`.
   - **User support email**: your email.
   - **Audience**: **External**.
   - **Contact information**: your email.
   - Agree to the policy, then click **Create**.
3. Go to **Clients** and click **Create client**.
   - **Application type**: **Web application**.
   - **Name**: `SignalForge website`.
   - **Authorized JavaScript origins**: click **Add URI** and enter `https://stonetabletech.github.io` (your GitHub Pages address, without the `/signalforge/` part).
   - **Authorized redirect URIs**: click **Add URI** and enter your Project URL followed by `/auth/v1/callback`, e.g. `https://abcdefghijkl.supabase.co/auth/v1/callback`.
   - Click **Create**. Copy the **Client ID** and **Client secret** into a note for step 3, and keep the secret private.
4. Go to **Audience** and leave **Publishing status** on **Testing**. Only the Google accounts on its **Test users** list can then sign in, which suits a small team. To open sign-in to everyone later, see [Opening sign-in to everyone](#opening-sign-in-to-everyone).
   - Under **Test users** click **Add users**, enter your own Google email address, and click **Save**.
   - Before you send someone an invite link, add their Google email here the same way (up to 100 people). Anyone not on the list gets "Access blocked" or "Error 403: access_denied" from Google when they try to sign in.
   - While the app is in Testing, Google may show test users a "Google hasn't verified this app" screen when they sign in. That is expected: click **Continue**.

## 3. Connect Google to Supabase

1. In Supabase go to **Authentication → Sign In / Providers → Google**.
   - Switch it on.
   - Paste the **Client ID** and **Client secret** from step 2.
   - Click **Save**.
2. On the same page open **Email** and switch it **off**. SignalForge only uses Google, which also guarantees that every account's email address is real. Click **Save**.
3. Go to **Authentication → URL Configuration**.
   - **Site URL**: `https://stonetabletech.github.io/signalforge/`
   - **Redirect URLs**: click **Add URL** and add `https://stonetabletech.github.io/signalforge/**`.
   - Click **Save**.
   - Developers who run SignalForge on their own computer (`npm run dev`) also add `http://localhost:5178/**`, and put the two lines from step 4 in `apps/web/.env.local` as well.

## 4. Switch it on in the website

Put the two values from step 1.3 in [`apps/web/.env.production`](../apps/web/.env.production):

```
VITE_SUPABASE_URL=https://abcdefghijkl.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Then commit and push to `main`. The site rebuilds itself, and a **Sign in** button appears at the top right.

Both values are public by design: every website that uses Supabase sends them to the browser. What protects the data is Google sign-in plus the database's row-level security rules, which the SQL script sets up. The rules mean:

- each person sees only their own projects and device library, and the projects shared with them;
- photos are only visible to the people on the project they belong to.

## Checking it works

1. Open the website, click **Sign in**, then **Sign in with Google**. After choosing your account you are back in SignalForge, and the cloud icon at the top right says **Synced**.
2. In Supabase, **Table Editor → projects** shows a row for each project that has something in it. Empty projects are uploaded once something is added.
3. Open the website on another computer, or in another browser, and sign in with the same Google account. Your projects appear there.
4. To try sharing: add a second Google account as a test user (step 2.4), open a project, click **Share → Make an invite link**, and open the link while signed in with that account.

## Opening sign-in to everyone

While the Google sign-in client is in **Testing**, only its test users can sign in. To let anyone with a Google account sign in, without adding them one by one:

1. Put a privacy policy on the website, for example a `privacy.html` page next to the app. It should say what is stored, where, who can see it, and how people can ask for their data to be deleted.
2. In Google Cloud, open **Google Auth Platform → Branding** and fill in:
   - **Application home page**: `https://stonetabletech.github.io/signalforge/`
   - **Application privacy policy link**: the page from step 1, e.g. `https://stonetabletech.github.io/signalforge/privacy.html`
   - **Authorized domains**: `stonetabletech.github.io`
   - Leave the **logo** empty. Adding one means waiting for Google to verify your brand, which can take several days.
   - Click **Save**.
3. Go to **Audience**, click **Publish app**, then **Confirm**. SignalForge only asks Google for people's name, email address and picture, so Google does not need to review the app.

## Good to know

- **Free plan limits.** The free plan has 500 MB of database (projects are small, typically 50 to 500 KB each) and 1 GB of file storage for photos and PDFs. A single file can be up to 25 MB. **Settings → Usage** in Supabase shows how much is used.
- **The Google sign-in page** says "to continue to abcdefghijkl.supabase.co" rather than SignalForge. That is normal: sign-in goes through Supabase, and showing your own address there needs Supabase's paid custom domains.
- **Pausing.** Supabase pauses a free project after about a week with no activity at all. Normal use keeps it awake. If it ever pauses, open the project in Supabase and click **Restore**. Nothing is lost, and everyone can keep working in the meantime: their changes sync once it is back.
- **Deleting someone's data.** If someone asks for their data to be removed, find them under **Authentication → Users** and delete them. This deletes the projects they own and removes them from everyone else's projects.
- **Your responsibility.** People's synced projects, names and email addresses are stored in your Supabase project. Only use them to run SignalForge, and remove people who ask.
- **Testing without Supabase or Google.** `npm run cloud:stand-in` runs a stand-in on your own computer with the real database rules and two made-up users; see [ARCHITECTURE.md](../ARCHITECTURE.md#cloud-sync).
- **Updates.** If a later version of SignalForge adds a file to `supabase/migrations`, run it in the SQL Editor the same way, before publishing that version.
