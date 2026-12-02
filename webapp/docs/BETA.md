# Running the beta test (Sprint 8)

Goal: 5–10 people use RoadVision BD on their own phones, send **at least 30 real reports**, and tell you what goes wrong. Everything runs on your computer; testers reach it through a Cloudflare tunnel (see [SETUP.md](SETUP.md) section 5).

---

## 1. Before you invite anyone

### 1.1 Make sure testers can sign in (important)

Supabase's built-in email sender is only for development: it sends sign-in emails **only to members of your Supabase team**, and only a few per hour. Testers with other email addresses would never get their sign-in email. Pick one:

| Option | Cost | What to do |
|---|---|---|
| **Google sign-in** (recommended) | free, no domain | SETUP.md 6.4 step 6: create an OAuth client in Google Cloud Console, add it under **Authentication → Providers → Google**, and set `NEXT_PUBLIC_AUTH_GOOGLE=true` in `webapp/web/.env.local`. In the OAuth client, add `https://<your-project>.supabase.co/auth/v1/callback` as an authorised redirect URI. |
| Your own email sender | needs a domain | Verify a domain in Resend (SETUP.md 8.4 step 4), then **Authentication → Emails → SMTP Settings** in Supabase: host `smtp.resend.com`, port `465`, user `resend`, password = a Resend API key, sender `RoadVision BD <login@your-domain>`. |

Then check it with an email address that is **not** on your Supabase team.

### 1.2 Allow sign-in through the tunnel

The tunnel address changes every time `cloudflared` starts. In Supabase, **Authentication → URL Configuration → Redirect URLs**, add this once:

```
https://*.trycloudflare.com/**
```

### 1.3 Run the fast (production) version

`npm run dev` is slow on phones and recompiles while people use it. For test sessions, build once and run the production server. Stop `npm run dev` first, or use a separate build folder as below so the two don't clash.

PowerShell, in `webapp/web`:

```powershell
$env:NEXT_DIST_DIR = ".next-prod"; npm run build
$env:NEXT_DIST_DIR = ".next-prod"; npm start          # http://localhost:3000
```

And the API without auto-reload (in the repository folder):

```bash
python webapp/run_api.py --no-reload
```

Then start the tunnel (SETUP.md section 5) and open the `https://….trycloudflare.com` address on your own phone first.

### 1.4 Clean up and get ready

- [ ] Make yourself admin: `python webapp/scripts/make_admin.py <your email>`.
- [ ] Remove your own test reports (open each one → **Moderation → Reject**, or **Delete this report**).
- [ ] `python webapp/scripts/usage.py`: check there is room on the free plans.
- [ ] Keep `NOTIFY_LIVE=false`: authorities must not receive test reports.
- [ ] Windows: **Settings → System → Power** → never sleep while plugged in, for the length of the session.
- [ ] Try the whole flow on your phone through the tunnel: sign in, photo, video, the map, Bangla, Install app, Feedback.

---

## 2. Invitation to send

Replace `<link>` with the tunnel address. It changes when you restart `cloudflared`, so send it on the day.

> **English**
> Hi! I'm testing **RoadVision BD**, a website for reporting potholes in Bangladesh. When you see a pothole, take a photo or a short video on the site, and it finds the pothole, puts it on a map and (later) tells the city corporation or upazila.
>
> 1. Open `<link>` on your phone (Chrome or Safari).
> 2. Tap **Sign in** and sign in with Google.
> 3. Tap **Report** and take a photo of a real pothole. Allow location access.
> 4. Try **বাংলা** at the top, and **Install app** at the bottom.
> 5. Anything strange or confusing: tap **Feedback** at the bottom of any page and tell me.
>
> Please only photograph the road, not people. The test runs until `<date>`. Thank you!

> **বাংলা**
> আসসালামু আলাইকুম! আমি **RoadVision BD** পরীক্ষা করছি, এটি বাংলাদেশের রাস্তার গর্তের রিপোর্ট করার একটি ওয়েবসাইট। রাস্তায় গর্ত দেখলে সাইটে ছবি বা ছোট ভিডিও তুলুন: সাইটটি গর্তটি শনাক্ত করে মানচিত্রে দেখাবে এবং (পরে) সংশ্লিষ্ট সিটি কর্পোরেশন বা উপজেলাকে জানাবে।
>
> ১. ফোনে `<link>` খুলুন (Chrome বা Safari)।
> ২. **সাইন ইন**-এ ট্যাপ করে Google দিয়ে সাইন ইন করুন।
> ৩. **রিপোর্ট**-এ ট্যাপ করে একটি আসল গর্তের ছবি তুলুন। অবস্থান ব্যবহারের অনুমতি দিন।
> ৪. ওপরে **English / বাংলা** বোতাম আর নিচে **অ্যাপ ইনস্টল করুন** চেষ্টা করে দেখুন।
> ৫. কিছু অদ্ভুত লাগলে বা বুঝতে অসুবিধা হলে যেকোনো পাতার নিচে **মতামত**-এ ট্যাপ করে জানান।
>
> অনুগ্রহ করে শুধু রাস্তার ছবি তুলুন, মানুষের নয়। পরীক্ষা চলবে `<date>` পর্যন্ত। ধন্যবাদ!

---

## 3. What to ask testers to try

Give each person two or three of these, so every part gets used:

1. Report a pothole with **Take photo**, standing next to it.
2. Report one with **Record video** while walking past.
3. **Upload** a pothole photo taken earlier with the normal camera app (tests the photo's own GPS).
4. Report the **same pothole** as someone else (tests grouping within 20 ft).
5. Search your area on the map, open a pothole and its photos, and step through a report's processing steps.
6. Use the site in **Bangla** for a whole report.
7. **Install** it to the home screen and report from there.
8. Delete one of your own reports.
9. Try it with **weak signal or mobile data** (slow upload, offline page).

---

## 4. During the test

| Check | How |
|---|---|
| New reports and potholes | the map, or `python webapp/scripts/usage.py` |
| Feedback | `python webapp/scripts/feedback.py` (`--emails` to see who, `--csv feedback.csv` for a spreadsheet) |
| Errors | the API window: lines with `WARNING` or `ERROR`; a tester's error can be matched by its `rid=` |
| Bad or test reports | open the report → **Moderation → Reject report** |
| Free-plan use | `python webapp/scripts/usage.py` (warns above 80%) |

If the tunnel or your computer restarts, the address changes: send testers the new link.

---

## 5. After the test

1. Export feedback: `python webapp/scripts/feedback.py --days 30 --csv feedback.csv`.
2. Sort every problem into one of these:

   | Severity | Meaning | Example |
   |---|---|---|
   | **Critical** | Data lost or exposed, or reporting impossible for many people | sign-in fails for everyone, a report shows someone's email |
   | **High** | A main task fails for some people | video uploads fail on iPhone |
   | **Medium** | Works, but confusing or slow | testers can't find the pin |
   | **Low** | Wording, looks | a Bangla phrase sounds unnatural |

3. Fix all critical and high problems, then the most common medium ones.
4. **Done when:** at least 30 real reports were sent (see "Reports" in `usage.py`) and no critical problem is open.

---

## Known limitations during the beta

- Your computer must stay on, and the address changes whenever the tunnel restarts.
- Authority emails stay in test mode (`NOTIFY_LIVE=false`).
- Faces and number plates are not blurred: ask testers to photograph only the road.
- Server error messages (for example "This location is outside Bangladesh") come from the API in English; the website itself is fully translated.
