# BHYS · spots left

A glanceable page showing how many places are left in each upcoming Baulkham
Hills Yoga class, so you can decide where to set up.

## How it works
The seat numbers come from Acuity's `/availability/class` endpoint, which only
answers a browser carrying a session cookie. A pure phone/browser app can't do
this (CORS + the session step), so a tiny serverless function does it server-side:
it loads an Acuity scheduling page to mint a session, re-uses it to POST the same
availability call your browser makes, and returns clean JSON.

Reading "spots left" is NOT gated on a valid pass — any session can read it, even
one from the bare scheduling page with no certificate. So the function tries the
bare page first.

## Setup (Netlify)
1. Push this folder to a Git repo and import it in Netlify (or drag-drop the whole
   `bhys-spots` folder into the Netlify dashboard).
2. Deploy. Open the site URL on your phone. **That's it — try it with no config first.**

The page's footer / function response includes a `mode` field:
- `mode: "bare"` → it needed no certificate at all. Nothing to maintain, ever.
- `mode: "fallback-link"` → it used your configured link (see below).

## Only if the bare page returns nothing
Set one environment variable (Site settings → Environment variables):
- Key: `ACUITY_SCHEDULE_LINK`
- Value: any scheduling/certificate link — **even an old, expired one works** for
  reading. Paste it once; no need to refresh it with each pass.

## Tweaks
- `index.html` → `CAPACITY`: your studio's mat count, used only for the fill bar.
- `index.html` → `CLASS_NAMES`: map appointment-type IDs to friendly names.

## If it errors entirely
"no session cookie" with no fallback set → set `ACUITY_SCHEDULE_LINK` as above.
Still failing → open a scheduling link in Chrome with DevTools → Network (Fetch/XHR)
and check whether a separate `certificate`/`redeem` request fires; send its URL +
payload and the function gets one more step.
