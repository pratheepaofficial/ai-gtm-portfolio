const http = require("http");
const BRAND = process.env.BRAND_NAME || "Your Company";
const BRAND_RE = new RegExp(BRAND.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { createLemlistSync } = require("./lemlistSync");

loadEnv();

const root = __dirname;
const port = Number(process.env.PORT || 8080);
const lemlistBaseUrl = process.env.LEMLIST_BASE_URL || "https://api.lemlist.com";
const apolloBaseUrl = process.env.APOLLO_BASE_URL || "https://api.apollo.io";
const dataDir = path.join(root, "data");

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir);

// ── Auth: password hashing ──

function hashPassword(plain) {
  const salt = crypto.randomBytes(32).toString("hex");
  const hash = crypto.pbkdf2Sync(plain, salt, 100000, 64, "sha512").toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(plain, stored) {
  const [salt, hash] = stored.split(":");
  const derived = crypto.pbkdf2Sync(plain, salt, 100000, 64, "sha512").toString("hex");
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(derived, "hex"));
}

// ── Auth: sessions (file-backed for Cloud Run persistence) ──

const sessions = new Map();
const SESSION_MAX_AGE = 30 * 24 * 60 * 60 * 1000;
const sessionsFile = path.join(dataDir, "sessions.json");

function loadSessions() {
  try {
    const data = JSON.parse(fs.readFileSync(sessionsFile, "utf8"));
    for (const [id, s] of Object.entries(data)) {
      if (Date.now() - s.createdAt < SESSION_MAX_AGE) sessions.set(id, s);
    }
  } catch {}
}
function saveSessions() {
  const obj = {};
  for (const [id, s] of sessions) obj[id] = s;
  try { fs.writeFileSync(sessionsFile, JSON.stringify(obj), "utf8"); } catch {}
}
loadSessions();

function createSession(user) {
  const id = crypto.randomBytes(32).toString("hex");
  sessions.set(id, { email: user.email, role: user.role, createdAt: Date.now() });
  saveSessions();
  return id;
}

function getSession(req) {
  const cookie = req.headers.cookie || "";
  const match = cookie.match(/(?:^|;\s*)sid=([a-f0-9]+)/);
  if (!match) return null;
  const session = sessions.get(match[1]);
  if (!session) return null;
  if (Date.now() - (session.lastAccess || session.createdAt) > SESSION_MAX_AGE) {
    sessions.delete(match[1]);
    saveSessions();
    return null;
  }
  session.lastAccess = Date.now();
  saveSessions();
  return { ...session, sid: match[1] };
}

