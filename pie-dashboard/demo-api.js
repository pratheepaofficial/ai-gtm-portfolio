/* ─────────────────────────────────────────────────────────────
   Demo mode for the GTM Intelligence Hub.
   When the dashboard runs without its Node server (GitHub Pages,
   a local file, or ?demo in the URL), this file answers every
   /api/* call with fictional sample data. All companies, people
   and numbers below are invented.
   ───────────────────────────────────────────────────────────── */
(function () {
  "use strict";
  const params = new URLSearchParams(location.search);
  const DEMO = location.hostname.endsWith("github.io") || location.protocol === "file:" || params.has("demo");
  if (!DEMO) return;
  window.DEMO_MODE = true;

  // ── Seeded random so the demo looks the same on every visit ──
  let seed = 20261202;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const DAY = 86400000, NOW = Date.now();
  const daysAgo = d => new Date(NOW - d * DAY - int(0, 36000) * 1000).toISOString();

  const FIRST = ["Maya", "Daniel", "Priya", "Marcus", "Elena", "Jordan", "Aisha", "Tom", "Grace", "Leo", "Nina", "Ravi", "Sofia", "Owen", "Hana", "Chris", "Isabel", "Kofi", "Lena", "Mateo", "Zoe", "Arjun", "Clara", "Ben", "Yuki", "Omar", "Fiona", "Sam", "Noah", "Ivy"];
  const LAST = ["Reyes", "Brooks", "Nair", "Cole", "Ward", "Patel", "Kim", "Lopez", "Fischer", "Grant", "Shah", "Moore", "Diaz", "Hale", "Ito", "Byrne", "Okafor", "Lind", "Silva", "Novak", "Hart", "Mehta", "Quinn", "Adler", "Sato", "Haddad", "Doyle", "Park", "Evans", "Rossi"];
  const COMPANIES = [
    ["Northwind Logistics", "northwindlogistics.example", "Logistics"], ["Brightline Health", "brightlinehealth.example", "Healthcare"],
    ["Cobalt Retail Group", "cobaltretail.example", "Retail"], ["Harbor Point Manufacturing", "harborpointmfg.example", "Manufacturing"],
    ["Summit Contact Solutions", "summitcontact.example", "Customer service"], ["Lumen Ridge Software", "lumenridge.example", "Technology"],
    ["Evergreen Foods", "evergreenfoods.example", "Food production"], ["Atlas Freight Partners", "atlasfreight.example", "Logistics"],
    ["Bluewater Insurance", "bluewaterins.example", "Insurance"], ["Keystone Credit Union", "keystonecu.example", "Financial services"],
    ["Pinecrest Schools Network", "pinecrest.example", "Education"], ["Redwood Hospitality", "redwoodhosp.example", "Hospitality"],
    ["Silverline Benefits Advisors", "silverlineben.example", "Insurance brokerage"], ["Meridian HR Consulting", "meridianhr.example", "HR consulting"],
    ["Clearpath Employee Assistance", "clearpatheap.example", "Employee assistance"], ["Hometown Heroes Foundation", "hometownheroes.example", "Nonprofit"],
    ["Rising Tide Veterans Network", "risingtide.example", "Nonprofit"], ["Open Hands Community Trust", "openhands.example", "Nonprofit"],
    ["Granite State Utilities", "granitestate.example", "Utilities"], ["Orchard Valley Hospital", "orchardvalley.example", "Healthcare"]
  ];
  const TITLES = ["Chief People Officer", "VP, People", "Head of Total Rewards", "Director of Benefits", "HR Director", "VP, Human Resources",
    "Director of Employee Experience", "Head of Wellbeing", "COO", "CEO", "Benefits Manager", "People Operations Manager",
    "Director of Occupational Health", "VP, Partnerships", "Executive Director", "Program Director"];
  const CAMPAIGNS = [
    { name: "Q3 People Leaders — Burnout Benchmark", created: 120 },
    { name: "Occupational Health & Risk — Signal ABM", created: 75 },
    { name: "Benefits Broker Partner Program", created: 95 },
    { name: "Channel Partner — HR Consultancies", created: 60 },
    { name: "Mission Track — Nonprofit Wellbeing", created: 88 },
    { name: "Webinar Follow-up — Workforce Risk Index", created: 40 },
    { name: "Re-engagement — Q2 Openers", created: 25 }
  ];
  const CONTENT = ["https://example.com/reports/workforce-risk-index", "https://example.com/case-studies/turnover-reduction",
    "https://example.com/webinar/burnout-to-business-outcomes", "https://example.com/roi-calculator", "https://example.com/blog/duty-of-care-checklist"];
  const CAL = "https://calendar.google.com/booking/demo";
  const SENDERS = ["alex@example.com", "sam@example.com", "priya@example.com", "jordan@example.com"];

  function inferTrack(name) {
    const t = name.toLowerCase();
    if (t.includes("partner") || t.includes("channel")) return "Partner Track";
    if (t.includes("nonprofit") || t.includes("mission") || t.includes("veteran")) return "Mission Track";
    return "Commercial Track";
  }

  // Same scoring rules as the live server (lemlistSync.js finalizeLead)
  function finalize(lead) {
    const score = Math.min(100, Math.round(lead.opens * 2 + lead.clicks * 14 + lead.replies * 24 + (lead.calendar ? 35 : 0) - (lead.bounced ? 20 : 0)));
    lead.score = Math.max(0, score);
    lead.inPriorityQueue = false;
    if (lead.calendar || lead.score >= 70 || lead.replies > 0) {
      Object.assign(lead, { priority: "High Priority", stage: "Good for Call", inPriorityQueue: true,
        next: lead.calendar ? "Call after calendar-click review" : lead.replies ? "Review reply and follow up" : "Send personalized follow-up" });
    } else if (lead.clicks > 0 || lead.score >= 35) {
      Object.assign(lead, { priority: "Medium Priority", stage: "Review Needed", next: "Use clicked content in follow-up" });
    } else if (lead.opens > 0) {
      Object.assign(lead, { priority: "Nurture Candidate", stage: "Move to Nurture", next: "Monitor or nurture" });
    }
    lead.notes = lead.events.slice(0, 10).map(e => `${e.type}: ${e.url || e.subject || "No detail"}`);
    return lead;
  }

  const campaigns = CAMPAIGNS.map((c, i) => ({
    id: "cmp_demo_" + (i + 1), sequenceId: "", name: c.name, campaignStatus: i === 6 ? "Paused" : "Running", status: i === 6 ? "Paused" : "Running",
    archived: false, createdAt: daysAgo(c.created), track: inferTrack(c.name)
  }));

  const leads = [];
  let n = 0;
  for (const camp of campaigns) {
    const size = int(18, 30);
    for (let k = 0; k < size; k++) {
      n++;
      const first = pick(FIRST), last = pick(LAST);
      const [company, domain, industry] = camp.track === "Mission Track" ? pick(COMPANIES.slice(15, 18)) : camp.track === "Partner Track" ? pick(COMPANIES.slice(12, 15)) : pick(COMPANIES.slice(0, 12).concat(COMPANIES.slice(18)));
      const email = `${first}.${last}`.toLowerCase() + "@" + domain;
      const id = `${camp.id}::lead_${n}`;
      const lead = {
        recordKey: id, id, leadId: "lead_" + n, contactId: "ctc_" + n, fullName: `${first} ${last}`, firstName: first, lastName: last,
        title: pick(TITLES), company, domain, email, linkedin: "https://www.linkedin.com/in/demo-" + n, location: pick(["Texas, US", "Ohio, US", "Georgia, US", "Illinois, US", "Washington, US", "New York, US", "Arizona, US"]),
        industry, campaignId: camp.id, campaign: camp.name, campaignStatus: camp.status, track: camp.track, lemlistState: "inProgress",
        latest: "No activity yet", latestActivityDate: "", content: "", score: 0, priority: "Low Priority", stage: "New Signal", next: "Review manually",
        calendar: false, reply: false, opens: 0, clicks: 0, replies: 0, sent: 0, bounced: 0, botClicks: 0, events: [], notes: [], actions: [], tags: [],
        owner: pick(SENDERS), source: "Lemlist", status: "Active", apollo: "Not requested", phone: "", ai: ""
      };
      const push = (type, d, url, subject) => {
        const cat = url ? (url.includes("calendar") ? "Calendar link click" : url.includes("linkedin") ? "LinkedIn click" : "Content click") : "";
        lead.events.push({ id: `${id}:${lead.events.length}`, type, date: daysAgo(d), subject: subject || url || type, url: url || "", location: url || "",
          clickCategory: cat, qualifiedClick: Boolean(url), bot: false, campaign: camp.name });
      };
      const start = int(5, 70);
      const steps = int(1, 4);
      for (let s = 0; s < steps; s++) { push("emailsSent", start - s * 3, "", `Step ${s + 1}: ${camp.name.split("—")[0].trim()}`); lead.sent++; }
      const r = rnd();
      if (r < 0.06) { push("emailsBounced", start - 1); lead.bounced++; }
      else {
        const opens = r < 0.3 ? 0 : int(1, 5);
        for (let o = 0; o < opens; o++) { push("emailsOpened", Math.max(0, start - o * 2 - 1)); lead.opens++; }
        if (opens && rnd() < 0.38) { const clicks = int(1, 3); for (let c = 0; c < clicks; c++) { push("emailsClicked", Math.max(0, start - 4 - c), pick(CONTENT)); lead.clicks++; } }
        if (opens && rnd() < 0.12) { push("emailsClicked", Math.max(0, start - 6), CAL); lead.clicks++; lead.calendar = true; }
        if (opens && rnd() < 0.13) { push("emailsReplied", Math.max(0, start - 7), "", "Re: quick question about your workforce risk data"); lead.replies++; lead.reply = true; }
        if (rnd() < 0.2) { push("linkedinConnectionAccepted", Math.max(0, start - 2)); lead.linkedinAccepted = true; }
      }
      lead.events.sort((a, b) => new Date(b.date) - new Date(a.date));
      const latest = lead.events[0];
      if (latest) { lead.latestActivityDate = latest.date; lead.latest = latest.type.replace(/([a-z])([A-Z])/g, "$1 $2"); lead.content = latest.url || latest.subject; }
      leads.push(finalize(lead));
    }
  }
  leads.sort((a, b) => new Date(b.latestActivityDate || 0) - new Date(a.latestActivityDate || 0));

  // Campaign roll-up (same shape as summarizeCampaigns)
  const campaignStats = campaigns.map(c => {
    const cl = leads.filter(l => l.campaignId === c.id);
    const st = { ...c, leads: cl.length, sent: 0, opens: 0, clicks: 0, uniqueClicks: 0, replies: 0, calendarClicks: 0, botClicks: 0, high: 0, medium: 0, nurture: 0, appointments: 0 };
    for (const l of cl) {
      st.sent += l.sent; st.opens += l.opens; st.clicks += l.clicks; st.replies += l.replies; st.calendarClicks += l.calendar ? 1 : 0;
      if (l.clicks) st.uniqueClicks++;
      if (l.priority === "High Priority") st.high++; else if (l.priority === "Medium Priority") st.medium++; else if (l.priority === "Nurture Candidate") st.nurture++;
    }
    st.score = Math.min(100, Math.round(st.opens * 0.03 + st.clicks * 0.45 + st.replies * 2 + st.calendarClicks * 4));
    st.status = st.calendarClicks || st.replies || st.score >= 70 ? "Sales Ready" : st.clicks || st.score >= 35 ? "Warm Engagement" : st.opens ? "Nurture Opportunity" : "Needs Review";
    st.action = st.calendarClicks ? "Prioritize calendar-click follow-up" : st.replies ? "Route replies to sales review" : st.clicks ? "Use clicked content in personalized follow-up" : "Monitor open-only leads";
    st.topContent = CONTENT[campaigns.indexOf(c) % CONTENT.length];
    return st;
  });
  const leadDb = { source: "demo", campaigns: campaignStats, leads, counts: { allCampaigns: campaigns.length, campaigns: campaigns.length, campaignLeads: leads.length, activities: leads.reduce((s, l) => s + l.events.length, 0), contacts: leads.length, leads: leads.length } };

  // ── Per-visitor edits (notes, stages) persist in this browser only ──
  const STORE_KEY = "gtm_demo_store_v1";
  let overrides = {};
  try { overrides = JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch (_) {}
  const saveOverrides = o => { overrides = o || {}; try { localStorage.setItem(STORE_KEY, JSON.stringify(overrides)); } catch (_) {} };

  // ── Website, search and social sample data ──
  function searchConsole(days) {
    const daily = Array.from({ length: days }, (_, i) => { const imp = int(180, 420); const clicks = Math.round(imp * (0.015 + rnd() * 0.02));
      return { date: new Date(NOW - (days - i) * DAY).toISOString().slice(0, 10), clicks, impressions: imp, ctr: clicks / imp, position: +(14 + rnd() * 8).toFixed(1) }; });
    const q = (query, clicks, impressions, position) => ({ query, clicks, impressions, ctr: clicks / impressions, position });
    const p = (page, clicks, impressions, position) => ({ page: "https://example.com" + page, clicks, impressions, ctr: clicks / impressions, position });
    return { daily,
      topQueries: [q("workforce wellbeing analytics", 64, 1890, 6.2), q("employee burnout statistics 2026", 51, 3120, 8.9), q("how to measure employee wellbeing", 38, 1460, 7.4),
        q("duty of care checklist employers", 29, 980, 5.1), q("wellbeing roi calculator", 22, 610, 4.3), q("occupational health risk assessment", 18, 1210, 11.8),
        q("what is wellbeing risk intelligence", 15, 340, 3.2), q("employee assistance program alternatives", 11, 870, 13.5)],
      topPages: [p("/reports/workforce-risk-index", 88, 2650, 6.8), p("/blog/duty-of-care-checklist", 61, 1980, 5.6), p("/roi-calculator", 37, 720, 4.9),
        p("/case-studies/turnover-reduction", 25, 640, 9.2), p("/", 21, 410, 2.4), p("/webinar/burnout-to-business-outcomes", 17, 530, 10.1)] };
  }
  function analytics(days) {
    const f = days / 28;
    return { overview: { sessions: Math.round(2210 * f), totalUsers: Math.round(1740 * f), newUsers: Math.round(1390 * f), screenPageViews: Math.round(3480 * f), bounceRate: 0.61 },
      sources: [{ source: "google / organic", sessions: Math.round(820 * f), totalUsers: Math.round(690 * f) }, { source: "lemlist / email", sessions: Math.round(460 * f), totalUsers: Math.round(330 * f) },
        { source: "linkedin.com / social", sessions: Math.round(390 * f), totalUsers: Math.round(320 * f) }, { source: "(direct) / (none)", sessions: Math.round(310 * f), totalUsers: Math.round(270 * f) },
        { source: "chatgpt.com / referral", sessions: Math.round(64 * f), totalUsers: Math.round(58 * f) }],
      topPages: [{ page: "/reports/workforce-risk-index", screenPageViews: Math.round(910 * f), totalUsers: Math.round(640 * f), averageSessionDuration: 142 },
        { page: "/", screenPageViews: Math.round(780 * f), totalUsers: Math.round(610 * f), averageSessionDuration: 58 },
        { page: "/roi-calculator", screenPageViews: Math.round(400 * f), totalUsers: Math.round(290 * f), averageSessionDuration: 196 }],
      utmCampaigns: [{ campaign: "q3-people-leaders", sessions: Math.round(210 * f), bounceRate: 0.48 }, { campaign: "occ-health-abm", sessions: Math.round(160 * f), bounceRate: 0.41 },
        { campaign: "risk-index-webinar", sessions: Math.round(140 * f), bounceRate: 0.37 }, { campaign: "linkedin-newsletter", sessions: Math.round(120 * f), bounceRate: 0.52 }] };
  }
  const clarity = {
    lastUpdated: new Date().toISOString(), period: "Last 30 days",
    overview: { totalSessions: 2280, uniqueUsers: 1795, avgEngagementTime: 74.2, bounceRate: 58.7, pagesPerSession: 1.9, avgScrollDepth: 46.3, totalDeadClicks: 112, totalRageClicks: 19 },
    topPages: [{ url: "https://example.com/reports/workforce-risk-index", sessions: 640, scrollDepth: 62, engagementTime: 131 }, { url: "https://example.com/", sessions: 590, scrollDepth: 38, engagementTime: 49 },
      { url: "https://example.com/roi-calculator", sessions: 280, scrollDepth: 71, engagementTime: 188 }, { url: "https://example.com/blog/duty-of-care-checklist", sessions: 260, scrollDepth: 55, engagementTime: 97 }],
    channels: [{ channel: "Organic search", sessions: 830, bounceRate: 54.2, engagementTime: 81 }, { channel: "Email", sessions: 470, bounceRate: 46.8, engagementTime: 102 },
      { channel: "Social", sessions: 400, bounceRate: 63.5, engagementTime: 57 }, { channel: "Direct", sessions: 320, bounceRate: 61.1, engagementTime: 66 }, { channel: "AI assistants", sessions: 70, bounceRate: 38.6, engagementTime: 144 }],
    devices: [{ device: "Desktop", sessions: 1520, bounceRate: 52.4 }, { device: "Mobile", sessions: 710, bounceRate: 71.3 }, { device: "Tablet", sessions: 50, bounceRate: 60.0 }],
    countries: [{ country: "United States", sessions: 1690 }, { country: "Canada", sessions: 190 }, { country: "United Kingdom", sessions: 150 }, { country: "India", sessions: 120 }, { country: "Australia", sessions: 60 }],
    deadClicks: [{ url: "https://example.com/", count: 41 }, { url: "https://example.com/reports/workforce-risk-index", count: 33 }, { url: "https://example.com/pricing", count: 21 }]
  };
  function aiVisibility() {
    return { aiReadinessScore: 58, page1Count: 14, totalIndexedPages: 46, featuredSnippetCandidates: 5,
      branded: { clicks: 96, impressions: 640, queries: 12 }, nonBranded: { clicks: 214, impressions: 9870, queries: 188 },
      questionQueries: [{ query: "how to measure employee wellbeing", impressions: 1460, clicks: 38, position: 7.4 }, { query: "what is wellbeing risk intelligence", impressions: 340, clicks: 15, position: 3.2 },
        { query: "how much does employee burnout cost", impressions: 1120, clicks: 12, position: 12.6 }, { query: "what should a duty of care policy include", impressions: 520, clicks: 9, position: 8.8 }],
      lowVisibilityPages: [{ page: "https://example.com/blog/eap-vs-wellbeing-platforms", position: 24.1, impressions: 410 }, { page: "https://example.com/industries/logistics", position: 31.5, impressions: 220 }] };
  }
  const posts = [
    ["Burnout isn't an HR metric. It's a business risk metric. Here's how three COOs started reporting it to their boards…", 4820, 96, 14, 9],
    ["We analysed 40 duty-of-care policies. 31 had no way to measure whether they worked. A short checklist to fix that…", 3910, 71, 22, 6],
    ["New: the Workforce Risk Index. Benchmarks for absence, turnover and wellbeing risk across 9 industries.", 6120, 142, 31, 18],
    ["Webinar recap: from wellbeing surveys to business outcomes — the 4 questions every CFO asks.", 2740, 48, 9, 3],
    ["Your EAP utilisation rate is not a wellbeing strategy. What to track instead 👇", 3380, 64, 17, 5],
    ["Occupational health teams are sitting on the richest risk data in the company. Most of it never reaches the leadership team.", 2950, 57, 12, 4]
  ].map((p, i) => ({ id: "post_" + i, text: p[0], publishedAt: daysAgo(3 + i * 5), metrics: [{ type: "impressions", value: p[1] }, { type: "reactions", value: p[2] }, { type: "comments", value: p[3] }, { type: "reposts", value: p[4] }] }));

  function leadIntel(body) {
    const co = COMPANIES.find(c => c[0] === body.company) || COMPANIES[0];
    const emp = int(800, 6000);
    return {
      company: co[0], domain: co[1], lead: { fullName: body.fullName, title: body.title },
      companyProfile: { name: co[0], industry: co[2], subIndustry: "", employeeCount: emp, location: "United States", founded: int(1975, 2012), revenue: "$" + int(80, 900) + "M",
        description: `${co[0]} is a fictional ${co[2].toLowerCase()} company used in this demo.`, technologies: ["Workday", "Microsoft 365", "Salesforce"], linkedin: "", totalFunding: "", recentFunding: "" },
      leadProfile: { name: body.fullName, title: body.title, seniority: /chief|vp|head|ceo|coo|director/i.test(body.title || "") ? "Executive" : "Manager",
        headline: `${body.title} at ${co[0]}`, city: "Austin", state: "Texas", country: "United States", linkedin: "", employmentHistory: [{ title: body.title, organization: co[0], current: true }] },
      buyingSignals: [{ label: "New people leader in last 90 days", strength: "high", detail: "Leadership change creates a window to revisit wellbeing measurement." },
        { label: "Hiring for people analytics", strength: "medium", detail: "Open role suggests appetite for workforce data." },
        { label: "Turnover mentioned on earnings call", strength: "medium", detail: "Cost pressure links wellbeing to business outcomes." }],
      jobPostings: [],
      icpFit: { track: body.track, companyContext: `${co[0]} is a ${co[2]} company with about ${emp} employees.`, leadContext: `${body.fullName} is ${body.title}.`,
        wellbeingRelevance: ["High-pressure industry with measurable absence and turnover costs", emp > 1000 ? "Large workforce — needs a scalable measurement layer" : "Mid-size — right size for a fast pilot", "Title owns the budget or influences it"],
        suggestedQuestions: ["How do you measure whether your wellbeing programs change absence or turnover today?", "Who sees workforce risk data at leadership level?", "What would a 90-day pilot need to prove?"],
        useCaseTemplate: { headline: `Turning wellbeing data into business outcomes at ${co[0]}`, challenge: "Wellbeing spend is rising but its impact on absence, turnover and safety is not measured.",
          solution: "One view that links wellbeing signals to the risk metrics leadership already tracks.", impact: "Earlier intervention, a clearer ROI story and fewer surprises in turnover.", callToAction: `Book a 20-minute walkthrough with ${body.fullName}.` } }
    };
  }

  // ── Router ──
  const nativeFetch = window.fetch.bind(window);
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  window.fetch = async function (input, init = {}) {
    const raw = typeof input === "string" ? input : input.url;
    const u = new URL(raw, location.href);
    const i = u.pathname.indexOf("/api/");
    if (i < 0) return nativeFetch(input, init);
    const path = u.pathname.slice(i), method = (init.method || "GET").toUpperCase();
    let body = {}; try { body = init.body ? JSON.parse(init.body) : {}; } catch (_) {}
    const days = +(u.searchParams.get("days") || 28);
    await new Promise(r => setTimeout(r, path.includes("lead-database") ? 500 : 120));
    switch (path) {
      case "/api/auth/me": return json({ email: "demo@example.com", role: "admin" });
      case "/api/auth/logout": return json({ ok: true });
      case "/api/auth/change-password": return json({ error: "Disabled in demo mode" }, 400);
      case "/api/admin/users": return method === "GET" ? json({ users: [{ email: "demo@example.com", role: "admin", createdAt: daysAgo(200) }].concat(SENDERS.map(e => ({ email: e, role: "sales", createdAt: daysAgo(150) }))) }) : json({ error: "Disabled in demo mode" }, 400);
      case "/api/store":
        if (method === "POST") { saveOverrides(body.overrides || {}); return json({ ok: true }); }
        return json({ syncCache: { ...leadDb, lastSync: new Date().toISOString() }, overrides });
      case "/api/lemlist/campaigns": return json({ campaigns: campaignStats });
      case "/api/lemlist/lead-database": return json(leadDb);
      case "/api/lemlist/push": return json({ ok: true, demo: true });
      case "/api/apollo/enrich": return json({ phone: "+1 555 01" + int(10, 99), title: body.title || "", employeeCount: int(500, 5000) });
      case "/api/lead-intel": return json(leadIntel(body));
      case "/api/status": return json({ mode: "Demo (fictional sample data)", lemlist: { configured: true, masked: "demo••••" }, apollo: { configured: true, masked: "demo••••" },
        google: { configured: true, connected: true }, zoho: { configured: true, connected: true }, buffer: { configured: true, masked: "demo••••" } });
      case "/api/google/status": return json({ configured: true, connected: true });
      case "/api/google/auth": case "/api/zoho/auth": return json({ error: "Connections are disabled in demo mode" });
      case "/api/google/search-console": return json(searchConsole(days));
      case "/api/google/analytics": return json(analytics(days));
      case "/api/google/ai-visibility": return json(aiVisibility());
      case "/api/clarity/dashboard": return json(clarity);
      case "/api/buffer/channels": return json({ orgs: [{ id: "org_demo" }], channels: [{ id: "ch_demo", name: "Demo Company Page", service: "linkedin" }] });
      case "/api/buffer/metrics": return json({ last30: { metrics: [{ type: "postCount", value: 9 }, { type: "reactions", value: 412 }, { type: "comments", value: 88 }, { type: "reposts", value: 41 }, { type: "impressions", value: 21870 }] },
        last90: { metrics: [{ type: "postCount", value: 26 }, { type: "reactions", value: 1130 }, { type: "comments", value: 241 }, { type: "impressions", value: 63400 }] } });
      case "/api/buffer/posts": return json({ posts });
      case "/api/zoho/status": return json({ connected: true });
      case "/api/zoho/sync": return json({ lastSynced: daysAgo(0), contacts: [], leads: [], deals: [], contactDealMap: {} });
      case "/api/zoho/push-reply": case "/api/zoho/outbox": return json({ ok: true, demo: true });
      case "/api/form-submissions": return json({ submissions: leads.filter(l => l.calendar).slice(0, 6).map((l, k) => ({ email: l.email, formName: k % 2 ? "ROI calculator" : "Risk Index download", submittedAt: daysAgo(k * 3 + 1) })) });
      case "/api/form-submissions/backfill": return json({ ok: true, imported: 0 });
      case "/api/alerts/send": return json({ ok: true, demo: true });
      default: return json({ error: "Not available in demo mode" }, 404);
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    const b = document.createElement("div");
    b.textContent = "Demo mode · all companies, people and numbers are fictional";
    b.style.cssText = "position:fixed;bottom:12px;right:12px;z-index:9999;background:#111827;color:#fff;font:600 12px Inter,system-ui,sans-serif;padding:8px 12px;border-radius:8px;opacity:.9;pointer-events:none";
    document.body.appendChild(b);
  });
})();
