# Email setup (Resend)

Frikt sends email through [Resend](https://resend.com). Until it is set up, **no email is sent at
all**: password reset codes never arrive, web visitors can't confirm "email me when people relate",
and the weekly emails don't go out. The server says so in the logs and in the admin panel.

## What Frikt emails, and when

| Email | Who gets it | When |
| --- | --- | --- |
| Password reset code | Anyone who taps "Forgot password" | On request (always sent) |
| Confirm your email | A website visitor who asks for updates | On request, nothing else is sent until they confirm |
| Updates on what you posted | Website visitors who confirmed | At most one a day, only if something happened |
| Your week in *community* | Owners of a community | Once a week |
| Weekly email (new) | Accounts that **did not turn notifications on** | At most once a week, only if there is something to say |

Every non-transactional email has an unsubscribe link. Accounts can also turn the weekly email off in
the app (Profile → Settings → Notification Settings → Email). Guests have no email address and are
never emailed.

## One-time setup

1. **Resend account** → *Domains* → *Add domain* → `frikt.com` (use the region closest to your users).
2. Resend shows a few DNS records (SPF, DKIM, and optionally DMARC). Add them where the DNS for
   `frikt.com` is managed (the registrar, or wherever the domain's nameservers point). Wait a few
   minutes, then press **Verify** in Resend until the domain says *Verified*.
3. **API Keys** → create a key with *Sending access* (limited to `frikt.com`) and copy it.
4. In **Railway** (the backend service) add these variables and redeploy:

   | Variable | Example | Notes |
   | --- | --- | --- |
   | `RESEND_API_KEY` | `re_xxxxxxxx` | Required |
   | `SENDER_EMAIL` | `Frikt <hello@frikt.com>` | Must be on the verified domain. The default, `onboarding@resend.dev`, is Resend's test address and only delivers to your own Resend account's email |
   | `ADMIN_ALERT_EMAIL` | `you@example.com` | Optional: an email for every new report |
   | `WEB_BASE_URL` | `https://frikt.com` | Optional (this is the default). Used for links inside emails |

5. Open the app → **Profile → Admin Panel → Overview → Email** and tap **Send a test email to me**.
   It reports exactly what Resend answered. The card also lists, in plain words, what is missing.

## If something is wrong

| What the Email card says | What to do |
| --- | --- |
| `RESEND_API_KEY is not set in Railway` | Add the variable (step 4) and redeploy |
| `SENDER_EMAIL is Resend's test address` | Verify the domain and set `SENDER_EMAIL` (steps 1-2 and 4) |
| Test result: *domain is not verified* | The DNS records are not live yet, or were added at the wrong DNS provider. Check them in Resend |
| Test result: *API key is invalid* | Create a new key and update `RESEND_API_KEY` |
| Test email arrives in spam | Make sure SPF **and** DKIM both show *Verified* in Resend, and add a DMARC record |
| "Failed in the last 24 hours" with a last error | The last error is the provider's own message: search it in Resend's docs |

The backend never stores recipients' full addresses in the email log, only the domain, the subject
and whether it worked.

## Knobs (all optional)

* The weekly account email sends at most 40 emails per run (a run happens every 30 minutes) and looks
  at each account once a day. Change `WEEKLY_EMAIL_BATCH` in `backend/server.py` if you outgrow that.
* The "today's theme" push, 24 hours after sign-up, can be turned off per person in Notification
  Settings (*Daily Theme Reminder*).