function sessionCookie(sid, maxAge) {
  const parts = [`sid=${sid}`, "HttpOnly", "SameSite=Strict", "Path=/", `Max-Age=${maxAge}`];
  if (process.env.K_SERVICE || process.env.RENDER || process.env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

// ── Auth: user storage ──

const usersFile = path.join(dataDir, "users.json");

function loadUsers() {
  if (!fs.existsSync(usersFile)) return [];
  try { return JSON.parse(fs.readFileSync(usersFile, "utf8")); } catch { return []; }
}

function saveUsers(users) {
  fs.writeFileSync(usersFile, JSON.stringify(users, null, 2), "utf8");
}

function initUsers() {
  let users = loadUsers();
  if (users.length === 0) {
    users = [
      { email: process.env.ADMIN_EMAIL || "admin@example.com", passwordHash: hashPassword(process.env.ADMIN_PASSWORD || "change-me-now"), role: "admin", createdAt: new Date().toISOString() }
    ];
    saveUsers(users);
    console.log("Created default admin user");
    console.log("Admin user created from ADMIN_EMAIL / ADMIN_PASSWORD. Change the password after first login.");
  }
  return users;
}

initUsers();

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    // ── Auth routes (unprotected) ──
    if (url.pathname === "/api/auth/login" && req.method === "POST") {
      const body = await readBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!email || !password) return sendJson(res, 400, { error: "Email and password required" });
      const users = loadUsers();
      const user = users.find(u => u.email === email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return sendJson(res, 401, { error: "Invalid email or password" });
      }
      const sid = createSession(user);
      res.setHeader("Set-Cookie", sessionCookie(sid, 30 * 86400));
      return sendJson(res, 200, { ok: true, email: user.email, role: user.role });
    }

    if (url.pathname === "/api/auth/logout" && req.method === "POST") {
      const session = getSession(req);
      if (session) { sessions.delete(session.sid); saveSessions(); }
      res.setHeader("Set-Cookie", sessionCookie("deleted", 0));
      return sendJson(res, 200, { ok: true });
    }

    // ── Serve login page and assets without auth ──
    if (url.pathname === "/login.html" || url.pathname === "/login") {
      return serveStatic("/login.html", res);
    }
    if (url.pathname.startsWith("/assets/")) {
      return serveStatic(url.pathname, res);
    }

    // ── OAuth callbacks (before auth middleware — comes from external redirects) ──
    if (url.pathname === "/api/google/callback") return handleGoogleCallback(req, res, url);
    if (url.pathname === "/api/zoho/callback") return handleZohoCallback(req, res, url);

    // ── Webhooks (no auth required) ──
    if (url.pathname === "/api/webhook/zoho-forms" && req.method === "POST") {
      const body = await readBody(req);
      return handleZohoFormWebhook(res, body);
    }
    if (url.pathname === "/api/webhook/zoho-forms" && req.method === "GET") {
      return sendJson(res, 200, { status: "ok", endpoint: "zoho-forms-webhook" });
    }

    // ── Auth middleware: everything below requires a session ──
    const session = getSession(req);
    if (!session) {
      if (url.pathname.startsWith("/api/")) return sendJson(res, 401, { error: "Not authenticated" });
      res.writeHead(302, { Location: "/login.html" });
      return res.end();
    }
    req.user = session;

    // ── Auth info ──
    if (url.pathname === "/api/auth/me") {
      return sendJson(res, 200, { email: session.email, role: session.role });
    }

    if (url.pathname === "/api/auth/change-password" && req.method === "POST") {
      const body = await readBody(req);
      const current = String(body.currentPassword || "");
      const newPass = String(body.newPassword || "");
      if (!current || !newPass) return sendJson(res, 400, { error: "Current and new password required" });
      if (newPass.length < 8) return sendJson(res, 400, { error: "Password must be at least 8 characters" });
      const users = loadUsers();
      const user = users.find(u => u.email === session.email);
      if (!user || !verifyPassword(current, user.passwordHash)) return sendJson(res, 401, { error: "Current password is incorrect" });
      user.passwordHash = hashPassword(newPass);
      saveUsers(users);
      return sendJson(res, 200, { ok: true });
    }

    // ── Admin: user management ──
    if (url.pathname === "/api/admin/users" && req.method === "GET") {
      if (session.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const users = loadUsers().map(u => ({ email: u.email, role: u.role, createdAt: u.createdAt }));
      return sendJson(res, 200, { users });
    }

    if (url.pathname === "/api/admin/users" && req.method === "POST") {
      if (session.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const body = await readBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const role = ["admin", "sales", "viewer"].includes(body.role) ? body.role : "viewer";
      if (!email || !password) return sendJson(res, 400, { error: "Email and password required" });
      if (password.length < 8) return sendJson(res, 400, { error: "Password must be at least 8 characters" });
      const users = loadUsers();
      if (users.find(u => u.email === email)) return sendJson(res, 409, { error: "User already exists" });
      users.push({ email, passwordHash: hashPassword(password), role, createdAt: new Date().toISOString() });
      saveUsers(users);
      return sendJson(res, 201, { ok: true, email, role });
    }

    if (url.pathname === "/api/admin/users" && req.method === "DELETE") {
      if (session.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const body = await readBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      if (email === session.email) return sendJson(res, 400, { error: "Cannot delete your own account" });
      const users = loadUsers();
      const filtered = users.filter(u => u.email !== email);
      if (filtered.length === users.length) return sendJson(res, 404, { error: "User not found" });
      saveUsers(filtered);
      return sendJson(res, 200, { ok: true });
    }

    if (url.pathname === "/api/status") {
      const gTokens = loadGoogleTokens();
      const zTokens = loadZohoTokens();
      return sendJson(res, 200, {
        mode: "live",
        lemlist: keyInfo(process.env.LEMLIST_API_KEY),
        apollo: keyInfo(process.env.APOLLO_API_KEY),
        google: {
          configured: Boolean(process.env.GOOGLE_CLIENT_ID),
          connected: Boolean(gTokens && (gTokens.access_token || gTokens.refresh_token)),
          ga4PropertyId: process.env.GA4_PROPERTY_ID || ""
        },
        zoho: {
          configured: Boolean(process.env.ZOHO_CLIENT_ID),
          connected: Boolean(zTokens && zTokens.refresh_token),
        },
        buffer: {
          configured: Boolean(process.env.BUFFER_API_KEY),
          masked: process.env.BUFFER_API_KEY ? process.env.BUFFER_API_KEY.substring(0, 6) + "..." : ""
        },
        alerts: {
          resend: keyInfo(process.env.RESEND_API_KEY),
          sendgrid: keyInfo(process.env.SENDGRID_API_KEY),
          from: process.env.ALERT_FROM_EMAIL || "",
          configured: Boolean((process.env.RESEND_API_KEY || process.env.SENDGRID_API_KEY) && process.env.ALERT_FROM_EMAIL)
        },
        urls: publicUrls(req)
      });
    }

    if (url.pathname === "/api/store" && req.method === "GET") return handleLoadStore(res);
    if (url.pathname === "/api/store" && req.method === "POST") { const body = await readBody(req); return handleSaveStore(res, body); }

    if (url.pathname === "/api/lemlist/campaigns") return handleLemlistCampaigns(res, url);
    // Activities endpoint kept for lead-database internal use only
    if (url.pathname === "/api/lemlist/contacts") return handleLemlistCollection(res, "/api/contacts", "contacts", url);
    if (url.pathname === "/api/lemlist/lead-database") return handleLemlistLeadDatabase(res, url);

    if (url.pathname === "/api/lemlist/push" && req.method === "POST") {
      const body = await readBody(req);
      return handleLemlistPush(res, body);
    }

    if (url.pathname === "/api/apollo/enrich" && req.method === "POST") {
      const body = await readBody(req);
      return handleApolloEnrich(res, body);
    }

    if (url.pathname === "/api/lead-intel" && req.method === "POST") {
      const body = await readBody(req);
      return handleLeadIntel(res, body);
    }

    // ── Google OAuth & Analytics ──
    if (url.pathname === "/api/google/auth") return handleGoogleAuth(res);
    if (url.pathname === "/api/google/callback") return handleGoogleCallback(req, res, url);
    if (url.pathname === "/api/google/status") return handleGoogleStatus(res);
    if (url.pathname === "/api/google/search-console") return handleSearchConsole(res, url);
    if (url.pathname === "/api/google/analytics") return handleGA4(res, url);
    if (url.pathname === "/api/google/ai-visibility") return handleAIVisibility(res, url);

    // ── Buffer / LinkedIn Analytics ──
    if (url.pathname === "/api/buffer/channels" && req.method === "GET") return handleBufferChannels(res);
    if (url.pathname === "/api/buffer/posts" && req.method === "GET") return handleBufferPosts(res, url);
    if (url.pathname === "/api/buffer/metrics" && req.method === "GET") return handleBufferMetrics(res, url);

    // ── Microsoft Clarity ──
    if (url.pathname === "/api/clarity/dashboard") return handleClarityDashboard(res);

    if (url.pathname === "/api/zoho/auth") return handleZohoAuth(res);
    if (url.pathname === "/api/zoho/callback") return handleZohoCallback(req, res, url);
    if (url.pathname === "/api/zoho/status") return handleZohoStatus(res);
    if (url.pathname === "/api/zoho/sync" && req.method === "GET") return handleZohoSync(res);
    if (url.pathname === "/api/zoho/push-reply" && req.method === "POST") { const body = await readBody(req); return handleZohoPushReply(res, body); }
    if (url.pathname === "/api/zoho/outbox" && req.method === "POST") { const body = await readBody(req); return handleZohoOutbox(res, body); }
    if (url.pathname === "/api/zoho/outbox" && req.method === "GET") return handleZohoOutboxGet(res);
    if (url.pathname === "/api/form-submissions" && req.method === "GET") return handleFormSubmissions(res);
    if (url.pathname === "/api/form-submissions/backfill" && req.method === "POST") return handleFormBackfill(res);

    if (url.pathname === "/api/alerts/send" && req.method === "POST") {
      const body = await readBody(req);
      return handleSendAlert(res, body);
    }

    return serveStatic(url.pathname, res);
  } catch (err) {
    return sendJson(res, 500, { error: "Server error", detail: err.message });
  }
});

if (require.main === module) {
  server.listen(port, async () => {
    console.log(`\nGTM Intelligence Hub`);
    console.log(`Running at http://localhost:${port}\n`);
    console.log(`Lemlist: ${process.env.LEMLIST_API_KEY ? "configured" : "NOT configured"}`);
    console.log(`Apollo:  ${process.env.APOLLO_API_KEY ? "configured" : "NOT configured"}\n`);

    // Pre-refresh OAuth tokens on startup so connections survive Render sleep/wake
    try {
      const gt = await getValidGoogleToken();
      console.log(`Google:  ${gt ? "token refreshed" : "not connected"}`);
    } catch (e) { console.log("Google:  refresh failed -", e.message); }
    try {
      const zt = await getValidZohoToken();
      console.log(`Zoho:    ${zt ? "token refreshed" : "not connected"}`);
    } catch (e) { console.log("Zoho:    refresh failed -", e.message); }
  });
}

module.exports = { server };

// ── Data persistence ──

function handleLoadStore(res) {
  const fp = path.join(dataDir, "store.json");
  if (!fs.existsSync(fp)) return sendJson(res, 200, { empty: true });
  try { return sendJson(res, 200, JSON.parse(fs.readFileSync(fp, "utf8"))); }
  catch { return sendJson(res, 200, { empty: true }); }
}

function handleSaveStore(res, body) {
  fs.writeFileSync(path.join(dataDir, "store.json"), JSON.stringify(body), "utf8");
  return sendJson(res, 200, { saved: true, ts: new Date().toISOString() });
}

// ── Lemlist campaigns ──

async function handleLemlistCampaigns(res, url) {
  const apiKey = process.env.LEMLIST_API_KEY;
  if (!apiKey) return sendJson(res, 400, { error: "LEMLIST_API_KEY not configured" });
  const includeArchived = url.searchParams.get("includeArchived") === "true";
  try {
    const sync = createLemlistSync({ apiKey, baseUrl: lemlistBaseUrl });
    const campaigns = await sync.fetchCampaigns({ includeArchived });
    const all = await sync.fetchCampaigns({ includeArchived: true });
    return sendJson(res, 200, { source: "lemlist", campaigns, counts: { campaigns: campaigns.length, allCampaigns: all.length } });
  } catch (err) {
    return sendJson(res, 502, { error: "Cannot reach Lemlist", detail: err.message });
  }
}

// ── Lemlist generic collection ──

async function handleLemlistCollection(res, apiPath, key, url) {
  const apiKey = process.env.LEMLIST_API_KEY;
  if (!apiKey) return sendJson(res, 400, { error: "LEMLIST_API_KEY not configured" });
  try {
    const sync = createLemlistSync({ apiKey, baseUrl: lemlistBaseUrl });
    const campaigns = await sync.fetchCampaigns({ includeArchived: true });
    const result = await sync.buildLeadDatabase({ includeArchived: true, activityMax: Number(url.searchParams.get("max") || 10000) });
    return sendJson(res, 200, { source: "lemlist", [key]: result[key] || [], pageInfo: result.pageInfo });
  } catch (err) {
    return sendJson(res, 502, { error: `Cannot reach Lemlist ${key}`, detail: err.message });
  }
}

// ── Lemlist lead database ──

async function handleLemlistLeadDatabase(res, url) {
  const apiKey = process.env.LEMLIST_API_KEY;
  if (!apiKey) return sendJson(res, 400, { error: "LEMLIST_API_KEY not configured" });
  const max = Number(url.searchParams.get("max") || 10000);
  const campaignIds = [...url.searchParams.getAll("campaignId").filter(Boolean)];
  const campaignNames = [...url.searchParams.getAll("campaignName").filter(Boolean)];

  try {
    const sync = createLemlistSync({ apiKey, baseUrl: lemlistBaseUrl });
    const result = await sync.buildLeadDatabase({
      includeArchived: url.searchParams.get("includeArchived") === "true",
      campaignIds,
      campaignNames,
      activityMax: max,
      contactMax: Number(url.searchParams.get("contactMax") || 800),
      maxPerCampaign: Number(url.searchParams.get("maxPerCampaign") || 5000)
    });
    return sendJson(res, 200, result);
  } catch (err) {
    return sendJson(res, 502, { error: "Cannot build lead database", detail: err.message });
  }
}

// ── Lemlist push lead to campaign ──

async function handleLemlistPush(res, body) {
  const apiKey = process.env.LEMLIST_API_KEY;
  if (!apiKey) return sendJson(res, 400, { error: "LEMLIST_API_KEY not configured" });
  const { campaignId, leads } = body;
  if (!campaignId) return sendJson(res, 400, { error: "campaignId is required" });
  if (!leads || !leads.length) return sendJson(res, 400, { error: "leads array is required" });

  try {
    const sync = createLemlistSync({ apiKey, baseUrl: lemlistBaseUrl });
    const results = [];
    for (const lead of leads.slice(0, 50)) {
      try {
        const r = await sync.addLeadToCampaign(campaignId, lead);
        results.push({ email: lead.email, status: "added", data: r });
      } catch (err) {
        results.push({ email: lead.email, status: "error", error: err.message });
      }
    }
    const added = results.filter(r => r.status === "added").length;
    const errors = results.filter(r => r.status === "error").length;
    return sendJson(res, 200, { pushed: added, errors, total: results.length, results });
  } catch (err) {
    return sendJson(res, 502, { error: "Lemlist push failed", detail: err.message });
  }
}

// ── Apollo enrichment ──

async function handleApolloEnrich(res, lead) {
  const apiKey = process.env.APOLLO_API_KEY;
  if (!apiKey) return sendJson(res, 400, { error: "APOLLO_API_KEY not configured" });

  const parts = String(lead.fullName || "").trim().split(/\s+/);
  const payload = {
    first_name: parts[0] || "", last_name: parts.length > 1 ? parts.slice(1).join(" ") : "",
    email: lead.email, organization_name: lead.company, domain: lead.domain,
    reveal_personal_emails: false, reveal_phone_number: Boolean(process.env.APOLLO_WEBHOOK_URL)
  };
  if (process.env.APOLLO_WEBHOOK_URL) payload.webhook_url = process.env.APOLLO_WEBHOOK_URL;

  let vendorRes;
  try {
    vendorRes = await fetch(new URL("/api/v1/people/match", apolloBaseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "x-api-key": apiKey },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    return sendJson(res, 502, { error: "Cannot reach Apollo", detail: err.message });
  }

  const text = await vendorRes.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!vendorRes.ok) return sendJson(res, vendorRes.status, body);

  const person = body.person || body;
  return sendJson(res, 200, {
    status: person ? "Matched" : "Not found",
    phone: person?.phone_numbers?.[0]?.raw_number || person?.phone_numbers?.[0]?.sanitized_number || person?.phone || "",
    title: person?.title || "",
    organization: person?.organization?.name || "",
    linkedin: person?.linkedin_url || "",
    employeeCount: person?.organization?.estimated_num_employees || "",
    raw: body
  });
}

// ── Lead Intelligence ──

async function handleLeadIntel(res, lead) {
  const apiKey = process.env.APOLLO_API_KEY;
  let domain = lead.domain || "";
  if (!domain && lead.email && lead.email.includes("@")) {
    const emailDomain = lead.email.split("@")[1];
    if (emailDomain && !/gmail|yahoo|hotmail|outlook|aol|icloud|proton/i.test(emailDomain)) domain = emailDomain;
  }
  const company = lead.company || "";
  const fullName = lead.fullName || "";
  const title = lead.title || "";
  const track = lead.track || "Commercial";

  const intel = {
    company: company,
    domain: domain,
    lead: { fullName, title },
    companyProfile: null,
    leadProfile: null,
    icpFit: null
  };

  // 1. Enrich organization via Apollo
  if (apiKey && domain) {
    try {
      const enrichRes = await fetch(`${apolloBaseUrl}/api/v1/organizations/enrich?domain=${encodeURIComponent(domain)}`, {
        headers: { Accept: "application/json", "x-api-key": apiKey }
      });
      if (enrichRes.ok) {
        const orgData = await enrichRes.json();
        const org = orgData.organization || orgData;
        intel.companyProfile = {
          name: org.name || company,
          industry: org.industry || "",
          subIndustry: org.sub_industry || "",
          employeeCount: org.estimated_num_employees || org.employee_count || "",
          revenue: org.annual_revenue_printed || org.annual_revenue || "",
          founded: org.founded_year || "",
          description: org.short_description || org.description || "",
          location: [org.city, org.state, org.country].filter(Boolean).join(", "),
          website: org.website_url || domain,
          linkedin: org.linkedin_url || "",
          technologies: (org.current_technologies || []).slice(0, 15).map(t => t.name || t),
          keywords: org.keywords || [],
          recentFunding: org.latest_funding_stage || "",
          totalFunding: org.total_funding_printed || org.total_funding || "",
          phoneNumber: org.phone || "",
          headcount: org.estimated_num_employees || ""
        };
      }
    } catch (err) {
      intel.companyProfile = { error: err.message };
    }
  }

  // 2. Enrich lead via Apollo people match
  if (apiKey && (lead.email || (fullName && company))) {
    try {
      const parts = fullName.trim().split(/\s+/);
      const payload = {
        first_name: parts[0] || "",
        last_name: parts.length > 1 ? parts.slice(1).join(" ") : "",
        email: lead.email,
        organization_name: company,
        domain: domain
      };
      const personRes = await fetch(new URL("/api/v1/people/match", apolloBaseUrl), {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", "x-api-key": apiKey },
        body: JSON.stringify(payload)
      });
      if (personRes.ok) {
        const personData = await personRes.json();
        const p = personData.person || personData;
        intel.leadProfile = {
          name: p.name || fullName,
          title: p.title || title,
          headline: p.headline || "",
          linkedin: p.linkedin_url || "",
          city: p.city || "",
          state: p.state || "",
          country: p.country || "",
          departments: p.departments || [],
          seniority: p.seniority || "",
          employmentHistory: (p.employment_history || []).slice(0, 5).map(e => ({
            title: e.title,
            company: e.organization_name,
            current: e.current,
            startDate: e.start_date,
            endDate: e.end_date
          }))
        };
      }
    } catch (err) {
      intel.leadProfile = { error: err.message };
    }
  }

  // 2b. Fetch job postings to detect hiring signals
  if (apiKey && domain) {
    try {
      const jobsRes = await fetch(`${apolloBaseUrl}/api/v1/organizations/job_postings?domain=${encodeURIComponent(domain)}`, {
        headers: { Accept: "application/json", "x-api-key": apiKey }
      });
      if (jobsRes.ok) {
        const jobsData = await jobsRes.json();
        intel.jobPostings = (jobsData.job_postings || []).slice(0, 20).map(j => ({
          title: j.title || "",
          location: j.location || j.city || "",
          postedDate: j.last_seen_at || j.posted_at || "",
          url: j.url || j.linkedin_url || ""
        }));
      }
    } catch { intel.jobPostings = []; }
  }

  // 2c. Generate buying signals
  intel.buyingSignals = generateBuyingSignals(intel);

  // 3. Generate ICP fit analysis
  const cp = intel.companyProfile || {};
  const lp = intel.leadProfile || {};
  const empCount = cp.employeeCount || "unknown";
  const industry = cp.industry || "";

  intel.icpFit = {
    companyContext: `${cp.name || company} is a ${industry} company with approximately ${empCount} employees${cp.location ? " based in " + cp.location : ""}. ${cp.description || ""}`,
    leadContext: `${fullName} serves as ${lp.title || title}${lp.seniority ? " (" + lp.seniority + " level)" : ""}. ${lp.headline || ""}`,
    track: track,
    wellbeingRelevance: generateWellbeingRelevance(industry, empCount, title, track),
    suggestedQuestions: generateSuggestedQuestions(industry, title, track),
    useCaseTemplate: generateUseCase(cp, lp, fullName, title, company, track)
  };

  return sendJson(res, 200, intel);
}

function generateWellbeingRelevance(industry, empCount, title, track) {
  const highBurnout = /health|hospital|nursing|pharma|financial|banking|insurance|tech|startup|retail|hospitality|manufacturing|logistics|education|nonprofit|government|military|veteran/i;
  const relevance = [];
  if (highBurnout.test(industry)) relevance.push("High-burnout industry — strong wellbeing needs");
  const numEmp = parseInt(empCount);
  if (numEmp > 1000) relevance.push("Large workforce — scalable wellbeing solution needed");
  else if (numEmp > 100) relevance.push(`Mid-size company — right size for ${BRAND} platform`);
  if (/chro|chief people|chief human|hr|people|wellbeing|wellness/i.test(title)) relevance.push("Direct wellbeing decision-maker");
  if (/ceo|coo|cfo/i.test(title)) relevance.push("C-suite — can champion org-wide wellbeing initiatives");
  if (/veteran|military|va\b|defense/i.test(industry)) relevance.push(`Veterans/military sector — strong mission alignment with ${BRAND}`);
  if (relevance.length === 0) relevance.push("Explore wellbeing needs during discovery call");
  return relevance;
}

function generateSuggestedQuestions(industry, title, track) {
  const questions = [
    "What does your current employee wellbeing program look like?",
    "How are you currently measuring the impact of wellbeing initiatives on productivity and retention?",
    "What are the biggest challenges your team faces around burnout and mental health?"
  ];
  if (/health|hospital|nursing/i.test(industry)) questions.push("How are you addressing compassion fatigue and burnout among healthcare workers?");
  if (/financial|banking|insurance/i.test(industry)) questions.push("How is the high-pressure financial environment affecting your team's wellbeing metrics?");
  if (/veteran|military/i.test(industry)) questions.push("What transition support and mental health resources are you providing for veterans?");
  if (/ceo|coo/i.test(title)) questions.push("How do you see wellbeing as a strategic lever for organizational performance?");
  if (/chro|hr|people/i.test(title)) questions.push("What data and analytics do you use to track workforce wellbeing trends?");
  if (track.toLowerCase().includes("mission")) questions.push("How does your organization's mission connect to the wellbeing of the people you serve and your staff?");
  return questions;
}

function generateUseCase(cp, lp, fullName, title, company, track) {
  const name = cp.name || company;
  const ind = cp.industry || "their industry";
  const empCount = cp.employeeCount || "their";
  const loc = cp.location || "";
  const desc = cp.description || "";

  return {
    headline: `How ${BRAND} Can Transform Wellbeing at ${name}`,
    challenge: `As a ${ind} organization${empCount !== "their" ? " with " + empCount + " employees" : ""}${loc ? " in " + loc : ""}, ${name} faces unique challenges around employee wellbeing, burnout prevention, and workforce resilience. ${desc ? "With their focus on " + desc.slice(0, 100) + "..." : ""} ${fullName}, as ${title}, is positioned to champion meaningful change.`,
    solution: `${BRAND}'s people analytics and wellbeing intelligence platform provides ${name} with:\n• Real-time workforce wellbeing metrics and predictive analytics\n• Personalized wellbeing pathways for ${empCount !== "their" ? empCount : "all"} employees\n• Data-driven insights connecting wellbeing to business performance\n• Scalable programs tailored to ${ind} sector challenges`,
    impact: `By partnering with ${BRAND}, ${name} can:\n• Reduce burnout rates and improve employee retention\n• Increase productivity through proactive wellbeing interventions\n• Build a culture of care that attracts top talent\n• Gain actionable insights from people analytics`,
    callToAction: `Schedule a personalized demo with ${fullName} to explore how ${BRAND}'s platform can address ${name}'s specific wellbeing challenges and deliver measurable ROI.`
  };
}

// ── Buying signals ──

function generateBuyingSignals(intel) {
  const signals = [];
  const cp = intel.companyProfile || {};
  const lp = intel.leadProfile || {};
  const jobs = intel.jobPostings || [];

  // 1. Heavy hiring detection
  if (jobs.length >= 10) {
    const wellbeingJobs = jobs.filter(j => /hr|people|wellbeing|wellness|benefits|culture|talent|employee experience/i.test(j.title));
    signals.push({
      type: "hiring",
      strength: "high",
      label: "Actively Hiring",
      detail: `${jobs.length} open positions found${wellbeingJobs.length ? ` — ${wellbeingJobs.length} in HR/People/Wellbeing` : ""}. Rapid growth often triggers wellbeing program investment.`
    });
    if (wellbeingJobs.length) {
      signals.push({
        type: "hiring_wellbeing",
        strength: "high",
        label: "Hiring for Wellbeing/People Roles",
        detail: `Actively recruiting: ${wellbeingJobs.slice(0, 3).map(j => j.title).join(", ")}. Strong signal they are investing in employee wellbeing.`
      });
    }
  } else if (jobs.length >= 3) {
    signals.push({
      type: "hiring",
      strength: "medium",
      label: "Moderate Hiring",
      detail: `${jobs.length} open positions found. Growing teams may need wellbeing support.`
    });
  }

  // 2. Company expansion signals
  const empCount = parseInt(cp.employeeCount);
  if (cp.recentFunding || cp.totalFunding) {
    signals.push({
      type: "expansion",
      strength: "high",
      label: "Recent Funding / Growth Capital",
      detail: `Funding: ${cp.totalFunding || "undisclosed"}${cp.recentFunding ? ` (${cp.recentFunding} stage)` : ""}. Funded companies often scale workforce and invest in people programs.`
    });
  }
  if (empCount > 500 && jobs.length >= 5) {
    signals.push({
      type: "expansion",
      strength: "medium",
      label: "Team Expansion",
      detail: `Large org (${empCount} employees) with ${jobs.length} open roles — likely expanding teams. Growth stress creates wellbeing needs.`
    });
  }

  // 3. Contact recently joined or promoted
  const history = lp.employmentHistory || [];
  if (history.length >= 1) {
    const current = history.find(e => e.current);
    if (current && current.startDate) {
      const startDate = new Date(current.startDate);
      const monthsInRole = Math.round((Date.now() - startDate) / (30 * 86400000));
      if (monthsInRole <= 6) {
        signals.push({
          type: "new_role",
          strength: "high",
          label: "Recently Joined / New in Role",
          detail: `${lp.name || "Contact"} started as ${current.title} at ${current.company} ${monthsInRole <= 1 ? "this month" : monthsInRole + " months ago"}. New leaders often bring in new programs and vendors.`
        });
      } else if (monthsInRole <= 12) {
        signals.push({
          type: "new_role",
          strength: "medium",
          label: "Relatively New in Role",
          detail: `${lp.name || "Contact"} has been ${current.title} at ${current.company} for ~${monthsInRole} months. Still in the window where new initiatives get launched.`
        });
      }
    }
    if (history.length >= 2) {
      const prev = history.find(e => !e.current);
      if (current && prev && current.company === prev.company && current.title !== prev.title) {
        signals.push({
          type: "promotion",
          strength: "high",
          label: "Recently Promoted",
          detail: `Promoted from ${prev.title} to ${current.title} at ${current.company}. Newly promoted leaders often champion new initiatives.`
        });
      }
    }
  }

  // 4. M&A / Change management signals (inferred from org data)
  const desc = (cp.description || "").toLowerCase();
  const keywords = (cp.keywords || []).map(k => String(k).toLowerCase());
  const allText = desc + " " + keywords.join(" ");
  if (/merger|acquisition|acquired|merged|m&a|restructur/i.test(allText)) {
    signals.push({
      type: "change_management",
      strength: "high",
      label: "M&A / Restructuring Detected",
      detail: "Company profile indicates merger, acquisition, or restructuring activity. Organizational change drives demand for wellbeing and transition support."
    });
  }
  if (/transformation|change management|reorganiz|pivot/i.test(allText)) {
    signals.push({
      type: "change_management",
      strength: "medium",
      label: "Organizational Transformation",
      detail: "Company appears to be undergoing organizational transformation. Change management periods are ideal for introducing wellbeing programs."
    });
  }

  // 5. Wellbeing program signals
  if (/wellbeing|wellness|mental health|employee assistance|eap|burnout|resilience|mindfulness/i.test(allText)) {
    signals.push({
      type: "wellbeing_interest",
      strength: "high",
      label: "Existing Wellbeing Focus",
      detail: `Company profile mentions wellbeing, mental health, or related programs. They already value this space — ${BRAND} can enhance or replace existing solutions.`
    });
  }
  const techList = (cp.technologies || []).map(t => String(t).toLowerCase()).join(" ");
  if (/wellbeing|wellness|headspace|calm|virgin pulse|limeade|castlight|grokker|wellable/i.test(techList)) {
    signals.push({
      type: "wellbeing_tech",
      strength: "high",
      label: "Using Wellbeing Technology",
      detail: `Company uses wellbeing-related technology. They are already investing in this space — ${BRAND} offers a more comprehensive, data-driven alternative.`
    });
  }

  // 6. LinkedIn activity note
  signals.push({
    type: "linkedin_note",
    strength: "info",
    label: "LinkedIn Activity (Manual Check Recommended)",
    detail: lp.linkedin
      ? `Check ${lp.name || "contact"}'s LinkedIn activity for engagement with wellbeing topics, ${BRAND} posts, or industry discussions. Profile: ${lp.linkedin}`
      : `No LinkedIn URL available. Consider searching manually to monitor engagement with wellbeing content and ${BRAND}.`
  });

  return signals;
}

// ── Alert email ──

async function handleSendAlert(res, body) {
  const to = Array.isArray(body.to) ? body.to.filter(Boolean) : String(body.to || "").split(",").map(s => s.trim()).filter(Boolean);
  const subject = String(body.subject || "GTM Intelligence Alert").trim();
  const text = String(body.text || body.message || "").trim();
  const from = process.env.ALERT_FROM_EMAIL;
  if (!to.length) return sendJson(res, 400, { error: "No alert recipients configured" });
  if (!text) return sendJson(res, 400, { error: "Alert message is empty" });
  if (!from || (!process.env.RESEND_API_KEY && !process.env.SENDGRID_API_KEY)) {
    return sendJson(res, 400, {
      error: "Email alerts are not configured",
      setup: "Set ALERT_FROM_EMAIL plus RESEND_API_KEY or SENDGRID_API_KEY in .env, then restart the dashboard."
    });
  }

  try {
    if (process.env.RESEND_API_KEY) {
      const vendorRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, subject, text })
      });
      const payload = await parseVendorResponse(vendorRes);
      if (!vendorRes.ok) return sendJson(res, vendorRes.status, payload);
      return sendJson(res, 200, { sent: true, provider: "resend", payload });
    }

    const vendorRes = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        personalizations: [{ to: to.map(email => ({ email })) }],
        from: { email: from },
        subject,
        content: [{ type: "text/plain", value: text }]
      })
    });
    const payload = await parseVendorResponse(vendorRes);
    if (!vendorRes.ok) return sendJson(res, vendorRes.status, payload);
    return sendJson(res, 200, { sent: true, provider: "sendgrid", payload });
  } catch (err) {
    return sendJson(res, 502, { error: "Cannot send alert email", detail: err.message });
  }
}

