// netlify/functions/availability.js
//
// Reads class availability from Baulkham Hills Yoga's Acuity scheduling.
//
// KEY FINDING: reading "spots left" is NOT gated on a valid pass. Any Acuity
// session can read it — even one minted from the bare scheduling page with no
// certificate, or from an old/expired certificate link. So this function tries
// the bare page first (zero config, zero upkeep) and only falls back to an
// optional link if the bare page comes back empty.
//
// OPTIONAL CONFIG (only if the bare page doesn't work):
//   ACUITY_SCHEDULE_LINK = any scheduling/certificate link, even an expired one,
//   e.g. https://app.acuityscheduling.com/schedule/c5f4189a/?certificate=XXXX&...
//   The response's "mode" field tells you whether the fallback was even needed.

const SCHEDULE_PAGE = "https://app.acuityscheduling.com/schedule/c5f4189a/";
const API_URL =
  "https://app.acuityscheduling.com/api/scheduling/v1/availability/class";

// The fixed request packet the browser sends (nothing secret in here).
const REQUEST_BODY = {
  owner: "c5f4189a",
  timezone: "Australia/Sydney",
  bookableAppointmentTypeIds: [15893166, 90763257, 15893224, 15893263],
  bookableCalendarIds: [4264454],
  includeAdminOnly: true,
  limit: 60,
  offset: 0,
};

const BROWSER_UA =
  "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36";

function readSetCookies(res) {
  if (typeof res.headers.getSetCookie === "function") return res.headers.getSetCookie();
  const raw = res.headers.get("set-cookie");
  return raw ? [raw] : [];
}

// Mint a session from `sourceUrl`, then POST for availability. Returns a list.
async function mintAndFetch(sourceUrl) {
  const pageRes = await fetch(sourceUrl, {
    method: "GET",
    redirect: "manual",
    headers: { "User-Agent": BROWSER_UA },
  });

  const cookies = readSetCookies(pageRes)
    .map((c) => c.split(";")[0])
    .join("; ");

  if (!cookies.includes("PHPSESSID")) {
    return { ok: false, reason: "no session cookie from " + sourceUrl };
  }

  const apiRes = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookies,
      Origin: "https://app.acuityscheduling.com",
      Referer: sourceUrl,
      "User-Agent": BROWSER_UA,
    },
    body: JSON.stringify(REQUEST_BODY),
  });

  if (!apiRes.ok) return { ok: false, reason: "Acuity status " + apiRes.status };

  const data = await apiRes.json();
  const classes = [];
  for (const day of Object.keys(data || {})) {
    for (const c of data[day] || []) {
      classes.push({
        date: day,
        time: c.time,
        appointmentTypeId: c.appointmentTypeId,
        slotsAvailable: typeof c.slotsAvailable === "number" ? c.slotsAvailable : null,
      });
    }
  }
  classes.sort((a, b) => new Date(a.time) - new Date(b.time));
  return { ok: true, classes };
}

exports.handler = async function (event) {
  const asText = !!(event && event.queryStringParameters &&
    event.queryStringParameters.format === "text");
  try {
    // 1) Try the bare scheduling page — no certificate, no config, no upkeep.
    let mode = "bare";
    let result = await mintAndFetch(SCHEDULE_PAGE);

    // 2) Only if that yields nothing, fall back to an optional configured link.
    const fallback = process.env.ACUITY_SCHEDULE_LINK;
    if ((!result.ok || result.classes.length === 0) && fallback) {
      mode = "fallback-link";
      result = await mintAndFetch(fallback);
    }

    if (!result.ok) {
      return json(502, {
        error:
          result.reason +
          ". The bare page didn't work" +
          (fallback ? " and the fallback link failed too." : "; try setting ACUITY_SCHEDULE_LINK to any old certificate link."),
      });
    }

    if (asText) {
      const lines = result.classes.slice(0, 8).map((c) => {
        const d = new Date(c.time);
        const when = d.toLocaleString("en-AU", {
          weekday: "short", hour: "numeric", minute: "2-digit", hour12: true,
        }).replace(":00", "");
        const left = c.slotsAvailable;
        return `${when} · ${left <= 0 ? "FULL" : left + " left"}`;
      });
      const text = lines.length ? lines.join("\n") : "No classes found.";
      return {
        statusCode: 200,
        headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
        body: text,
      };
    }

    return json(200, {
      fetchedAt: new Date().toISOString(),
      mode, // "bare" = no config needed; "fallback-link" = it used your link
      classes: result.classes,
    });
  } catch (err) {
    return json(500, { error: String(err && err.message ? err.message : err) });
  }
};

function json(statusCode, payload) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify(payload),
  };
}