// ── Utilities ──

function loadEnv() {
  const p = path.join(__dirname, ".env");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i === -1) continue;
    const k = t.slice(0, i).trim();
    const v = t.slice(i + 1).trim();
    if (!process.env[k]) process.env[k] = v;
  }
}

function keyInfo(v) { return { configured: Boolean(v), masked: v ? `${v.slice(0, 4)}…${v.slice(-4)}` : "not set" }; }

async function parseVendorResponse(vendorRes) {
  const text = await vendorRes.text();
  try { return text ? JSON.parse(text) : {}; } catch { return { raw: text }; }
}

function publicUrls(req) {
  const portPart = `:${port}`;
  const urls = [`http://localhost${portPart}`];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const net of entries || []) {
      if (net.family === "IPv4" && !net.internal) urls.push(`http://${net.address}${portPart}`);
    }
  }
  return [...new Set(urls)];
}

function serveStatic(pathname, res) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const safePath = path.normalize(decodeURIComponent(requested)).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(root, safePath);
  if (!filePath.startsWith(root) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory())
    return sendText(res, 404, "Not found");
  const ext = path.extname(filePath);
  res.writeHead(200, { "Content-Type": contentTypes[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = "";
    req.on("data", c => { d += c; if (d.length > 50_000_000) { req.destroy(); reject(new Error("Body too large")); } });
    req.on("end", () => { try { resolve(d ? JSON.parse(d) : {}); } catch { reject(new Error("Invalid JSON")); } });
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, msg) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(msg);
}

// ═══════════════════════════════════════════════════════════
// Google OAuth & Analytics
// ═══════════════════════════════════════════════════════════

const googleTokenFile = path.join(dataDir, "google-tokens.json");

function loadGoogleTokens() {
  try { return JSON.parse(fs.readFileSync(googleTokenFile, "utf8")); }
  catch {
    if (process.env.GOOGLE_REFRESH_TOKEN) {
      const bootstrapped = { refresh_token: process.env.GOOGLE_REFRESH_TOKEN, obtained_at: 0 };
      saveGoogleTokens(bootstrapped);
      return bootstrapped;
    }
    return null;
  }
}

function saveGoogleTokens(tokens) {
  fs.writeFileSync(googleTokenFile, JSON.stringify(tokens), "utf8");
  if (tokens.refresh_token && tokens.refresh_token !== process.env.GOOGLE_REFRESH_TOKEN) {
    console.log("GOOGLE_REFRESH_TOKEN=" + tokens.refresh_token);
    console.log("^ Save this as a Cloud Run env var to persist across deploys");
  }
}

function getGoogleConfig() {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri: process.env.GOOGLE_REDIRECT_URI || "http://localhost:8080/api/google/callback"
  };
}

function handleGoogleAuth(res) {
  const g = getGoogleConfig();
  if (!g.clientId) return sendJson(res, 400, { error: "Google OAuth not configured" });
  const scopes = [
    "https://www.googleapis.com/auth/webmasters.readonly",
    "https://www.googleapis.com/auth/analytics.readonly"
  ];
  const authUrl = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: g.clientId,
    redirect_uri: g.redirectUri,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    prompt: "consent"
  }).toString();
  return sendJson(res, 200, { authUrl });
}

async function handleGoogleCallback(req, res, url) {
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  if (error || !code) {
    res.writeHead(302, { Location: "/?google=error" });
    return res.end();
  }
  const g = getGoogleConfig();
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: g.clientId,
        client_secret: g.clientSecret,
        redirect_uri: g.redirectUri,
        grant_type: "authorization_code"
      }).toString()
    });
    const tokens = await tokenRes.json();
    if (tokens.error) throw new Error(tokens.error_description || tokens.error);
    tokens.obtained_at = Date.now();
    saveGoogleTokens(tokens);
    res.writeHead(302, { Location: "/?google=connected" });
    return res.end();
  } catch (err) {
    res.writeHead(302, { Location: "/?google=error&detail=" + encodeURIComponent(err.message) });
    return res.end();
  }
}

async function getValidGoogleToken() {
  const tokens = loadGoogleTokens();
  if (!tokens) return null;
  if (Date.now() > tokens.obtained_at + (tokens.expires_in - 60) * 1000) {
    if (!tokens.refresh_token) return null;
    const g = getGoogleConfig();
    const refreshRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        refresh_token: tokens.refresh_token,
        client_id: g.clientId,
        client_secret: g.clientSecret,
        grant_type: "refresh_token"
      }).toString()
    });
    const newTokens = await refreshRes.json();
    if (newTokens.error) return null;
    newTokens.refresh_token = tokens.refresh_token;
    newTokens.obtained_at = Date.now();
    saveGoogleTokens(newTokens);
    return newTokens.access_token;
  }
  return tokens.access_token;
}

function handleGoogleStatus(res) {
  const g = getGoogleConfig();
  const tokens = loadGoogleTokens();
  return sendJson(res, 200, {
    configured: Boolean(g.clientId),
    connected: Boolean(tokens && tokens.access_token),
    hasRefreshToken: Boolean(tokens && tokens.refresh_token)
  });
}

async function handleSearchConsole(res, url) {
  const token = await getValidGoogleToken();
  if (!token) return sendJson(res, 401, { error: "Google not connected. Go to Settings to connect." });

  const siteUrl = url.searchParams.get("site") || (process.env.GSC_SITE || "sc-domain:example.com");
  const days = Number(url.searchParams.get("days")) || 28;
  const end = new Date();
  const start = new Date(end - days * 86400000);
  const startDate = start.toISOString().split("T")[0];
  const endDate = end.toISOString().split("T")[0];

  try {
    // Fetch overall performance
    const perfRes = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate, endDate, dimensions: ["date"], rowLimit: 500 })
    });
    const perf = await perfRes.json();

    // Top queries
    const queryRes = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate, endDate, dimensions: ["query"], rowLimit: 20 })
    });
    const queries = await queryRes.json();

    // Top pages
    const pageRes = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate, endDate, dimensions: ["page"], rowLimit: 20 })
    });
    const pages = await pageRes.json();

    return sendJson(res, 200, {
      period: { start: startDate, end: endDate, days },
      daily: (perf.rows || []).map(r => ({ date: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
      topQueries: (queries.rows || []).map(r => ({ query: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
      topPages: (pages.rows || []).map(r => ({ page: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }))
    });
  } catch (err) {
    return sendJson(res, 502, { error: "Search Console error", detail: err.message });
  }
}

async function handleGA4(res, url) {
  const token = await getValidGoogleToken();
  if (!token) return sendJson(res, 401, { error: "Google not connected. Go to Settings to connect." });

  const propertyId = url.searchParams.get("property") || process.env.GA4_PROPERTY_ID || "";
  if (!propertyId) return sendJson(res, 400, { error: "GA4 property ID not configured. Add GA4_PROPERTY_ID to settings." });

  const days = Number(url.searchParams.get("days")) || 28;
  const end = new Date();
  const start = new Date(end - days * 86400000);
  const startDate = start.toISOString().split("T")[0];
  const endDate = end.toISOString().split("T")[0];

  try {
    // Overall metrics
    const overviewRes = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        metrics: [
          { name: "sessions" }, { name: "totalUsers" }, { name: "newUsers" },
          { name: "screenPageViews" }, { name: "averageSessionDuration" },
          { name: "bounceRate" }, { name: "conversions" }
        ]
      })
    });
    const overview = await overviewRes.json();

    // Daily trend
    const dailyRes = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        dimensions: [{ name: "date" }],
        metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "screenPageViews" }],
        orderBys: [{ dimension: { dimensionName: "date" } }]
      })
    });
    const daily = await dailyRes.json();

    // Traffic by source/medium (UTM)
    const sourceRes = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        dimensions: [{ name: "sessionSourceMedium" }],
        metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "conversions" }],
        orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
        limit: 20
      })
    });
    const sources = await sourceRes.json();

    // Top pages
    const pagesRes = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        dimensions: [{ name: "pagePath" }],
        metrics: [{ name: "screenPageViews" }, { name: "totalUsers" }, { name: "averageSessionDuration" }],
        orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
        limit: 20
      })
    });
    const topPages = await pagesRes.json();

    // UTM campaigns
    const utmRes = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        dimensions: [{ name: "sessionCampaignName" }],
        metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "conversions" }, { name: "bounceRate" }],
        orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
        limit: 20
      })
    });
    const utmCampaigns = await utmRes.json();

    const parseRows = (report, dimKey) => (report.rows || []).map(r => {
      const obj = {};
      (report.dimensionHeaders || []).forEach((h, i) => obj[dimKey || h.name] = r.dimensionValues[i].value);
      (report.metricHeaders || []).forEach((h, i) => obj[h.name] = Number(r.metricValues[i].value));
      return obj;
    });

    const overviewMetrics = {};
    if (overview.rows && overview.rows[0]) {
      (overview.metricHeaders || []).forEach((h, i) => overviewMetrics[h.name] = Number(overview.rows[0].metricValues[i].value));
    }

    return sendJson(res, 200, {
      period: { start: startDate, end: endDate, days },
      overview: overviewMetrics,
      daily: parseRows(daily, "date"),
      sources: parseRows(sources, "source"),
      topPages: parseRows(topPages, "page"),
      utmCampaigns: parseRows(utmCampaigns, "campaign")
    });
  } catch (err) {
    return sendJson(res, 502, { error: "GA4 error", detail: err.message });
  }
}

async function handleAIVisibility(res, url) {
  const token = await getValidGoogleToken();
  if (!token) return sendJson(res, 401, { error: "Google not connected" });

  const siteUrl = url.searchParams.get("site") || (process.env.GSC_SITE || "sc-domain:example.com");
  const days = Number(url.searchParams.get("days")) || 28;
  const end = new Date();
  const start = new Date(end - days * 86400000);
  const startDate = start.toISOString().split("T")[0];
  const endDate = end.toISOString().split("T")[0];

  try {
    // Branded vs non-branded query split
    const queryRes = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate, endDate, dimensions: ["query"], rowLimit: 500 })
    });
    const queries = await queryRes.json();
    const rows = queries.rows || [];

    const branded = rows.filter(r => BRAND_RE.test(r.keys[0]));
    const nonBranded = rows.filter(r => !BRAND_RE.test(r.keys[0]));

    const brandedClicks = branded.reduce((s, r) => s + r.clicks, 0);
    const brandedImpr = branded.reduce((s, r) => s + r.impressions, 0);
    const nonBrandedClicks = nonBranded.reduce((s, r) => s + r.clicks, 0);
    const nonBrandedImpr = nonBranded.reduce((s, r) => s + r.impressions, 0);

    // AI-relevant queries (questions, "what is", "how to", etc.)
    const aiQueries = rows.filter(r => /^(what|how|why|when|where|which|who|is |are |can |does |do |should|best|top|compare|vs |versus)/i.test(r.keys[0].trim()));

    // Content structure analysis — fetch top pages and check for structured data signals
    const pageRes = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate, endDate, dimensions: ["page"], rowLimit: 50 })
    });
    const pages = await pageRes.json();
    const topPages = (pages.rows || []).map(r => ({
      page: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position
    }));

    // Pages in top 3 (featured snippet territory)
    const featuredSnippetCandidates = (pages.rows || []).filter(r => r.position <= 3);
    // Pages on page 1
    const page1 = (pages.rows || []).filter(r => r.position <= 10);
    // Pages losing visibility (position > 20 but have impressions)
    const lowVisibility = (pages.rows || []).filter(r => r.position > 20 && r.impressions > 5);

    // Question-based queries that AI engines love
    const questionQueries = aiQueries.map(r => ({
      query: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position
    })).sort((a, b) => b.impressions - a.impressions).slice(0, 20);

    // AI readiness score (0-100)
    const totalPages = topPages.length || 1;
    const pctPage1 = page1.length / totalPages;
    const pctFeatured = featuredSnippetCandidates.length / totalPages;
    const questionCoverage = Math.min(1, aiQueries.length / 20);
    const nonBrandedShare = nonBrandedImpr ? nonBrandedClicks / nonBrandedImpr : 0;
    const aiReadinessScore = Math.round(
      (pctPage1 * 30) + (pctFeatured * 25) + (questionCoverage * 25) + (nonBrandedShare * 20 * 100)
    );

    return sendJson(res, 200, {
      period: { start: startDate, end: endDate, days },
      branded: { clicks: brandedClicks, impressions: brandedImpr, queries: branded.length },
      nonBranded: { clicks: nonBrandedClicks, impressions: nonBrandedImpr, queries: nonBranded.length },
      aiReadinessScore: Math.min(100, aiReadinessScore),
      questionQueries,
      featuredSnippetCandidates: featuredSnippetCandidates.length,
      page1Count: page1.length,
      totalIndexedPages: topPages.length,
      lowVisibilityPages: lowVisibility.map(r => ({ page: r.keys[0], position: r.position.toFixed(1), impressions: r.impressions })),
      topPages: topPages.slice(0, 10)
    });
  } catch (err) {
    return sendJson(res, 502, { error: "AI visibility error", detail: err.message });
  }
}

function handleClarityDashboard(res) {
  const filePath = path.join(__dirname, "data", "clarity-cache.json");
  try {
    if (!fs.existsSync(filePath)) return sendJson(res, 200, { error: "No Clarity data yet. Run a sync from Claude Code to populate." });
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return sendJson(res, 200, data);
  } catch (err) {
    return sendJson(res, 500, { error: "Failed to read Clarity data", detail: err.message });
  }
}

// ═══════════════════════════════════════════════════════════
// Zoho CRM OAuth & Live Sync
// ═══════════════════════════════════════════════════════════

const zohoTokenFile = path.join(dataDir, "zoho-tokens.json");

function loadZohoTokens() {
  try { return JSON.parse(fs.readFileSync(zohoTokenFile, "utf8")); }
  catch {
    if (process.env.ZOHO_REFRESH_TOKEN) {
      const bootstrapped = { refresh_token: process.env.ZOHO_REFRESH_TOKEN, obtained_at: 0 };
      saveZohoTokens(bootstrapped);
      return bootstrapped;
    }
    return null;
  }
}

function saveZohoTokens(tokens) {
  fs.writeFileSync(zohoTokenFile, JSON.stringify(tokens), "utf8");
  if (tokens.refresh_token && tokens.refresh_token !== process.env.ZOHO_REFRESH_TOKEN) {
    console.log("ZOHO_REFRESH_TOKEN=" + tokens.refresh_token);
    console.log("^ Save this as a Cloud Run env var to persist across deploys");
  }
}

// ── Buffer API (LinkedIn Analytics via Buffer) ──

async function bufferGraphQL(query, variables) {
  const token = process.env.BUFFER_API_KEY;
  if (!token) throw new Error("BUFFER_API_KEY not configured");
  const r = await fetch("https://api.buffer.com", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ query, variables })
  });
  const data = await r.json();
  if (data.errors) throw new Error(data.errors.map(e => e.message).join("; "));
  return data.data;
}

async function handleBufferChannels(res) {
  try {
    const acct = await bufferGraphQL(`query { account { organizations { id name } } }`);
    const orgs = acct.account?.organizations || [];
    const channels = [];
    for (const org of orgs) {
      const chData = await bufferGraphQL(`query { channels(input: { organizationId: "${org.id}" }) { id name service } }`);
      for (const ch of (chData.channels || [])) {
        channels.push({ ...ch, organizationId: org.id });
      }
    }
    return sendJson(res, 200, { channels, orgs });
  } catch (err) {
    return sendJson(res, 502, { error: err.message });
  }
}

async function handleBufferPosts(res, url) {
  try {
    const channelId = url.searchParams.get("channelId");
    const orgId = url.searchParams.get("organizationId");
    const first = Number(url.searchParams.get("first") || 25);
    const after = url.searchParams.get("after") || null;
    if (!orgId) return sendJson(res, 400, { error: "organizationId required" });

    const channelFilter = channelId ? `channelIds: ["${channelId}"],` : "";
    const afterParam = after ? `, after: "${after}"` : "";
    const data = await bufferGraphQL(`query { posts(first: ${first}${afterParam}, input: { organizationId: "${orgId}", filter: { ${channelFilter} status: [sent] } }) { edges { node { id text status sentAt channel { id name service } metrics { type name value unit } metricsUpdatedAt } cursor } pageInfo { hasNextPage endCursor } totalCount } }`);
    const posts = (data.posts?.edges || []).map(e => ({ ...e.node, publishedAt: e.node.sentAt, cursor: e.cursor }));
    return sendJson(res, 200, { posts, pageInfo: data.posts?.pageInfo, totalCount: data.posts?.totalCount });
  } catch (err) {
    return sendJson(res, 502, { error: err.message });
  }
}

async function handleBufferMetrics(res, url) {
  try {
    const orgId = url.searchParams.get("organizationId");
    const channelId = url.searchParams.get("channelId");
    if (!orgId) return sendJson(res, 400, { error: "organizationId required" });

    const now = new Date();
    const start30 = new Date(now - 30 * 86400000).toISOString();
    const start90 = new Date(now - 90 * 86400000).toISOString();
    const end = now.toISOString();
    const channelFilter = channelId ? `, channelIds: ["${channelId}"]` : "";

    const data = await bufferGraphQL(`query {
      last30: aggregatedPostMetrics(input: { organizationId: "${orgId}", startDateTime: "${start30}", endDateTime: "${end}"${channelFilter} }) { metrics { type value unit } metricsUpdatedAt }
      last90: aggregatedPostMetrics(input: { organizationId: "${orgId}", startDateTime: "${start90}", endDateTime: "${end}"${channelFilter} }) { metrics { type value unit } metricsUpdatedAt }
    }`);
    return sendJson(res, 200, { last30: data.last30, last90: data.last90 });
  } catch (err) {
    return sendJson(res, 502, { error: err.message });
  }
}

function getZohoConfig() {
  return {
    clientId: process.env.ZOHO_CLIENT_ID,
    clientSecret: process.env.ZOHO_CLIENT_SECRET,
    redirectUri: process.env.ZOHO_REDIRECT_URI || "http://localhost:8080/api/zoho/callback",
    apiDomain: process.env.ZOHO_API_DOMAIN || "https://www.zohoapis.com",
    accountsDomain: process.env.ZOHO_ACCOUNTS_DOMAIN || "https://accounts.zoho.com"
  };
}

function handleZohoAuth(res) {
  const z = getZohoConfig();
  if (!z.clientId) return sendJson(res, 400, { error: "Zoho OAuth not configured. Set ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET in .env" });
  const scopes = "ZohoCRM.modules.ALL,ZohoCRM.settings.ALL,ZohoCRM.org.READ,ZohoCRM.coql.READ";
  const authUrl = `${z.accountsDomain}/oauth/v2/auth?` + new URLSearchParams({
    client_id: z.clientId,
    redirect_uri: z.redirectUri,
    response_type: "code",
    scope: scopes,
    access_type: "offline",
    prompt: "consent"
  }).toString();
  return sendJson(res, 200, { authUrl });
}

async function handleZohoCallback(req, res, url) {
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  if (error || !code) {
    res.writeHead(302, { Location: "/?zoho=error" });
    return res.end();
  }
  const z = getZohoConfig();
  try {
    const tokenRes = await fetch(`${z.accountsDomain}/oauth/v2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: z.clientId,
        client_secret: z.clientSecret,
        redirect_uri: z.redirectUri,
        grant_type: "authorization_code"
      }).toString()
    });
    const tokens = await tokenRes.json();
    if (tokens.error) throw new Error(tokens.error);
    tokens.obtained_at = Date.now();
    saveZohoTokens(tokens);
    res.writeHead(302, { Location: "/?zoho=connected" });
    return res.end();
  } catch (err) {
    res.writeHead(302, { Location: "/?zoho=error&detail=" + encodeURIComponent(err.message) });
    return res.end();
  }
}

async function getValidZohoToken() {
  const tokens = loadZohoTokens();
  if (!tokens || !tokens.refresh_token) return null;
  if (!tokens.access_token || Date.now() > (tokens.obtained_at || 0) + ((tokens.expires_in || 3600) - 120) * 1000) {
    const z = getZohoConfig();
    try {
      const refreshRes = await fetch(`${z.accountsDomain}/oauth/v2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          refresh_token: tokens.refresh_token,
          client_id: z.clientId,
          client_secret: z.clientSecret,
          grant_type: "refresh_token"
        }).toString()
      });
      const newTokens = await refreshRes.json();
      if (newTokens.error) { console.error("Zoho token refresh failed:", newTokens.error); return null; }
      newTokens.refresh_token = tokens.refresh_token;
      newTokens.obtained_at = Date.now();
      saveZohoTokens(newTokens);
      return newTokens.access_token;
    } catch (err) { console.error("Zoho token refresh error:", err.message); return null; }
  }
  return tokens.access_token;
}

function handleZohoStatus(res) {
  const z = getZohoConfig();
  const tokens = loadZohoTokens();
  return sendJson(res, 200, {
    configured: Boolean(z.clientId),
    connected: Boolean(tokens && tokens.refresh_token),
    hasRefreshToken: Boolean(tokens && tokens.refresh_token),
    bootstrapped: Boolean(!z.clientId && process.env.ZOHO_REFRESH_TOKEN)
  });
}

async function zohoCoqlQuery(token, query, apiDomain) {
  console.log("COQL query:", query.substring(0, 120));
  const res = await fetch(`${apiDomain}/crm/v6/coql`, {
    method: "POST",
    headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ select_query: query })
  });
  const data = await res.json();
  if (data.code === "INVALID_TOKEN" || data.code === "AUTHENTICATION_FAILURE") throw new Error("ZOHO_AUTH_EXPIRED");
  if (data.code || data.status === "error") console.error("COQL error:", JSON.stringify(data).substring(0, 300));
  console.log("COQL result: records=", (data.data || []).length, "info=", JSON.stringify(data.info || {}).substring(0, 100));
  return data;
}

async function zohoGetRecords(token, module, params, apiDomain) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${apiDomain}/crm/v6/${module}?${qs}`, {
    headers: { Authorization: `Zoho-oauthtoken ${token}` }
  });
  return res.json();
}

async function handleZohoSync(res) {
  const token = await getValidZohoToken();
  console.log("Zoho token:", token ? ("valid, " + token.substring(0, 10) + "...") : "NULL");
  if (!token) {
    const filePath = path.join(dataDir, "zoho-sync.json");
    try {
      if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
        data._source = "cache";
        return sendJson(res, 200, data);
      }
    } catch {}
    return sendJson(res, 200, { error: "Zoho not connected. Go to Settings to connect, or set ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, and ZOHO_REFRESH_TOKEN in .env" });
  }

  const z = getZohoConfig();
  try {
    const allLeads = [];
    const allDeals = [];
    const stageSet = new Set();
    const pipelineSet = new Set();

    // Fetch deals via COQL (up to 200 per query, max 10 pages = 2000)
    let dealOffset = 0;
    for (let page = 0; page < 10; page++) {
      const query = `select Deal_Name, Stage, Pipeline, Amount, Closing_Date, Contact_Name, Account_Name, Owner, Modified_Time from Deals where Stage is not null order by Modified_Time desc limit 200 offset ${dealOffset}`;
      const dealData = await zohoCoqlQuery(token, query, z.apiDomain);
      const deals = dealData.data || [];
      allDeals.push(...deals);
      if (deals.length < 200) break;
      dealOffset += 200;
    }

    for (const d of allDeals) {
      if (d.Stage) stageSet.add(d.Stage);
      if (d.Pipeline) pipelineSet.add(d.Pipeline);
    }

    // Fetch leads via COQL (max 10 pages = 2000)
    let leadOffset = 0;
    for (let page = 0; page < 10; page++) {
      const query = `select First_Name, Last_Name, Email, Company, Designation, Phone, Lead_Status, Lead_Source, Owner, Modified_Time from Leads where Lead_Status is not null order by Modified_Time desc limit 200 offset ${leadOffset}`;
      const leadData = await zohoCoqlQuery(token, query, z.apiDomain);
      const leads = leadData.data || [];
      allLeads.push(...leads);
      if (leads.length < 200) break;
      leadOffset += 200;
    }

    // Build contact-to-deal mapping (contact id → deals)
    const contactDealMap = {};
    for (const d of allDeals) {
      if (d.Contact_Name?.id) {
        if (!contactDealMap[d.Contact_Name.id]) contactDealMap[d.Contact_Name.id] = [];
        contactDealMap[d.Contact_Name.id].push(d);
      }
    }

    // Fetch contacts linked to deals (by their IDs) to get email/phone
    const allContacts = [];
    const dealContactIds = Object.keys(contactDealMap);
    for (let i = 0; i < dealContactIds.length; i += 100) {
      const batch = dealContactIds.slice(i, i + 100);
      const idList = batch.map(id => `'${id}'`).join(",");
      const query = `select First_Name, Last_Name, Email, Phone, Title, Department, Mailing_City, Mailing_Country, Account_Name, Owner, Modified_Time from Contacts where id in (${idList}) limit 200 offset 0`;
      try {
        const contactData = await zohoCoqlQuery(token, query, z.apiDomain);
        allContacts.push(...(contactData.data || []));
      } catch (e) {
        console.log("Contact batch fetch error:", e.message);
      }
    }

    // Also fetch any remaining contacts not linked to deals (general contacts)
    let contactOffset = 0;
    const fetchedContactIds = new Set(allContacts.map(c => c.id));
    for (let page = 0; page < 10; page++) {
      const query = `select First_Name, Last_Name, Email, Phone, Title, Department, Mailing_City, Mailing_Country, Account_Name, Owner, Modified_Time from Contacts where Email is not null order by Modified_Time desc limit 200 offset ${contactOffset}`;
      try {
        const contactData = await zohoCoqlQuery(token, query, z.apiDomain);
        const contacts = (contactData.data || []).filter(c => !fetchedContactIds.has(c.id));
        for (const c of contacts) fetchedContactIds.add(c.id);
        allContacts.push(...contacts);
        if ((contactData.data || []).length < 200) break;
        contactOffset += 200;
      } catch (e) {
        console.log("Contact page fetch error:", e.message);
        break;
      }
    }

    // Build stage mapping
    const stages = [...stageSet];
    const stageMap = {};
    const SALES_COL_MAP = {
      "Positive Response": "Appointment Booked",
      "Appointment Booked": "Appointment Booked",
      "Followup 1 Pending": "Follow up 1 pending",
      "Followup 2 pending": "Follow up 2 pending",
      "Followup 3 pending": "Follow up 3 pending",
      "Legal Negotiation": "In legal negotiation",
      "Deal Won": "Deal Won",
      "Onboarded": "Deal Won",
      "Free Pilot": "Free Pilot",
      "Archive": "Deal lost - Archive",
      "Rejected/Not Interested Now": "Deal lost - Archive"
    };
    for (const s of stages) {
      stageMap[s] = SALES_COL_MAP[s] || "Appointment Booked";
    }

    console.log(`Zoho sync: ${allDeals.length} deals, ${allLeads.length} leads, ${allContacts.length} contacts, ${dealContactIds.length} deal-linked contacts`);

    const result = {
      leads: allLeads,
      deals: allDeals,
      contacts: allContacts,
      contactDealMap,
      stages,
      pipelines: [...pipelineSet],
      stageMap,
      lastSynced: new Date().toISOString(),
      _source: "live",
      counts: { deals: allDeals.length, leads: allLeads.length, contacts: allContacts.length }
    };

    // Cache the result
    fs.writeFileSync(path.join(dataDir, "zoho-sync.json"), JSON.stringify(result, null, 2), "utf8");

    return sendJson(res, 200, result);
  } catch (err) {
    if (err.message === "ZOHO_AUTH_EXPIRED") {
      return sendJson(res, 401, { error: "Zoho authentication expired. Please reconnect from Settings." });
    }
    return sendJson(res, 502, { error: "Zoho CRM sync failed", detail: err.message });
  }
}

async function handleZohoPushReply(res, body) {
  try {
    const token = await getValidZohoToken();
    if (!token) return sendJson(res, 400, { error: "Zoho not connected" });

    const z = getZohoConfig();
    const { email, firstName, lastName, company, title, phone, linkedin, segment, campaign, notes } = body;
    if (!email) return sendJson(res, 400, { error: "email is required" });

    const pipelineMap = {
      veterans: "NGO/NPO Pipeline",
      coaches: "Partnership Pipeline",
      corporate: "Corporate Pipeline",
      investor: "Investors Pipeline",
      partner: "Partnership Pipeline"
    };
    const pipeline = pipelineMap[segment] || "Corporate Pipeline";

    // Create Contact
    const contactPayload = {
      data: [{
        Email: email,
        First_Name: firstName || "",
        Last_Name: lastName || email.split("@")[0],
        Title: title || "",
        Phone: phone || "",
        Company: company || "",
        Description: notes || "",
        Lead_Source: "Lemlist Campaign"
      }],
      trigger: ["workflow"]
    };

    const contactRes = await fetch(`${z.apiDomain}/crm/v6/Contacts`, {
      method: "POST",
      headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(contactPayload)
    });
    const contactData = await contactRes.json();
    const contactId = contactData.data?.[0]?.details?.id;

    if (!contactId && contactData.data?.[0]?.code === "DUPLICATE_DATA") {
      const existingId = contactData.data?.[0]?.details?.id || contactData.data?.[0]?.details?.existing_record?.id;
      if (existingId) {
        return await createDealForContact(res, token, z, existingId, { email, firstName, lastName, company, title, segment, pipeline, campaign, notes });
      }
      return sendJson(res, 200, { status: "duplicate", message: "Contact already exists in Zoho", data: contactData });
    }

    if (!contactId) {
      console.error("[Zoho Push] Contact creation failed:", JSON.stringify(contactData));
      return sendJson(res, 200, { status: "error", message: "Failed to create contact", data: contactData });
    }

    return await createDealForContact(res, token, z, contactId, { email, firstName, lastName, company, title, segment, pipeline, campaign, notes });
  } catch (err) {
    console.error("[Zoho Push Reply] Error:", err.message);
    return sendJson(res, 500, { error: err.message });
  }
}

async function createDealForContact(res, token, z, contactId, info) {
  const { email, firstName, lastName, company, title, segment, pipeline, campaign, notes } = info;
  const dealName = `${firstName || ""} ${lastName || ""} - ${company || "New Deal"}`.trim();

  const dealPayload = {
    data: [{
      Deal_Name: dealName,
      Stage: "Positive Response",
      Pipeline: pipeline,
      Contact_Name: { id: contactId },
      Description: `Segment: ${segment || "unknown"}\nCampaign: ${campaign || "N/A"}\n\nEngagement Summary:\n${notes || "Replied to outreach"}`,
      Closing_Date: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
    }],
    trigger: ["workflow"]
  };

  const dealRes = await fetch(`${z.apiDomain}/crm/v6/Deals`, {
    method: "POST",
    headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(dealPayload)
  });
  const dealData = await dealRes.json();
  const dealId = dealData.data?.[0]?.details?.id;

  if (contactId) {
    const notePayload = {
      data: [{
        Note_Title: `Auto-pushed from Lemlist - ${campaign || "Campaign Reply"}`,
        Note_Content: `Lead replied to outreach campaign.\n\nTitle: ${title || "N/A"}\nCompany: ${company || "N/A"}\nSegment: ${segment || "unknown"}\nPipeline: ${pipeline}\n\nEngagement:\n${notes || "Reply detected"}`
      }]
    };
    try {
      await fetch(`${z.apiDomain}/crm/v6/Contacts/${contactId}/Notes`, {
        method: "POST",
        headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(notePayload)
      });
    } catch (e) {
      console.error("[Zoho Push] Note creation failed:", e.message);
    }
  }

  console.log(`[Zoho Push] Contact: ${contactId}, Deal: ${dealId}, Pipeline: ${pipeline}`);
  return sendJson(res, 200, { status: "ok", contactId, dealId, pipeline, segment });
}

function handleZohoOutbox(res, body) {
  const filePath = path.join(dataDir, "zoho-outbox.json");
  try {
    let outbox = [];
    if (fs.existsSync(filePath)) outbox = JSON.parse(fs.readFileSync(filePath, "utf8"));
    outbox.push({ ...body, timestamp: new Date().toISOString() });
    fs.writeFileSync(filePath, JSON.stringify(outbox, null, 2), "utf8");
    return sendJson(res, 200, { queued: true, pending: outbox.length });
  } catch (err) {
    return sendJson(res, 500, { error: "Failed to queue Zoho update", detail: err.message });
  }
}

function handleZohoOutboxGet(res) {
  const filePath = path.join(dataDir, "zoho-outbox.json");
  try {
    if (!fs.existsSync(filePath)) return sendJson(res, 200, { outbox: [], count: 0 });
    const outbox = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return sendJson(res, 200, { outbox, count: outbox.length });
  } catch (err) {
    return sendJson(res, 500, { error: "Failed to read outbox", detail: err.message });
  }
}

async function handleFormBackfill(res) {
  try {
    const token = await getValidZohoToken();
    if (!token) return sendJson(res, 200, { status: "skipped", reason: "Zoho not connected — using store-based backfill only", backfilled: 0 });

    const z = getZohoConfig();
    const query = `select Email, First_Name, Last_Name, Lead_Source, Modified_Time from Leads where Lead_Source like '%Form%' or Lead_Source like '%Web%' or Lead_Source like '%form%' limit 200 offset 0`;
    const result = await zohoCoqlQuery(token, query, z.apiDomain);
    const formLeads = result.data || [];

    const filePath = path.join(dataDir, "form-submissions.json");
    let submissions = [];
    try { submissions = JSON.parse(fs.readFileSync(filePath, "utf8")); } catch {}
    const existingEmails = new Set(submissions.map(s => s.email));

    let backfilled = 0;
    for (const lead of formLeads) {
      const email = (lead.Email || "").toLowerCase().trim();
      if (!email || existingEmails.has(email)) continue;
      submissions.push({
        email,
        formName: lead.Lead_Source || "Zoho Web Form",
        name: [lead.First_Name, lead.Last_Name].filter(Boolean).join(" "),
        phone: "",
        company: "",
        submittedAt: lead.Modified_Time || new Date().toISOString(),
        rawFields: { source: "zoho-crm-backfill", Lead_Source: lead.Lead_Source }
      });
      backfilled++;
    }

    if (backfilled > 0) {
      fs.writeFileSync(filePath, JSON.stringify(submissions, null, 2));
    }
    console.log(`[Form Backfill] Found ${formLeads.length} Zoho leads with form source, backfilled ${backfilled} new`);
    return sendJson(res, 200, { status: "ok", found: formLeads.length, backfilled });
  } catch (err) {
    console.error("[Form Backfill] Error:", err.message);
    return sendJson(res, 500, { error: err.message });
  }
}

function handleFormSubmissions(res) {
  const filePath = path.join(dataDir, "form-submissions.json");
  try {
    if (!fs.existsSync(filePath)) return sendJson(res, 200, { submissions: [], count: 0 });
    const submissions = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return sendJson(res, 200, { submissions, count: submissions.length });
  } catch (err) {
    return sendJson(res, 500, { error: "Failed to read submissions", detail: err.message });
  }
}

// ── Zoho Forms Webhook ──

function handleZohoFormWebhook(res, body) {
  try {
    const data = typeof body === "string" ? JSON.parse(body) : body;
    const email = (data.Email || data.email || data.Email_Address || data.email_address || "").toLowerCase().trim();
    const formName = data.Form_Name || data.formName || data.form_name || "Unknown Form";
    const name = data.Name || data.name || data.First_Name || data.first_name || "";
    const phone = data.Phone || data.phone || data.Phone_Number || "";
    const company = data.Company || data.company || data.Organization || "";

    if (!email) {
      console.log("[Zoho Forms Webhook] No email found in submission:", JSON.stringify(data).substring(0, 200));
      return sendJson(res, 200, { status: "skipped", reason: "no email" });
    }

    const submission = {
      email,
      formName,
      name,
      phone,
      company,
      submittedAt: new Date().toISOString(),
      rawFields: data
    };

    const filePath = path.join(dataDir, "form-submissions.json");
    let submissions = [];
    try { submissions = JSON.parse(fs.readFileSync(filePath, "utf8")); } catch {}
    submissions.push(submission);
    if (submissions.length > 5000) submissions = submissions.slice(-5000);
    fs.writeFileSync(filePath, JSON.stringify(submissions, null, 2));

    // Update store: mark lead as form-submitted
    const storePath = path.join(dataDir, "store.json");
    try {
      const store = JSON.parse(fs.readFileSync(storePath, "utf8"));
      const leadId = Object.keys(store).find(k => {
        const s = store[k];
        return s && s._email && s._email.toLowerCase() === email;
      });
      if (leadId) {
        if (!store[leadId]._formSubmissions) store[leadId]._formSubmissions = [];
        store[leadId]._formSubmissions.push({ formName, submittedAt: submission.submittedAt });
        fs.writeFileSync(storePath, JSON.stringify(store, null, 2));
        console.log(`[Zoho Forms] Matched ${email} to lead ${leadId}, form: ${formName}`);
      } else {
        console.log(`[Zoho Forms] No lead match for ${email}, stored for later matching`);
      }
    } catch (err) {
      console.log(`[Zoho Forms] Store update failed: ${err.message}`);
    }

    console.log(`[Zoho Forms Webhook] Received: ${email} - ${formName}`);
    return sendJson(res, 200, { status: "ok", email, formName });
  } catch (err) {
    console.error("[Zoho Forms Webhook] Error:", err.message);
    return sendJson(res, 200, { status: "error", detail: err.message });
  }
}
