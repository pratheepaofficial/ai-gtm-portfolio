/* ─────────────────────────────────────────────────────────────
   GTM Intelligence Hub — app.js
   Complete SPA: Dashboard · Campaigns · Contacts · Pipeline ·
   Insights · Activity · Reports · Settings
   ───────────────────────────────────────────────────────────── */

"use strict";

// ── State ──
const S = {
  page: "dashboard",
  campaigns: [],
  leads: [],
  counts: {},
  syncing: false,
  lastSync: null,
  store: {},
  filters: { search: "", priority: [], campaign: [], track: [], stage: [], title: [], companySize: [], owner: [], scoreMin: "", scoreMax: "", pipelineType: [], source: [], zohoStage: [], salesColumn: [] },
  advFilters: [],
  advFilterOpen: false,
  sort: { key: "score", dir: "desc" },
  reportRange: null,
  contactPage: 1,
  contactPageSize: 50,
  pipelineDrag: null,
  user: null
};

const PAGES = [
  { id: "dashboard",  icon: "📊", label: "Dashboard" },
  { id: "campaigns",  icon: "📢", label: "Campaigns" },
  { id: "contacts",   icon: "👤", label: "Contacts" },
  { id: "pipeline",   icon: "🔀", label: "Priority Leads" },
  { id: "clicks",     icon: "🖱️", label: "Click Tracker" },
  { id: "sales",      icon: "💼", label: "Sales Dashboard" },
  { id: "abm",        icon: "🎯", label: "ABM Target List" },
  { id: "website",    icon: "🌐", label: "Website" },
  { id: "linkedin",   icon: "💼", label: "LinkedIn" },
  { id: "insights",   icon: "💡", label: "Insights" },
  { id: "reports",    icon: "📈", label: "Reports" },
  { id: "settings",   icon: "⚙", label: "Settings" }
];

const STAGES = ["New", "Aware", "Engaged", "Qualified", "Prospect", "Appointment", "Won", "Lost", "DNC"];
const SALES_COLUMNS = ["Appointment Booked", "Follow up 1 pending", "Follow up 2 pending", "Follow up 3 pending", "In legal negotiation", "Deal Won", "Deal lost - Archive", "Free Pilot"];
const PRIORITIES = ["High", "Medium", "Low", "None", "DNC"];
const TRACKS = ["Commercial", "Partner", "Mission"];
const CALL_OUTCOMES = ["VM Sent", "Interested", "Not Interested", "Contact in Future", "Not Connected", "Follow up Later", "Email Follow up Sent"];
const PIPELINE_TYPES = ["Corporate Sales", "Partnership", "Ambassador", "Institutional", "NGO/NPO/Veterans", "Investor", "Advisor", "Payroll Partner", "CEO Masterminds"];
const OWNER_COLORS = {
  "alex": { bg: "#e8f5e9", border: "#34C38F", label: "green" },
  "sam":      { bg: "#f3e5f5", border: "#9C27B0", label: "purple" },
  "priya":    { bg: "#fff3e0", border: "#F2994A", label: "orange" },
  "jordan":   { bg: "#e3f2fd", border: "#4C8DFF", label: "blue" },
  "chris":    { bg: "#e3f2fd", border: "#4C8DFF", label: "blue" },
};
const SALES_TAGS = [
  { id: "assigned", label: "Assigned", color: "#4C8DFF" },
  { id: "followed-up", label: "Followed up recently", color: "#34C38F" },
  { id: "follow-up-pending", label: "Follow up pending", color: "#F2C94C" },
  { id: "linkedin", label: "LinkedIn follow up", color: "#F2994A" },
  { id: "call-pending", label: "Call pending", color: "#9C27B0" },
  { id: "event-invite", label: "Event invite sent", color: "#4C8DFF" },
  { id: "case-study-shared", label: "Case study shared", color: "#34C38F" },
  { id: "positive", label: "Positive response", color: "#34C38F" },
  { id: "cold", label: "Gone cold", color: "#999" },
];
function getOwnerColor(owner) {
  const key = (owner || "").split("@")[0].toLowerCase();
  return OWNER_COLORS[key] || { bg: "#f5f5f5", border: "#999", label: "gray" };
}
function getTagDots(tags) {
  if (!tags || !tags.length) return "";
  const allTags = getSalesTags();
  return tags.map(t => {
    const tag = allTags.find(st => st.id === t);
    return tag ? `<span title="${esc(tag.label)}" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${tag.color}"></span>` : "";
  }).join("");
}
function getTagBadges(tags) {
  if (!tags || !tags.length) return "";
  const allTags = getSalesTags();
  return tags.map(t => {
    const tag = allTags.find(st => st.id === t);
    return tag ? `<span style="display:inline-block;font-size:9px;padding:1px 6px;border-radius:8px;background:${tag.color};color:#fff;margin:1px 2px">${esc(tag.label)}</span>` : "";
  }).join("");
}


// ── Init ──
document.addEventListener("DOMContentLoaded", async () => {
  try {
    const authRes = await fetch("/api/auth/me");
    if (!authRes.ok) { window.location.href = "/login.html"; return; }
    S.user = await authRes.json();
  } catch { window.location.href = "/login.html"; return; }
  renderNav();
  renderUserFooter();
  wireShell();
  navigate("dashboard");
  const hasCached = await loadSyncCache();
  if (hasCached) {
    navigate("dashboard");
  } else {
    await loadStore();
    navigate("dashboard");
  }
  loadManualContacts();
  loadFormSubmissions();
  sync();
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("google") === "connected") { toast("Google account connected successfully!", "success"); navigate("website"); history.replaceState({}, "", "/"); }
  else if (urlParams.get("google") === "error") { toast("Google connection failed: " + (urlParams.get("detail") || "Unknown error"), "danger"); history.replaceState({}, "", "/"); }
});

function loadManualContacts() {
  try {
    const manual = JSON.parse(localStorage.getItem("pie_manual_contacts") || "[]");
    for (const mc of manual) {
      if (!S.leads.find(l => l.id === mc.id || l.email === mc.email)) {
        S.leads.push(mc);
      }
    }
  } catch {}
}

async function loadFormSubmissions() {
  try {
    const res = await fetch("/api/form-submissions");
    if (!res.ok) return;
    const { submissions } = await res.json();
    if (!submissions || !submissions.length) return;
    for (const sub of submissions) {
      const email = (sub.email || "").toLowerCase();
      if (!email) continue;
      const lead = S.leads.find(l => (l.email || "").toLowerCase() === email);
      if (lead) {
        const sd = S.store[lead.id] || {};
        S.store[lead.id] = sd;
        if (!sd._formSubmissions) sd._formSubmissions = [];
        const already = sd._formSubmissions.some(f => f.submittedAt === sub.submittedAt && f.formName === sub.formName);
        if (!already) sd._formSubmissions.push({ formName: sub.formName, submittedAt: sub.submittedAt });
      }
    }
  } catch {}
}

// ── Navigation ──
function renderNav() {
  const nav = document.getElementById("mainNav");
  const pages = S.user && S.user.role === "admin" ? [...PAGES, { id: "users", icon: "👥", label: "Users" }] : PAGES;
  nav.innerHTML = pages.map(p =>
    `<button class="nav-btn${p.id === S.page ? " active" : ""}" data-page="${p.id}">
      <span class="nav-icon">${p.icon}</span><span class="nav-label">${p.label}</span>
     </button>`
  ).join("");
  nav.addEventListener("click", e => {
    const btn = e.target.closest("[data-page]");
    if (btn) navigate(btn.dataset.page);
  });
}

function navigate(page) {
  S.page = page;
  S.contactPage = 1;
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.page === page));
  const allPages = S.user && S.user.role === "admin" ? [...PAGES, { id: "users", icon: "👥", label: "Users" }] : PAGES;
  const meta = allPages.find(p => p.id === page) || PAGES[0];
  document.getElementById("pageTitle").textContent = meta.label;
  document.getElementById("toolbarCrumb").textContent = "GTM Intelligence";
  renderPage();
}

function renderPage() {
  const v = document.getElementById("viewRoot");
  const fn = { dashboard: pgDashboard, campaigns: pgCampaigns, contacts: pgContacts, pipeline: pgPipeline, clicks: pgClicks, sales: pgSales, abm: pgAbm, website: pgWebsite, linkedin: pgLinkedin, insights: pgInsights, reports: pgReports, settings: pgSettings, users: renderUsersPage }[S.page];
  v.innerHTML = "";
  if (fn) fn(v);
}

// ── Shell wiring ──
function wireShell() {
  document.getElementById("sidebarToggle").addEventListener("click", () => document.getElementById("sidebar").classList.toggle("collapsed"));
  document.getElementById("drawerClose").addEventListener("click", closeDrawer);
  document.getElementById("modalClose").addEventListener("click", closeModal);
  document.getElementById("overlay").addEventListener("click", () => { closeDrawer(); closeModal(); });
  document.getElementById("globalSearch").addEventListener("input", e => {
    S.filters.search = e.target.value.toLowerCase();
    if (S.page === "contacts") renderPage();
  });
  document.getElementById("btnQuickAction").addEventListener("click", () => openModal("Log Action", logActionForm()));
}

function openDrawer(title, html) {
  document.getElementById("drawerName").textContent = title;
  document.getElementById("drawerBody").innerHTML = typeof html === "string" ? html : "";
  if (typeof html !== "string" && html) { document.getElementById("drawerBody").innerHTML = ""; document.getElementById("drawerBody").appendChild(html); }
  document.getElementById("leadDrawer").classList.add("open");
  document.getElementById("overlay").classList.add("open");
}

function closeDrawer() {
  document.getElementById("leadDrawer").classList.remove("open");
  document.getElementById("overlay").classList.remove("open");
}

function openModal(title, html) {
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalBody").innerHTML = typeof html === "string" ? html : "";
  if (typeof html !== "string" && html) { document.getElementById("modalBody").innerHTML = ""; document.getElementById("modalBody").appendChild(html); }
  document.getElementById("modal").classList.add("open");
  document.getElementById("overlay").classList.add("open");
}

function closeModal() {
  document.getElementById("modal").classList.remove("open");
  document.getElementById("overlay").classList.remove("open");
}

function toast(msg, type = "info") {
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  document.getElementById("toasts").appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

// ── Data sync ──
async function sync() {
  if (S.syncing) return;
  S.syncing = true;
  setConn("syncing");

  // Phase 1: Load campaigns quickly
  try {
    const campRes = await fetch("/api/lemlist/campaigns");
    if (campRes.ok) {
      const campData = await campRes.json();
      S.campaigns = campData.campaigns || [];
      renderPage();
      toast(`Loaded ${S.campaigns.length} campaigns — fetching leads (this takes 1-2 min)…`, "info");
    }
  } catch { /* continue */ }

  // Phase 2: Full lead database
  try {
    const res = await fetch("/api/lemlist/lead-database?max=5000&contactMax=500&maxPerCampaign=500");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    S.campaigns = data.campaigns || S.campaigns;
    S.leads = (data.leads || []).map(applyOverrides);
    S.counts = data.counts || {};
    S.lastSync = new Date();
    recalcCampaignStats();
    setConn("online");
    toast(`Synced: ${S.leads.length} leads from ${S.campaigns.length} campaigns`, "success");
    // Cache the synced data so next page load is instant
    saveSyncCache(data);
  } catch (err) {
    setConn(S.campaigns.length ? "online" : "offline");
    toast("Lead sync failed: " + err.message, "danger");
  }
  S.syncing = false;
  // Auto-seed sales pipeline on first load if no leads assigned yet
  const hasAnySalesLead = S.leads.some(l => { const d = S.store[l.id]; return d && d.salesColumn; });
  if (!hasAnySalesLead && S.leads.length > 0) { seedSalesPipeline(); }
  // Auto-push replied leads to Zoho
  for (const lead of S.leads) {
    if (lead.replies > 0 && !S.store[lead.id]?._pushedToZoho) {
      pushReplyToZoho(lead);
    }
  }
  renderPage();
}

async function loadSyncCache() {
  try {
    const res = await fetch("/api/store");
    const data = await res.json();
    if (data.syncCache && data.syncCache.leads && data.syncCache.leads.length > 0) {
      S.campaigns = data.syncCache.campaigns || [];
      S.leads = (data.syncCache.leads || []).map(applyOverrides);
      S.counts = data.syncCache.counts || {};
      S.lastSync = data.syncCache.lastSync ? new Date(data.syncCache.lastSync) : null;
      S.store = data.overrides || {};
      recalcCampaignStats();
      setConn("online");
      const hasAnySales = S.leads.some(l => { const d = S.store[l.id]; return d && d.salesColumn; });
      if (!hasAnySales && S.leads.length > 0) { seedSalesPipeline(); }
      renderPage();
      toast(`Loaded ${S.leads.length} leads from cache`, "info");
      return true;
    }
    if (data.overrides) S.store = data.overrides;
  } catch { /* no cache */ }
  return false;
}

async function saveSyncCache(data) {
  try {
    await fetch("/api/store", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        syncCache: {
          campaigns: data.campaigns,
          leads: data.leads,
          counts: data.counts,
          lastSync: new Date().toISOString()
        },
        overrides: S.store
      })
    });
  } catch { /* silent */ }
}

function setConn(state) {
  const dot = document.getElementById("connDot");
  const label = document.getElementById("connLabel");
  dot.className = "conn-dot" + (state === "online" ? " online" : state === "syncing" ? " syncing" : "");
  label.textContent = state === "online" ? "Connected" : state === "syncing" ? "Syncing…" : "Offline";
}

function renderUserFooter() {
  const footer = document.getElementById("sidebarFooter");
  if (!S.user) return;
  const userEl = document.createElement("div");
  userEl.className = "sidebar-user";
  userEl.innerHTML = `
    <div class="user-info">
      <span class="user-avatar">${S.user.email[0].toUpperCase()}</span>
      <div class="user-meta">
        <span class="user-email">${S.user.email.split("@")[0]}</span>
        <span class="user-role">${S.user.role}</span>
      </div>
    </div>
    <button class="btn-logout" id="btnLogout" title="Sign out">⏻</button>
  `;
  footer.parentNode.insertBefore(userEl, footer);
  document.getElementById("btnLogout").addEventListener("click", async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login.html";
  });
}

// ── User Management (admin only) ──

async function renderUsersPage(root) {
  if (!S.user || S.user.role !== "admin") {
    root.innerHTML = `<div class="card"><p>Admin access required.</p></div>`;
    return;
  }
  root.innerHTML = `<div class="card">
    <h3>Team Members</h3>
    <div id="usersList" style="margin:16px 0"></div>
    <h4 style="margin-top:24px">Add Team Member</h4>
    <div class="user-add-form" id="userAddForm">
      <input type="email" id="newUserEmail" placeholder="email@example.com" style="padding:8px 12px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--fg);font-size:13px;width:200px" />
      <input type="password" id="newUserPass" placeholder="Password (min 8 chars)" style="padding:8px 12px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--fg);font-size:13px;width:180px" />
      <select id="newUserRole" style="padding:8px 12px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--fg);font-size:13px">
        <option value="viewer">Viewer</option>
        <option value="sales">Sales</option>
        <option value="admin">Admin</option>
      </select>
      <button class="btn btn-primary btn-sm" id="btnAddUser">Add User</button>
    </div>
    <div id="userMsg" style="margin-top:12px;font-size:13px"></div>
    <h4 style="margin-top:32px">Change Your Password</h4>
    <div class="user-add-form" id="changePwForm">
      <input type="password" id="curPass" placeholder="Current password" style="padding:8px 12px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--fg);font-size:13px;width:180px" />
      <input type="password" id="newPass" placeholder="New password (min 8)" style="padding:8px 12px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--fg);font-size:13px;width:180px" />
      <button class="btn btn-primary btn-sm" id="btnChangePw">Update</button>
    </div>
    <div id="pwMsg" style="margin-top:12px;font-size:13px"></div>
  </div>`;

  loadUsersList();

  document.getElementById("btnAddUser").addEventListener("click", async () => {
    const email = document.getElementById("newUserEmail").value.trim().toLowerCase();
    const password = document.getElementById("newUserPass").value;
    const role = document.getElementById("newUserRole").value;
    const msg = document.getElementById("userMsg");
    if (!email || !password) { msg.innerHTML = `<span style="color:#f87171">Email and password required</span>`; return; }
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, role })
      });
      const data = await res.json();
      if (res.ok) {
        msg.innerHTML = `<span style="color:#4ade80">Added ${email} as ${role}</span>`;
        document.getElementById("newUserEmail").value = "";
        document.getElementById("newUserPass").value = "";
        loadUsersList();
      } else {
        msg.innerHTML = `<span style="color:#f87171">${data.error}</span>`;
      }
    } catch { msg.innerHTML = `<span style="color:#f87171">Failed to add user</span>`; }
  });

  document.getElementById("btnChangePw").addEventListener("click", async () => {
    const currentPassword = document.getElementById("curPass").value;
    const newPassword = document.getElementById("newPass").value;
    const msg = document.getElementById("pwMsg");
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      const data = await res.json();
      if (res.ok) {
        msg.innerHTML = `<span style="color:#4ade80">Password updated</span>`;
        document.getElementById("curPass").value = "";
        document.getElementById("newPass").value = "";
      } else {
        msg.innerHTML = `<span style="color:#f87171">${data.error}</span>`;
      }
    } catch { msg.innerHTML = `<span style="color:#f87171">Failed to update password</span>`; }
  });
}

async function loadUsersList() {
  const el = document.getElementById("usersList");
  try {
    const res = await fetch("/api/admin/users");
    const data = await res.json();
    el.innerHTML = `<table class="tbl" style="width:100%">
      <thead><tr><th>Email</th><th>Role</th><th>Added</th><th></th></tr></thead>
      <tbody>${(data.users || []).map(u => `<tr>
        <td>${u.email}</td>
        <td><span class="badge">${u.role}</span></td>
        <td>${u.createdAt ? new Date(u.createdAt).toLocaleDateString() : ""}</td>
        <td>${u.email !== S.user.email ? `<button class="btn btn-sm" onclick="deleteUser('${u.email}')">Remove</button>` : ""}</td>
      </tr>`).join("")}</tbody>
    </table>`;
  } catch { el.innerHTML = "<p>Failed to load users</p>"; }
}

async function deleteUser(email) {
  if (!confirm(`Remove ${email}?`)) return;
  try {
    await fetch("/api/admin/users", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email })
    });
    loadUsersList();
  } catch {}
}

function applyOverrides(lead) {
  const o = S.store[lead.id] || S.store[lead.email] || {};
  if (o.stage) lead.stage = o.stage;
  if (o.owner) lead.owner = o.owner;
  if (o.tags) lead.tags = o.tags;
  if (o.notes) lead.userNotes = o.notes;
  if (o.phone) lead.phone = o.phone;
  if (o.title && (!lead.title || lead.title.toLowerCase() === "unknown")) lead.title = o.title;
  if (o.employeeCount) lead.employeeCount = o.employeeCount;
  if (o.bookedMeeting) lead._bookedMeeting = o.bookedMeeting;
  else if (lead.calendar) lead._bookedMeeting = null;
  rescoreLead(lead);
  return lead;
}

function rescoreLead(lead) {
  // Recount replies from events to fix server-side counting bug
  if (lead.events && lead.events.length) {
    lead.replies = lead.events.filter(e => e.type && /repl/i.test(e.type)).length;
  }
  const cfg = getScoreConfig();
  const ss = cfg.serverScore;
  if (!S.store[lead.id]) S.store[lead.id] = {};
  const sd = S.store[lead.id];
  if (lead.email) sd._email = lead.email.toLowerCase();
  const formSubs = (sd._formSubmissions || []).length;
  const formBonus = formSubs > 0 ? 30 : 0;
  const linkedinBonus = lead.linkedinAccepted ? 20 : 0;
  const rawScore = Math.min(lead.opens || 0, 1) * ss.opens + Math.min(lead.clicks || 0, 1) * ss.clicks + (lead.replies || 0) * ss.replies + (lead.calendar ? ss.calendar : 0) + (lead.bounced ? ss.bounced : 0) + formBonus + linkedinBonus;
  lead.score = Math.max(0, Math.min(ss.maxScore, Math.round(rawScore)));
  lead.buyerFit = buyerFitScore(lead.title, lead.track, lead.industry);
  lead.totalScore = Math.min(ss.maxScore, lead.score + lead.buyerFit);
  const pt = cfg.priority || [];
  const highThresh = pt[0]?.threshold ?? 70;
  const medThresh = pt[1]?.threshold ?? 35;
  if (lead.calendar) {
    lead.bookingStatus = lead._bookedMeeting ? "Booked" : "Not booked";
  }
  if (lead.calendar || lead.totalScore >= highThresh || lead.replies > 0) {
    lead.priority = "High Priority";
    lead.stage = lead.stage || "Qualified";
    lead.next = lead.calendar
      ? (lead._bookedMeeting ? "Meeting booked — prepare for call" : "Clicked calendar but didn't book — follow up directly")
      : lead.replies ? "Review reply and follow up" : "Send personalized follow-up";
    lead.inPriorityQueue = true;
  } else if (lead.clicks > 0 || lead.totalScore >= medThresh) {
    lead.priority = "Medium Priority";
    lead.stage = lead.stage || "Engaged";
    lead.next = "Use clicked content in follow-up";
    lead.inPriorityQueue = false;
  } else if (lead.opens > 0) {
    lead.priority = "Nurture Candidate";
    lead.stage = lead.stage || "Aware";
    lead.next = "Monitor or nurture";
    lead.inPriorityQueue = false;
  } else {
    lead.priority = "Low";
    lead.next = "Keep in sequence";
    lead.inPriorityQueue = false;
  }
}

const TITLE_CATEGORIES = {
  commercial: [
    { label: "CEO", pattern: /\bceo\b|chief executive/i },
    { label: "CHRO", pattern: /\bchro\b|chief human resource|chief hr/i },
    { label: "CFO", pattern: /\bcfo\b|chief financial/i },
    { label: "COO", pattern: /\bcoo\b|chief operating/i },
    { label: "CPO", pattern: /\bcpo\b|chief people/i },
    { label: "Chief Wellbeing", pattern: /chief wellbeing|chief wellness|chief well-being/i },
    { label: "VP People/HR", pattern: /\bvp\b.*(?:people|hr|human|workforce|wellbeing)|vice president.*(?:people|hr|human)/i },
    { label: "Head of People Analytics", pattern: /head of.*(?:people analytics|workforce|wellbeing|hr)/i },
    { label: "Dir. People Analytics", pattern: /director.*(?:people analytics|workforce analytics|wellbeing)/i },
    { label: "SVP/EVP HR", pattern: /\bsvp\b.*(?:hr|human|people)|\bevp\b.*(?:hr|human|people)/i }
  ],
  mission: [
    { label: "Executive Director", pattern: /executive director/i },
    { label: "CEO/Founder", pattern: /\bceo\b|chief executive|founder/i },
    { label: "Program Director", pattern: /program director/i },
    { label: "VP/Director Ops", pattern: /\bvp\b.*(?:ops|operations)|director.*(?:ops|operations)/i },
    { label: "Veterans Affairs", pattern: /veteran|military|defense/i },
    { label: "Nonprofit Leader", pattern: /nonprofit|non-profit|ngo|social impact/i },
    { label: "Government", pattern: /government|public sector|federal|state director/i }
  ],
  partner: [
    { label: "VP Partnerships", pattern: /\bvp\b.*partner|vice president.*partner/i },
    { label: "Head of Partnerships", pattern: /head of.*partner/i },
    { label: "Dir. Partnerships", pattern: /director.*partner/i },
    { label: "Channel Manager", pattern: /channel.*manager/i },
    { label: "Broker", pattern: /\bbroker\b/i },
    { label: "BD Lead", pattern: /business development|bd lead/i }
  ]
};

function classifyTitle(title, track) {
  const t = String(title || "").toLowerCase();
  if (!t) return "No Title";
  const trackKey = String(track || "").toLowerCase().includes("mission") ? "mission"
    : String(track || "").toLowerCase().includes("partner") ? "partner" : "commercial";
  for (const cat of TITLE_CATEGORIES[trackKey]) {
    if (cat.pattern.test(t)) return cat.label;
  }
  return "Other";
}

function titleBreakdown(leads, track) {
  const counts = {};
  const otherTitles = {};
  for (const l of leads) {
    const cat = classifyTitle(l.title, track || l.track);
    counts[cat] = (counts[cat] || 0) + 1;
    if (cat === "Other") {
      const raw = String(l.title || "").trim().substring(0, 60);
      otherTitles[raw] = (otherTitles[raw] || 0) + 1;
    }
  }
  const result = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  result._otherTitles = Object.entries(otherTitles).sort((a, b) => b[1] - a[1]);
  result._total = leads.length;
  return result;
}

function titleBreakdownByTrack(leads) {
  const tracks = { commercial: {}, mission: {}, partner: {} };
  const trackTotals = { commercial: 0, mission: 0, partner: 0 };
  for (const l of leads) {
    const trackKey = String(l.track || "").toLowerCase().includes("mission") ? "mission"
      : String(l.track || "").toLowerCase().includes("partner") ? "partner" : "commercial";
    const raw = String(l.title || "").trim();
    const key = raw ? raw.substring(0, 80) : "(No Title)";
    tracks[trackKey][key] = (tracks[trackKey][key] || 0) + 1;
    trackTotals[trackKey]++;
  }
  const result = {};
  for (const tk of Object.keys(tracks)) {
    result[tk] = {
      total: trackTotals[tk],
      titles: Object.entries(tracks[tk]).sort((a, b) => b[1] - a[1])
    };
  }
  return result;
}

function titleEngagement(leads, track) {
  const groups = {};
  for (const l of leads) {
    const cat = classifyTitle(l.title, track || l.track);
    if (!groups[cat]) groups[cat] = { count: 0, opens: 0, clicks: 0, replies: 0, calendar: 0, scoreSum: 0 };
    const g = groups[cat];
    g.count++;
    g.opens += l.opens || 0;
    g.clicks += l.clicks || 0;
    g.replies += l.replies || 0;
    g.calendar += l.calendar ? 1 : 0;
    g.scoreSum += l.totalScore || l.score || 0;
  }
  return Object.entries(groups)
    .map(([label, g]) => ({ label, ...g, avgScore: Math.round(g.scoreSum / g.count) }))
    .sort((a, b) => b.replies - a.replies || b.clicks - a.clicks || b.avgScore - a.avgScore);
}

function recalcCampaignStats() {
  for (const camp of S.campaigns) {
    const cl = S.leads.filter(l => l.campaignId === camp.id);
    camp.leads = cl.length;
    camp.opens = cl.reduce((s, l) => s + (l.opens || 0), 0);
    camp.clicks = cl.reduce((s, l) => s + (l.clicks || 0), 0);
    camp.replies = cl.reduce((s, l) => s + (l.replies || 0), 0);
    camp.calendarClicks = cl.filter(l => l.calendar).length;
    camp.score = Math.min(100, Math.round((camp.opens * 0.03) + (camp.clicks * 0.45) + (camp.replies * 2) + (camp.calendarClicks * 4)));
  }
}

// ── Persistence ──
async function loadStore() {
  try {
    const res = await fetch("/api/store");
    const data = await res.json();
    if (!data.empty) S.store = data.overrides || data;
  } catch { /* offline */ }
}

async function saveStore() {
  try {
    const res = await fetch("/api/store");
    const existing = await res.json();
    await fetch("/api/store", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...existing, overrides: S.store })
    });
  } catch { toast("Could not save — server unreachable", "warning"); }
}

function setOverride(leadId, key, value) {
  if (!S.store[leadId]) S.store[leadId] = {};
  S.store[leadId][key] = value;
  const lead = S.leads.find(l => l.id === leadId);
  if (lead) lead[key] = value;
  saveStore();
}

function markAsBooked(leadId) {
  const desc = prompt("Meeting details (e.g. 'Intro call 2026-06-30'):");
  if (desc === null) return;
  setOverride(leadId, "bookedMeeting", desc || "Manually marked");
  const lead = S.leads.find(l => l.id === leadId);
  if (lead) { lead._bookedMeeting = desc || "Manually marked"; rescoreLead(lead); }
  renderPage();
  openContactDrawer(leadId);
}

function markFormSubmitted(leadId) {
  const formName = prompt("Form name (e.g. 'Contact Us', 'Demo Request'):");
  if (!formName) return;
  if (!S.store[leadId]) S.store[leadId] = {};
  if (!S.store[leadId]._formSubmissions) S.store[leadId]._formSubmissions = [];
  S.store[leadId]._formSubmissions.push({ formName, submittedAt: new Date().toISOString() });
  saveStore();
  const lead = S.leads.find(l => l.id === leadId);
  if (lead) rescoreLead(lead);
  renderPage();
  openContactDrawer(leadId);
}

async function pushReplyToZoho(lead) {
  const sd = S.store[lead.id] || {};
  if (sd._pushedToZoho) return;
  const segment = detectSegment(lead.pipelineType || "", lead);
  const engagements = [];
  if (lead.replies > 0) engagements.push("Replied (" + lead.replies + "x)");
  if (lead.clicks > 0) engagements.push("Clicked (" + lead.clicks + "x)");
  if (lead.linkedinAccepted) engagements.push("LinkedIn Connected");
  if (lead.calendar) engagements.push("Calendar Click");
  if (lead.opens > 0) engagements.push("Opened (" + lead.opens + "x)");
  if ((sd._formSubmissions || []).length) engagements.push("Form Submitted (" + sd._formSubmissions.length + "x)");

  try {
    const r = await fetch("/api/zoho/push-reply", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token },
      body: JSON.stringify({
        email: lead.email,
        firstName: lead.firstName,
        lastName: lead.lastName,
        company: lead.company,
        title: lead.title,
        phone: lead.phone,
        linkedin: lead.linkedin,
        segment,
        campaign: lead.campaign,
        notes: engagements.join("\n")
      })
    });
    const data = await r.json();
    if (data.status === "ok" || data.status === "duplicate") {
      if (!S.store[lead.id]) S.store[lead.id] = {};
      S.store[lead.id]._pushedToZoho = true;
      S.store[lead.id]._zohoPipeline = data.pipeline;
      S.store[lead.id]._zohoContactId = data.contactId;
      S.store[lead.id]._zohoDealId = data.dealId;
      saveStore();
    }
    return data;
  } catch (e) {
    console.error("Push to Zoho failed:", e);
    return { error: e.message };
  }
}

async function backfillFormSubmissions() {
  const btn = document.getElementById("backfillFormsBtn");
  if (btn) { btn.disabled = true; btn.textContent = "Backfilling..."; }
  try {
    const res = await fetch("/api/form-submissions/backfill", { method: "POST" });
    const data = await res.json();
    if (data.backfilled > 0) {
      await loadFormSubmissions();
      S.leads.forEach(l => rescoreLead(l));
      saveStore();
      renderPage();
      toast(`Backfilled ${data.backfilled} form submissions from Zoho CRM (${data.found} found)`, "success");
    } else {
      toast(`No new form submissions to backfill (${data.found || 0} already known)`, "info");
    }
  } catch (err) { toast("Backfill failed: " + err.message, "error"); }
  if (btn) { btn.disabled = false; btn.textContent = "📋 Backfill Forms"; }
}

// ── ICP & Scoring ──
function getIcpConfig() {
  const defaults = {
    commercial: {
      titles: [
        { pattern: "ceo|chief executive", points: 30, label: "CEO" },
        { pattern: "chro|chief human resource|chief hr", points: 30, label: "CHRO" },
        { pattern: "cfo|chief financial", points: 25, label: "CFO" },
        { pattern: "coo|chief operating", points: 25, label: "COO" },
        { pattern: "cpo|chief people", points: 30, label: "CPO" },
        { pattern: "chief wellbeing|chief wellness|chief well-being", points: 30, label: "Chief Wellbeing Officer" },
        { pattern: "chief people analytics", points: 30, label: "Chief People Analytics" },
        { pattern: "vp.*(people analytics|workforce|wellbeing|human resource|hr)|vice president.*(people analytics|hr|human)", points: 25, label: "VP People Analytics / HR" },
        { pattern: "head of.*(people analytics|workforce|wellbeing|hr|human resource)", points: 25, label: "Head of People Analytics" },
        { pattern: "director.*(people analytics|workforce analytics|wellbeing)", points: 18, label: "Director People Analytics" },
        { pattern: "svp.*(hr|human|people|chro)|evp.*(hr|human|people)", points: 25, label: "SVP/EVP HR" }
      ],
      industries: [
        { pattern: "health|hospital|medical|nursing|pharma|clinic", points: 10, label: "Healthcare" },
        { pattern: "financial|banking|insurance|investment", points: 8, label: "Finance & Banking" },
        { pattern: "education|university|school|academic|higher ed", points: 6, label: "Education" },
        { pattern: "retail|hospitality|food service|restaurant", points: 8, label: "Retail & Hospitality" },
        { pattern: "social work|social service|human service|child", points: 8, label: "Social Services" },
        { pattern: "emergency|fire|police|law enforcement|first responder|military|defense", points: 10, label: "Emergency / Military" },
        { pattern: "call center|customer service|bpo|contact center", points: 8, label: "Call Centers / BPO" },
        { pattern: "legal|law firm|attorney", points: 6, label: "Legal" },
        { pattern: "tech|software|information technology|saas", points: 5, label: "Tech (high burnout)" },
        { pattern: "construction|mining|manufacturing|transport", points: 6, label: "Construction / Manufacturing" }
      ],
      defaultTitlePoints: 0
    },
    mission: {
      titles: [
        { pattern: "executive director", points: 30, label: "Executive Director" },
        { pattern: "ceo|chief executive|founder", points: 28, label: "CEO / Founder" },
        { pattern: "coo|chief operating", points: 25, label: "COO" },
        { pattern: "program director|director of programs", points: 22, label: "Program Director" },
        { pattern: "vp.*(impact|program|development|philanthropy|mission)", points: 22, label: "VP Impact / Programs" },
        { pattern: "chief impact|chief program|chief mission", points: 28, label: "Chief Impact Officer" },
        { pattern: "director.*(veteran|mission|impact|development|community|outreach)", points: 20, label: "Director Community / Veterans" },
        { pattern: "head of.*(program|impact|mission|veteran|community)", points: 20, label: "Head of Programs" },
        { pattern: "commissioner|chairman|board member|board director", points: 15, label: "Board / Commissioner" },
        { pattern: "manager.*(program|veteran|community|outreach)", points: 12, label: "Program Manager" },
        { pattern: "coordinator.*(veteran|program|outreach|community)", points: 8, label: "Coordinator" }
      ],
      industries: [
        { pattern: "non-profit|nonprofit|ngo|charity|foundation|philanthropy", points: 10, label: "Nonprofit / NGO" },
        { pattern: "military|veteran|defense|armed force", points: 10, label: "Military / Veterans" },
        { pattern: "government|public sector|civic|municipal", points: 8, label: "Government" },
        { pattern: "social enterprise|social impact|community development", points: 8, label: "Social Enterprise" },
        { pattern: "education|university|school", points: 5, label: "Education" },
        { pattern: "health|hospital|mental health", points: 6, label: "Healthcare" }
      ],
      defaultTitlePoints: 0
    },
    partner: {
      titles: [
        { pattern: "vp.*(partnership|alliance|channel|business dev|bd)", points: 30, label: "VP Partnerships / BD" },
        { pattern: "head of.*(partnership|alliance|channel|business dev)", points: 28, label: "Head of Partnerships" },
        { pattern: "director.*(partnership|alliance|channel|business dev|integration)", points: 25, label: "Director Partnerships" },
        { pattern: "chief.*(partnership|business|revenue|growth)", points: 28, label: "Chief Partnerships / Revenue" },
        { pattern: "ceo|chief executive|founder|president", points: 22, label: "CEO / Founder" },
        { pattern: "manager.*(partnership|alliance|channel|account|integration)", points: 15, label: "Partnership Manager" },
        { pattern: "broker|consultant|advisor", points: 12, label: "Broker / Consultant" },
        { pattern: "eap|employee assistance", points: 15, label: "EAP Professional" }
      ],
      industries: [
        { pattern: "insurance|broker|benefits|employee benefit", points: 10, label: "Insurance / Benefits" },
        { pattern: "consulting|advisory|professional service", points: 8, label: "Consulting" },
        { pattern: "health|wellness|wellbeing|eap", points: 10, label: "Health & Wellness" },
        { pattern: "human resource|hr tech|hris|talent", points: 8, label: "HR Tech" },
        { pattern: "technology|saas|software|platform", points: 5, label: "Tech / SaaS" }
      ],
      defaultTitlePoints: 0
    }
  };
  const saved = S.store._icpConfig || {};
  return {
    commercial: saved.commercial || defaults.commercial,
    mission: saved.mission || defaults.mission,
    partner: saved.partner || defaults.partner
  };
}

function saveIcpConfig(cfg) {
  S.store._icpConfig = cfg;
  saveStore();
}

function buyerFitScore(title, track, industry) {
  const cfg = getIcpConfig();
  const trackKey = String(track || "").toLowerCase().includes("mission") ? "mission"
    : String(track || "").toLowerCase().includes("partner") ? "partner" : "commercial";
  const trackCfg = cfg[trackKey];
  const t = String(title || "").toLowerCase();
  let titlePoints = trackCfg.defaultTitlePoints || 0;
  if (t) {
    for (const rule of trackCfg.titles) {
      try { if (new RegExp(rule.pattern, "i").test(t)) { titlePoints = rule.points; break; } } catch {}
    }
  }
  let industryBonus = 0;
  const ind = String(industry || "").toLowerCase();
  if (ind) {
    for (const rule of trackCfg.industries || []) {
      try { if (new RegExp(rule.pattern, "i").test(ind)) { industryBonus = rule.points; break; } } catch {}
    }
  }
  return Math.min(40, titlePoints + industryBonus);
}

function engagementScore(lead) {
  const cfg = getScoreConfig();
  const e = cfg.engagement;
  return Math.min(lead.opens || 0, e.opensCap) * e.opens + Math.min(lead.clicks || 0, e.clicksCap || 99) * e.clicks + (lead.calendar ? (e.calendarClick || 20) : 0) + (lead.replies || 0) * e.replies + (lead.bounced || 0) * e.bounced + (lead.unsubs || 0) * e.unsubs;
}

// ── Filtering & sorting ──
function multiSelectDropdown(id, label, options, selected) {
  const count = selected.length;
  const btnLabel = count === 0 ? label : count === 1 ? selected[0] : count + " selected";
  return `<div class="ms-dropdown" id="${id}" data-label="${esc(label)}" style="position:relative;display:inline-block">
    <button class="form-select" style="cursor:pointer;text-align:left;min-width:140px;display:flex;justify-content:space-between;align-items:center" onclick="this.parentElement.querySelector('.ms-menu').classList.toggle('ms-open')">
      <span>${esc(btnLabel)}</span><span style="font-size:10px;margin-left:6px">▼</span>
    </button>
    <div class="ms-menu" style="display:none;position:absolute;top:100%;left:0;z-index:999;background:var(--card-bg);border:1px solid var(--border);border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,.15);max-height:240px;overflow-y:auto;min-width:180px;padding:4px 0">
      ${options.map(o => `<label style="display:flex;align-items:center;gap:8px;padding:6px 12px;cursor:pointer;font-size:13px;white-space:nowrap" onmouseover="this.style.background='var(--hover-bg)'" onmouseout="this.style.background='transparent'">
        <input type="checkbox" class="ms-cb" value="${esc(o)}" ${selected.includes(o) ? "checked" : ""} style="accent-color:var(--accent)"> ${esc(o)}
      </label>`).join("")}
    </div>
  </div>`;
}

function initMultiSelects() {
  document.addEventListener("click", e => {
    document.querySelectorAll(".ms-menu.ms-open").forEach(m => {
      if (!m.parentElement.contains(e.target)) m.classList.remove("ms-open");
    });
  });
}

function getMultiSelectValues(id) {
  return [...document.querySelectorAll("#" + id + " .ms-cb:checked")].map(cb => cb.value);
}

const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-1000", "1001-5000", "5000+"];

function getCompanySize(lead) {
  const sd = S.store[lead.id];
  if (sd && sd.companySize) return sd.companySize;
  const ec = (sd && sd.employeeCount) || lead.employeeCount;
  if (!ec) return "";
  const n = Number(ec);
  if (n <= 10) return "1-10";
  if (n <= 50) return "11-50";
  if (n <= 200) return "51-200";
  if (n <= 1000) return "201-1000";
  if (n <= 5000) return "1001-5000";
  return "5000+";
}

function getLeadOwner(lead) {
  return (lead.owner || "").split("@")[0].toLowerCase() || "";
}

function getLeadActionsDone(lead) {
  const sd = S.store[lead.id];
  if (!sd || !sd.actions) return 0;
  return sd.actions.length;
}

function filteredLeads() {
  let list = S.leads;
  const f = S.filters;
  if (f.search) list = list.filter(l => [l.fullName, l.email, l.company, l.title, l.campaign].some(v => String(v || "").toLowerCase().includes(f.search)));
  if (f.priority.length) list = list.filter(l => f.priority.some(p => (l.priority || "").toLowerCase().includes(p.toLowerCase())));
  if (f.campaign.length) list = list.filter(l => f.campaign.includes(l.campaign));
  if (f.track.length) list = list.filter(l => f.track.some(t => (l.track || "").includes(t)));
  if (f.stage.length) list = list.filter(l => f.stage.includes(l.stage));
  if (f.title && f.title.length) list = list.filter(l => {
    const lt = String(l.title || "").toLowerCase();
    return f.title.some(t => {
      if (t === "Unknown / No Title") return !lt || lt === "unknown";
      return lt.includes(t.toLowerCase());
    });
  });
  if (f.companySize && f.companySize.length) list = list.filter(l => {
    const cs = getCompanySize(l);
    return cs && f.companySize.includes(cs);
  });
  if (f.owner && f.owner.length) list = list.filter(l => {
    const ow = getLeadOwner(l);
    return f.owner.some(o => o === "unassigned" ? !ow : ow === o);
  });
  if (f.pipelineType && f.pipelineType.length) list = list.filter(l => {
    const pt = (S.store[l.id] || {}).pipelineType || "";
    return f.pipelineType.includes(pt);
  });
  if (f.source && f.source.length) list = list.filter(l => {
    const s = String(l.latest || l.source || "").trim();
    return f.source.includes(s);
  });
  if (f.zohoStage && f.zohoStage.length) list = list.filter(l => {
    const sd = S.store[l.id] || {};
    const zs = sd.zohoStage || sd.zohoStatus || "";
    return f.zohoStage.includes(zs);
  });
  if (f.salesColumn && f.salesColumn.length) list = list.filter(l => {
    const sc = (S.store[l.id] || {}).salesColumn || "";
    return f.salesColumn.includes(sc);
  });
  if (f.scoreMin !== "" && f.scoreMin !== undefined) {
    const min = Number(f.scoreMin);
    if (!isNaN(min)) list = list.filter(l => (l.totalScore || l.score || 0) >= min);
  }
  if (f.scoreMax !== "" && f.scoreMax !== undefined) {
    const max = Number(f.scoreMax);
    if (!isNaN(max)) list = list.filter(l => (l.totalScore || l.score || 0) <= max);
  }
  if (S.advFilters.length) {
    list = list.filter(l => S.advFilters.every(af => matchAdvFilter(l, af)));
  }
  const { key, dir } = S.sort;
  list.sort((a, b) => {
    let av = a[key], bv = b[key];
    if (typeof av === "number" && typeof bv === "number") return dir === "asc" ? av - bv : bv - av;
    return dir === "asc" ? String(av || "").localeCompare(String(bv || "")) : String(bv || "").localeCompare(String(av || ""));
  });
  return list;
}

function paginatedLeads() {
  const all = filteredLeads();
  const start = (S.contactPage - 1) * S.contactPageSize;
  return { leads: all.slice(start, start + S.contactPageSize), total: all.length, pages: Math.ceil(all.length / S.contactPageSize) };
}

function getAllTitles() {
  const titles = new Set();
  titles.add("Unknown / No Title");
  for (const l of S.leads) {
    const t = String(l.title || "").trim();
    if (t && t.toLowerCase() !== "unknown") titles.add(t);
  }
  return [...titles].sort((a, b) => a === "Unknown / No Title" ? -1 : b === "Unknown / No Title" ? 1 : a.localeCompare(b));
}

function getAllOwners() {
  const owners = new Set();
  for (const l of S.leads) {
    const o = getLeadOwner(l);
    if (o) owners.add(o);
  }
  return ["unassigned", ...([...owners].sort())];
}

function getAllPipelineTypes() {
  const types = new Set();
  for (const id of Object.keys(S.store)) {
    const pt = S.store[id].pipelineType;
    if (pt) types.add(pt);
  }
  return [...types].sort();
}

function getAllSources() {
  const sources = new Set();
  for (const l of S.leads) {
    const s = String(l.latest || l.source || "").trim();
    if (s) sources.add(s);
  }
  return [...sources].sort();
}

function getAllZohoStages() {
  const stages = new Set();
  for (const id of Object.keys(S.store)) {
    const zs = S.store[id].zohoStage || S.store[id].zohoStatus;
    if (zs) stages.add(zs);
  }
  return [...stages].sort();
}

function getAllSalesColumns() {
  const cols = new Set();
  for (const id of Object.keys(S.store)) {
    const sc = S.store[id].salesColumn;
    if (sc) cols.add(sc);
  }
  return [...cols].sort();
}

// ── Advanced Filter System (Zoho CRM-style) ──

const ADV_FILTER_FIELDS = [
  { cat: "Contact Info", fields: [
    { key: "fullName", label: "Name", type: "text" },
    { key: "firstName", label: "First Name", type: "text" },
    { key: "lastName", label: "Last Name", type: "text" },
    { key: "email", label: "Email", type: "text" },
    { key: "company", label: "Company Name", type: "text" },
    { key: "title", label: "Title / Designation", type: "text" },
    { key: "phone", label: "Phone", type: "text" },
  ]},
  { cat: "Lead Status", fields: [
    { key: "priority", label: "Priority", type: "select", options: () => PRIORITIES },
    { key: "stage", label: "Stage", type: "select", options: () => STAGES },
    { key: "bounced", label: "Bounced", type: "bool" },
    { key: "calendar", label: "Calendar Click", type: "bool" },
  ]},
  { cat: "Campaign & Track", fields: [
    { key: "campaign", label: "Campaign", type: "select", options: () => unique(S.leads, "campaign") },
    { key: "track", label: "Track", type: "select", options: () => TRACKS },
    { key: "latest", label: "Source / Latest Activity", type: "text" },
  ]},
  { cat: "Engagement Metrics", fields: [
    { key: "score", label: "Score", type: "number" },
    { key: "totalScore", label: "Total Score", type: "number" },
    { key: "opens", label: "Opens", type: "number" },
    { key: "clicks", label: "Clicks", type: "number" },
    { key: "replies", label: "Replies", type: "number" },
    { key: "botClicks", label: "Bot Clicks", type: "number" },
  ]},
  { cat: "Ownership & Dates", fields: [
    { key: "owner", label: "Owner", type: "select", options: () => getAllOwners() },
    { key: "createdAt", label: "Created Time", type: "date" },
    { key: "latestActivityDate", label: "Last Activity Time", type: "date" },
  ]},
  { cat: "Sales Pipeline", fields: [
    { key: "_salesColumn", label: "Sales Column", type: "select", options: () => [...getAllSalesColumns()] },
    { key: "_pipelineType", label: "Pipeline Type", type: "select", options: () => PIPELINE_TYPES },
    { key: "_zohoStage", label: "Zoho Stage", type: "select", options: () => [...getAllZohoStages()] },
    { key: "_zohoAmount", label: "Deal Amount", type: "number" },
    { key: "_zohoClosingDate", label: "Closing Date", type: "date" },
  ]},
  { cat: "Company Details", fields: [
    { key: "_companySize", label: "Company Size", type: "select", options: () => COMPANY_SIZES },
  ]},
];

const ADV_OPS = {
  text: [
    { key: "contains", label: "contains" },
    { key: "not_contains", label: "does not contain" },
    { key: "is", label: "is" },
    { key: "is_not", label: "is not" },
    { key: "starts", label: "starts with" },
    { key: "is_empty", label: "is empty" },
    { key: "is_not_empty", label: "is not empty" },
  ],
  select: [
    { key: "is", label: "is" },
    { key: "is_not", label: "is not" },
    { key: "is_empty", label: "is empty" },
    { key: "is_not_empty", label: "is not empty" },
  ],
  number: [
    { key: "eq", label: "equals" },
    { key: "neq", label: "not equal to" },
    { key: "gt", label: "greater than" },
    { key: "gte", label: "greater than or equal" },
    { key: "lt", label: "less than" },
    { key: "lte", label: "less than or equal" },
    { key: "between", label: "between" },
    { key: "is_empty", label: "is empty" },
    { key: "is_not_empty", label: "is not empty" },
  ],
  date: [
    { key: "is", label: "is" },
    { key: "before", label: "before" },
    { key: "after", label: "after" },
    { key: "between", label: "between" },
    { key: "is_empty", label: "is empty" },
    { key: "is_not_empty", label: "is not empty" },
  ],
  bool: [
    { key: "is_true", label: "is true" },
    { key: "is_false", label: "is false" },
  ],
};

function getAdvFieldValue(lead, fieldKey) {
  if (fieldKey.startsWith("_")) {
    const sd = S.store[lead.id] || {};
    const map = {
      _salesColumn: sd.salesColumn,
      _pipelineType: sd.pipelineType,
      _zohoStage: sd.zohoStage || sd.zohoStatus,
      _zohoAmount: sd.zohoAmount,
      _zohoClosingDate: sd.zohoClosingDate,
      _companySize: getCompanySize(lead),
    };
    return map[fieldKey] ?? "";
  }
  return lead[fieldKey] ?? "";
}

function matchAdvFilter(lead, f) {
  const raw = getAdvFieldValue(lead, f.field);
  const val = String(raw || "").toLowerCase();
  const fv = String(f.value || "").toLowerCase();

  if (f.op === "is_empty") return !raw && raw !== 0 && raw !== false;
  if (f.op === "is_not_empty") return raw !== "" && raw !== null && raw !== undefined;
  if (f.op === "is_true") return raw === true || val === "true" || raw === 1;
  if (f.op === "is_false") return !raw || val === "false" || raw === 0;

  const fieldDef = ADV_FILTER_FIELDS.flatMap(c => c.fields).find(fd => fd.key === f.field);
  const type = fieldDef?.type || "text";

  if (type === "text") {
    if (f.op === "contains") return val.includes(fv);
    if (f.op === "not_contains") return !val.includes(fv);
    if (f.op === "is") return val === fv;
    if (f.op === "is_not") return val !== fv;
    if (f.op === "starts") return val.startsWith(fv);
  }
  if (type === "select") {
    const selected = Array.isArray(f.value) ? f.value : [f.value];
    if (f.op === "is") return selected.some(s => String(s).toLowerCase() === val);
    if (f.op === "is_not") return !selected.some(s => String(s).toLowerCase() === val);
  }
  if (type === "number") {
    const n = Number(raw) || 0;
    const fn = Number(f.value) || 0;
    if (f.op === "eq") return n === fn;
    if (f.op === "neq") return n !== fn;
    if (f.op === "gt") return n > fn;
    if (f.op === "gte") return n >= fn;
    if (f.op === "lt") return n < fn;
    if (f.op === "lte") return n <= fn;
    if (f.op === "between") return n >= (Number(f.value) || 0) && n <= (Number(f.value2) || Infinity);
  }
  if (type === "date") {
    const d = raw ? new Date(raw) : null;
    const fd = f.value ? new Date(f.value) : null;
    if (!d) return false;
    if (f.op === "is") return d.toISOString().split("T")[0] === (fd?.toISOString().split("T")[0] || "");
    if (f.op === "before") return fd && d < fd;
    if (f.op === "after") return fd && d > fd;
    if (f.op === "between") { const fd2 = f.value2 ? new Date(f.value2) : null; return fd && fd2 && d >= fd && d <= fd2; }
  }
  return true;
}

function advFilterChips() {
  if (!S.advFilters.length) return "";
  const fieldMap = {};
  ADV_FILTER_FIELDS.forEach(c => c.fields.forEach(f => { fieldMap[f.key] = f.label; }));
  return `<div class="adv-filter-chips" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">
    ${S.advFilters.map((f, i) => {
      const label = fieldMap[f.field] || f.field;
      const opLabel = (ADV_OPS[f.type || "text"] || ADV_OPS.text).find(o => o.key === f.op)?.label || f.op;
      const valStr = ["is_empty","is_not_empty","is_true","is_false"].includes(f.op) ? "" : ` "${Array.isArray(f.value) ? f.value.join(", ") : f.value}${f.value2 ? " – " + f.value2 : ""}"`;
      return `<span class="adv-chip" style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;background:var(--bg-secondary);border:1px solid var(--border);border-radius:12px;font-size:11px;color:var(--text-primary)">
        <strong>${esc(label)}</strong> ${esc(opLabel)}${esc(valStr)}
        <button onclick="removeAdvFilter(${i})" style="border:none;background:none;cursor:pointer;font-size:13px;color:var(--text-muted);padding:0 2px">&times;</button>
      </span>`;
    }).join("")}
    <button onclick="clearAdvFilters()" style="border:none;background:none;cursor:pointer;font-size:11px;color:var(--danger)">Clear all</button>
  </div>`;
}

function removeAdvFilter(i) {
  S.advFilters.splice(i, 1);
  renderPage();
}

function clearAdvFilters() {
  S.advFilters = [];
  renderPage();
}

function renderAdvFilterPanel(prefix) {
  const panel = document.getElementById(prefix + "AdvPanel");
  if (!panel) return;

  panel.innerHTML = `
    <div>
      ${S.advFilters.length ? `
        <div style="margin-bottom:12px">
          <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:var(--text-muted);margin-bottom:6px">Active Conditions</div>
          ${S.advFilters.map((f, i) => renderAdvConditionRow(prefix, f, i)).join("")}
          <div style="display:flex;gap:8px;margin-top:8px">
            <button class="btn btn-primary btn-sm" id="${prefix}AdvApply">Apply Filters</button>
            <button class="btn btn-ghost btn-sm" id="${prefix}AdvClear">Clear All</button>
          </div>
        </div>
        <hr style="border:none;border-top:1px solid var(--border);margin:12px 0">
      ` : ""}
      ${ADV_FILTER_FIELDS.map(cat => `
        <div style="margin-bottom:10px">
          <div style="font-size:10px;font-weight:600;color:var(--text-muted);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.5px">${cat.cat}</div>
          ${cat.fields.map(f => `
            <button class="adv-field-btn" data-field="${f.key}" style="display:block;width:100%;text-align:left;padding:5px 8px;border:none;background:none;font-size:12px;color:var(--text-primary);cursor:pointer;border-radius:4px;transition:background .1s"
              onmouseover="this.style.background='var(--bg-secondary)'" onmouseout="this.style.background='none'">
              ${f.label}
            </button>
          `).join("")}
        </div>
      `).join("")}
    </div>`;

  panel.querySelectorAll(".adv-field-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const fieldKey = btn.dataset.field;
      const fieldDef = ADV_FILTER_FIELDS.flatMap(c => c.fields).find(fd => fd.key === fieldKey);
      if (!fieldDef) return;
      const ops = ADV_OPS[fieldDef.type] || ADV_OPS.text;
      S.advFilters.push({ field: fieldKey, op: ops[0].key, value: "", value2: "", type: fieldDef.type });
      renderAdvFilterPanel(prefix);
    });
  });

  document.getElementById(prefix + "AdvApply")?.addEventListener("click", () => {
    S.advFilterOpen = false;
    renderPage();
  });
  document.getElementById(prefix + "AdvClear")?.addEventListener("click", () => {
    S.advFilters = [];
    S.advFilterOpen = false;
    renderPage();
  });

  panel.querySelectorAll(".adv-cond-op").forEach(sel => {
    sel.addEventListener("change", (e) => {
      const idx = Number(sel.dataset.idx);
      S.advFilters[idx].op = e.target.value;
      renderAdvFilterPanel(prefix);
    });
  });
  panel.querySelectorAll(".adv-cond-val").forEach(inp => {
    inp.addEventListener("input", (e) => {
      const idx = Number(inp.dataset.idx);
      S.advFilters[idx].value = e.target.value;
    });
  });
  panel.querySelectorAll(".adv-cond-val2").forEach(inp => {
    inp.addEventListener("input", (e) => {
      const idx = Number(inp.dataset.idx);
      S.advFilters[idx].value2 = e.target.value;
    });
  });
  panel.querySelectorAll(".adv-cond-rm").forEach(btn => {
    btn.addEventListener("click", () => {
      S.advFilters.splice(Number(btn.dataset.idx), 1);
      renderAdvFilterPanel(prefix);
    });
  });
  panel.querySelectorAll(".adv-cond-sel-cb").forEach(cb => {
    cb.addEventListener("change", () => {
      const idx = Number(cb.dataset.idx);
      const container = cb.closest(".adv-sel-opts");
      const checked = [...container.querySelectorAll(".adv-cond-sel-cb:checked")].map(c => c.value);
      S.advFilters[idx].value = checked;
    });
  });
}

function renderAdvConditionRow(prefix, f, i) {
  const fieldDef = ADV_FILTER_FIELDS.flatMap(c => c.fields).find(fd => fd.key === f.field);
  if (!fieldDef) return "";
  const ops = ADV_OPS[fieldDef.type] || ADV_OPS.text;
  const needsValue = !["is_empty", "is_not_empty", "is_true", "is_false"].includes(f.op);
  const needsValue2 = f.op === "between";

  let valueInput = "";
  if (needsValue) {
    if (fieldDef.type === "select" && fieldDef.options) {
      const opts = fieldDef.options();
      const selected = Array.isArray(f.value) ? f.value : (f.value ? [f.value] : []);
      valueInput = `<div class="adv-sel-opts" style="max-height:120px;overflow-y:auto;border:1px solid var(--border);border-radius:4px;padding:4px;margin-top:4px">
        ${opts.map(o => `<label style="display:block;font-size:11px;padding:2px 4px;cursor:pointer"><input type="checkbox" class="adv-cond-sel-cb" data-idx="${i}" value="${esc(o)}"${selected.includes(o) ? " checked" : ""} style="margin-right:4px">${esc(o)}</label>`).join("")}
      </div>`;
    } else if (fieldDef.type === "number") {
      valueInput = `<input class="form-input adv-cond-val" data-idx="${i}" type="number" value="${esc(String(f.value || ""))}" placeholder="Value" style="width:100px;font-size:11px;padding:4px 6px;margin-top:4px">`;
      if (needsValue2) valueInput += ` <span style="font-size:11px">and</span> <input class="form-input adv-cond-val2" data-idx="${i}" type="number" value="${esc(String(f.value2 || ""))}" placeholder="Value" style="width:100px;font-size:11px;padding:4px 6px">`;
    } else if (fieldDef.type === "date") {
      valueInput = `<input class="form-input adv-cond-val" data-idx="${i}" type="date" value="${esc(String(f.value || ""))}" style="width:140px;font-size:11px;padding:4px 6px;margin-top:4px">`;
      if (needsValue2) valueInput += ` <span style="font-size:11px">and</span> <input class="form-input adv-cond-val2" data-idx="${i}" type="date" value="${esc(String(f.value2 || ""))}" style="width:140px;font-size:11px;padding:4px 6px">`;
    } else {
      valueInput = `<input class="form-input adv-cond-val" data-idx="${i}" type="text" value="${esc(String(f.value || ""))}" placeholder="Type here" style="width:180px;font-size:11px;padding:4px 6px;margin-top:4px">`;
    }
  }

  return `<div style="display:flex;align-items:flex-start;gap:8px;margin-bottom:8px;padding:8px;background:var(--bg-secondary);border-radius:6px">
    <div style="flex:1">
      <div style="font-size:12px;font-weight:600;color:var(--text-primary)">${fieldDef.label}</div>
      <select class="form-input adv-cond-op" data-idx="${i}" style="font-size:11px;padding:3px 6px;margin-top:4px">
        ${ops.map(o => `<option value="${o.key}"${o.key === f.op ? " selected" : ""}>${o.label}</option>`).join("")}
      </select>
      ${valueInput}
    </div>
    <button class="adv-cond-rm" data-idx="${i}" style="border:none;background:none;cursor:pointer;font-size:16px;color:var(--text-muted);padding:2px 4px">&times;</button>
  </div>`;
}

function universalFilterBar(prefix, opts) {
  const f = S.filters;
  const allCampaigns = unique(S.leads, "campaign");
  const parts = [];
  parts.push(`<input class="form-input" id="${prefix}Search" placeholder="Search name, email, company…" value="${esc(f.search)}" style="width:200px;font-size:12px" />`);
  if (opts.priority !== false) parts.push(multiSelectDropdown(prefix + "Priority", "Priority", PRIORITIES, f.priority));
  if (opts.stage !== false) parts.push(multiSelectDropdown(prefix + "Stage", "Stage", STAGES, f.stage));
  if (opts.campaign !== false) parts.push(multiSelectDropdown(prefix + "Camp", "Campaign", allCampaigns, f.campaign));
  if (opts.track !== false) parts.push(multiSelectDropdown(prefix + "Track", "Track", TRACKS, f.track));
  if (opts.title !== false) parts.push(multiSelectDropdown(prefix + "Title", "Job Title", getAllTitles(), f.title));
  if (opts.companySize !== false) parts.push(multiSelectDropdown(prefix + "Size", "Company Size", COMPANY_SIZES, f.companySize));
  if (opts.owner !== false) parts.push(multiSelectDropdown(prefix + "Owner", "Owner", getAllOwners(), f.owner));
  if (opts.pipelineType !== false) { const pt = getAllPipelineTypes(); if (pt.length) parts.push(multiSelectDropdown(prefix + "PipeType", "Pipeline", pt, f.pipelineType)); }
  if (opts.source !== false) { const sr = getAllSources(); if (sr.length) parts.push(multiSelectDropdown(prefix + "Source", "Source", sr, f.source)); }
  if (opts.zohoStage !== false) { const zs = getAllZohoStages(); if (zs.length) parts.push(multiSelectDropdown(prefix + "ZohoStage", "Zoho Stage", zs, f.zohoStage)); }
  if (opts.salesColumn !== false) { const sc = getAllSalesColumns(); if (sc.length) parts.push(multiSelectDropdown(prefix + "SalesCol", "Sales Column", sc, f.salesColumn)); }
  parts.push(`<div style="display:flex;align-items:center;gap:4px;font-size:11px;white-space:nowrap">
    <span>Score:</span>
    <input class="form-input" id="${prefix}ScoreMin" type="number" placeholder="Min" value="${esc(String(f.scoreMin || ""))}" style="width:60px;padding:4px 6px;font-size:11px" />
    <span>–</span>
    <input class="form-input" id="${prefix}ScoreMax" type="number" placeholder="Max" value="${esc(String(f.scoreMax || ""))}" style="width:60px;padding:4px 6px;font-size:11px" />
  </div>`);
  parts.push(`<button class="btn btn-ghost btn-sm" id="${prefix}Clear" style="font-size:11px">Clear</button>`);
  parts.push(`<button class="btn btn-secondary btn-sm" id="${prefix}AdvToggle" style="font-size:11px">⚡ Advanced Filters${S.advFilters.length ? " (" + S.advFilters.length + ")" : ""}</button>`);
  return `<div class="filter-bar" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">${parts.join("")}</div>
    ${advFilterChips()}
    <div id="${prefix}AdvPanel" style="display:${S.advFilterOpen ? "block" : "none"};margin-top:8px;border:1px solid var(--border);border-radius:8px;padding:12px;background:var(--bg-primary)"></div>`;
}

function bindUniversalFilter(prefix, onChange) {
  const readFilters = () => {
    S.filters.search = (document.getElementById(prefix + "Search")?.value || "").toLowerCase();
    S.filters.priority = getMultiSelectValues(prefix + "Priority");
    S.filters.stage = getMultiSelectValues(prefix + "Stage");
    S.filters.campaign = getMultiSelectValues(prefix + "Camp");
    S.filters.track = getMultiSelectValues(prefix + "Track");
    S.filters.title = getMultiSelectValues(prefix + "Title");
    S.filters.companySize = getMultiSelectValues(prefix + "Size");
    S.filters.owner = getMultiSelectValues(prefix + "Owner");
    S.filters.pipelineType = getMultiSelectValues(prefix + "PipeType");
    S.filters.source = getMultiSelectValues(prefix + "Source");
    S.filters.zohoStage = getMultiSelectValues(prefix + "ZohoStage");
    S.filters.salesColumn = getMultiSelectValues(prefix + "SalesCol");
    S.filters.scoreMin = document.getElementById(prefix + "ScoreMin")?.value || "";
    S.filters.scoreMax = document.getElementById(prefix + "ScoreMax")?.value || "";
    if (onChange) onChange();
  };
  const searchEl = document.getElementById(prefix + "Search");
  if (searchEl) searchEl.addEventListener("input", readFilters);
  const minEl = document.getElementById(prefix + "ScoreMin");
  const maxEl = document.getElementById(prefix + "ScoreMax");
  if (minEl) minEl.addEventListener("input", readFilters);
  if (maxEl) maxEl.addEventListener("input", readFilters);
  document.querySelectorAll(`[id^="${prefix}"] .ms-cb`).forEach(cb => cb.addEventListener("change", readFilters));
  initMultiSelects();
  const clearBtn = document.getElementById(prefix + "Clear");
  if (clearBtn) clearBtn.addEventListener("click", () => {
    S.filters = { search: "", priority: [], campaign: [], track: [], stage: [], title: [], companySize: [], owner: [], scoreMin: "", scoreMax: "", pipelineType: [], source: [], zohoStage: [], salesColumn: [] };
    S.contactPage = 1;
    renderPage();
  });
  const advToggle = document.getElementById(prefix + "AdvToggle");
  if (advToggle) advToggle.addEventListener("click", (e) => {
    e.stopPropagation();
    S.advFilterOpen = !S.advFilterOpen;
    const panel = document.getElementById(prefix + "AdvPanel");
    if (panel) {
      panel.style.display = S.advFilterOpen ? "block" : "none";
      if (S.advFilterOpen) renderAdvFilterPanel(prefix);
    }
  });
}

// ── Helpers ──
function fmt(n) { return n == null ? "0" : Number(n).toLocaleString(); }
function pct(n, d) { return d ? Math.round((n / d) * 100) + "%" : "0%"; }
function ago(d) { if (!d) return "—"; const m = Math.round((Date.now() - new Date(d)) / 60000); if (m < 60) return m + "m ago"; if (m < 1440) return Math.round(m / 60) + "h ago"; return Math.round(m / 1440) + "d ago"; }
function shortDate(d) { if (!d) return "—"; return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" }); }
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }
function sum(arr, k) { return arr.reduce((s, i) => s + Number(i[k] || 0), 0); }
function avg(arr, k) { return arr.length ? Math.round(sum(arr, k) / arr.length) : 0; }
function unique(arr, k) { return [...new Set(arr.map(i => i[k]).filter(Boolean))]; }

function priorityBadge(p) {
  const map = { "High Priority": "badge-red", "High": "badge-red", "Medium Priority": "badge-yellow", "Medium": "badge-yellow", "Nurture Candidate": "badge-blue", "Low": "badge-blue", "None": "badge-gray", "DNC": "badge-gray" };
  const cls = map[p] || "badge-gray";
  return `<span class="badge badge-dot ${cls}">${p || "—"}</span>`;
}

function scorePill(score) {
  const cls = score >= 70 ? "pill-high" : score >= 35 ? "pill-med" : "pill-low";
  return `<span class="score-pill ${cls}">${score}</span>`;
}

function stageBadge(stage) {
  const map = { New: "badge-gray", Aware: "badge-blue", Engaged: "badge-yellow", Qualified: "badge-green", Appointment: "badge-green", Won: "badge-green", Lost: "badge-red", DNC: "badge-red", "New Signal": "badge-gray", "Move to Nurture": "badge-blue", "Review Needed": "badge-yellow", "Good for Call": "badge-green" };
  return `<span class="badge ${map[stage] || "badge-gray"}">${stage || "—"}</span>`;
}

function bookingBadge(lead) {
  if (!lead.calendar) return '<span style="color:var(--text-muted)">—</span>';
  if (lead._bookedMeeting) return '<span class="badge badge-green">Booked</span>';
  return '<span class="badge badge-red">Not booked</span>';
}

function formBadge(lead) {
  const sd = S.store[lead.id] || {};
  const subs = sd._formSubmissions || [];
  if (!subs.length) return '<span style="color:var(--text-muted)">—</span>';
  const latest = subs[subs.length - 1];
  const formName = latest.formName || "Form";
  const count = subs.length;
  return `<span class="badge" style="background:#8e44ad;color:#fff;font-size:10px" title="${esc(subs.map(s => s.formName + ' (' + new Date(s.submittedAt).toLocaleDateString() + ')').join('\n'))}">📋 ${esc(formName)}${count > 1 ? " ×" + count : ""}</span>`;
}

// ── KPI card helper ──
function kpiCard(label, value, sub, accent) {
  return `<div class="kpi kpi-${accent || "blue"}">
    <div class="kpi-label">${label}</div>
    <div class="kpi-value">${value}</div>
    ${sub ? `<div class="kpi-sub">${sub}</div>` : ""}
  </div>`;
}

// ── Charts ──
function donutChart(data, size = 120) {
  if (!data.length) return `<div class="empty-state"><p>No data</p></div>`;
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  let cum = 0;
  const colors = ["#2563eb", "#16a34a", "#d97706", "#dc2626", "#0891b2", "#7c3aed", "#94a3b8"];
  const segs = data.map((d, i) => {
    const pct = d.value / total;
    const start = cum;
    cum += pct;
    return `<circle r="40" cx="60" cy="60" fill="none" stroke="${colors[i % colors.length]}" stroke-width="20"
      stroke-dasharray="${pct * 251.2} ${251.2}" stroke-dashoffset="${-start * 251.2}" />`;
  });
  const legend = data.map((d, i) => `<div style="display:flex;align-items:center;gap:6px;font-size:12px"><span style="width:10px;height:10px;border-radius:2px;background:${colors[i % colors.length]};display:inline-block"></span>${d.label}: ${d.value}</div>`).join("");
  return `<div style="display:flex;align-items:center;gap:16px">
    <svg width="${size}" height="${size}" viewBox="0 0 120 120">${segs.join("")}</svg>
    <div>${legend}</div>
  </div>`;
}

function barChart(data, height = 160) {
  if (!data.length) return `<div class="empty-state"><p>No data</p></div>`;
  const max = Math.max(...data.map(d => d.value)) || 1;
  const bars = data.map(d => {
    const h = Math.round((d.value / max) * (height - 30));
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:2px;flex:1">
      <span style="font-size:11px;color:var(--text-secondary)">${d.value}</span>
      <div style="width:100%;max-width:40px;height:${h}px;background:var(--primary);border-radius:4px 4px 0 0"></div>
      <span style="font-size:10px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:60px" title="${d.label}">${d.label}</span>
    </div>`;
  }).join("");
  return `<div style="display:flex;align-items:flex-end;gap:4px;height:${height}px;padding-top:8px">${bars}</div>`;
}

function funnelChart(stages) {
  if (!stages.length) return "";
  const max = stages[0].value || 1;
  return stages.map(s => {
    const w = Math.max(20, Math.round((s.value / max) * 100));
    return `<div style="display:flex;align-items:center;gap:12px;margin:2px 0">
      <div style="width:${w}%;background:var(--primary);color:#fff;padding:6px 12px;border-radius:4px;font-size:12px;font-weight:500;text-align:center">${s.value}</div>
      <span style="font-size:12px;color:var(--text-secondary)">${s.label}</span>
    </div>`;
  }).join("");
}

// ── Sortable table header ──
function thSort(label, key) {
  const arrow = S.sort.key === key ? (S.sort.dir === "asc" ? " ↑" : " ↓") : "";
  return `<th data-sort="${key}" style="cursor:pointer">${label}${arrow}</th>`;
}

function wireTableSort(table) {
  table.querySelectorAll("th[data-sort]").forEach(th => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (S.sort.key === key) S.sort.dir = S.sort.dir === "asc" ? "desc" : "asc";
      else { S.sort.key = key; S.sort.dir = "desc"; }
      renderPage();
    });
  });
}

// ── Log Action form ──
function logActionForm(leadId) {
  const lead = leadId ? S.leads.find(l => l.id === leadId) : null;
  const d = el("div", "form-stack");
  d.innerHTML = `
    <div class="form-group"><label>Contact</label><input class="form-input" id="actContact" value="${lead ? lead.fullName : ""}" placeholder="Search or type name" /></div>
    <div class="form-group"><label>Type</label><select class="form-select" id="actType"><option>Call</option><option>Email</option><option>Meeting</option><option>LinkedIn</option><option>WhatsApp</option><option>Note</option></select></div>
    <div class="form-group" id="actOutcomeGroup"><label>Call Outcome</label><select class="form-select" id="actOutcome"><option value="">— Select outcome —</option>${getCallOutcomes().map(o => `<option>${o}</option>`).join("")}</select></div>
    <div class="form-group"><label>Notes</label><textarea class="form-textarea" id="actNotes" rows="3" placeholder="What happened?"></textarea></div>
    <button class="btn btn-primary" id="actSave">Save Action</button>`;
  setTimeout(() => {
    const typeEl = document.getElementById("actType");
    const outcomeGroup = document.getElementById("actOutcomeGroup");
    function toggleOutcome() { outcomeGroup.style.display = typeEl.value === "Call" ? "" : "none"; }
    toggleOutcome();
    typeEl.addEventListener("change", toggleOutcome);
    const btn = document.getElementById("actSave");
    if (btn) btn.addEventListener("click", () => {
      const type = document.getElementById("actType").value;
      const outcome = document.getElementById("actOutcome").value;
      const notes = document.getElementById("actNotes").value;
      const contactName = document.getElementById("actContact").value;
      if (!contactName) { toast("Enter a contact name", "warning"); return; }
      const matchedLead = S.leads.find(l => l.fullName === contactName || l.email === contactName);
      const id = matchedLead ? matchedLead.id : contactName;
      if (!S.store[id]) S.store[id] = {};
      if (!S.store[id].actions) S.store[id].actions = [];
      const action = { type, notes, date: new Date().toISOString() };
      if (type === "Call" && outcome) action.outcome = outcome;
      S.store[id].actions.push(action);
      if (outcome === "Interested" || outcome === "Contact in Future") {
        if (!S.store[id].stage || S.store[id].stage === "New" || S.store[id].stage === "Aware" || S.store[id].stage === "Engaged") {
          S.store[id].stage = "Prospect";
        }
      }
      saveStore();
      closeModal();
      toast("Action logged" + (outcome ? ` — ${outcome}` : ""), "success");
      if (S.page === "contacts" || S.page === "pipeline") renderPage();
    });
  }, 0);
  return d;
}


// ═══════════════════════════════════════════════════════════
function toggleSalesTag(leadId, tagId) {
  if (!S.store[leadId]) S.store[leadId] = {};
  const tags = S.store[leadId].salesTags || [];
  const idx = tags.indexOf(tagId);
  if (idx >= 0) tags.splice(idx, 1); else tags.push(tagId);
  S.store[leadId].salesTags = tags;
  saveStore();
  openContactDrawer(leadId);
}

function setPipeField(leadId, field, value) {
  if (!S.store[leadId]) S.store[leadId] = {};
  const old = S.store[leadId][field];
  S.store[leadId][field] = value;
  saveStore();
  if (field === "salesColumn" || field === "pipelineType") {
    zohoOutboxPush(leadId, field + "_change", { field, from: old, to: value });
  }
}

function quickLogOutcome(leadId, outcome) {
  if (!S.store[leadId]) S.store[leadId] = {};
  if (!S.store[leadId].actions) S.store[leadId].actions = [];
  S.store[leadId].actions.push({ type: "Call", outcome, notes: "", date: new Date().toISOString() });
  if (outcome === "Interested" || outcome === "Contact in Future") {
    const current = S.store[leadId].stage || "";
    if (!current || current === "New" || current === "Aware" || current === "Engaged") {
      S.store[leadId].stage = "Prospect";
    }
  }
  saveStore();
  toast(`Logged: ${outcome}`, "success");
  openContactDrawer(leadId);
}

function getOutcomeStyle(outcome) {
  const map = { "Interested": "btn-success", "Not Interested": "btn-danger", "VM Sent": "btn-secondary", "Not Connected": "btn-secondary", "Contact in Future": "btn-warning", "Follow up Later": "btn-warning", "Email Follow up Sent": "btn-info" };
  return map[outcome] || "btn-secondary";
}

function getOutcomeBadge(outcome) {
  const map = { "Interested": "badge-green", "Not Interested": "badge-red", "VM Sent": "badge-gray", "Not Connected": "badge-gray", "Contact in Future": "badge-yellow", "Follow up Later": "badge-yellow", "Email Follow up Sent": "badge-blue" };
  return map[outcome] || "badge-gray";
}

function getCallOutcomeStats() {
  const stats = {};
  getCallOutcomes().forEach(o => stats[o] = 0);
  for (const [id, data] of Object.entries(S.store)) {
    for (const a of (data.actions || [])) {
      if (a.outcome && stats.hasOwnProperty(a.outcome)) stats[a.outcome]++;
    }
  }
  stats._total = Object.values(stats).reduce((a, b) => a + b, 0);
  return stats;
}

// PAGE: Dashboard
// ═══════════════════════════════════════════════════════════
function pgDashboard(v) {
  const rangeDays = S._dashRange || 0;
  const cutoff = rangeDays ? new Date(Date.now() - rangeDays * 864e5) : null;
  const baseLeads = filteredLeads();
  const leads = cutoff
    ? baseLeads.filter(l => {
        const d = l.createdAt || (l.events && l.events.length && l.events[0].date) || "";
        return d && new Date(d) >= cutoff;
      })
    : baseLeads;
  const totalLeads = leads.length;
  const highPriority = leads.filter(l => (l.priority || "").includes("High")).length;
  const medPriority = leads.filter(l => (l.priority || "").includes("Medium")).length;
  const totalOpens = sum(leads, "opens");
  const totalClicks = sum(leads, "clicks");
  const totalReplies = sum(leads, "replies");
  const calendarClicks = leads.filter(l => l.calendar).length;
  const avgScore = avg(leads, "totalScore");

  // Sales pipeline stats
  const salesLeadsAll = S.leads.filter(l => { const sd = S.store[l.id]; return sd && sd.salesColumn; });
  const salesAppts = salesLeadsAll.filter(l => /appointment/i.test(S.store[l.id].salesColumn || "")).length;
  const salesFollowups = salesLeadsAll.filter(l => /follow/i.test(S.store[l.id].salesColumn || "")).length;
  const salesWon = salesLeadsAll.filter(l => /won/i.test(S.store[l.id].salesColumn || "")).length;
  const salesLost = salesLeadsAll.filter(l => /lost/i.test(S.store[l.id].salesColumn || "")).length;
  const priorityLeadsCount = S.leads.filter(l => l.score > 0 || l.replies > 0 || l.clicks > 0 || l.calendar || (l.priority || "").includes("High") || (l.priority || "").includes("Medium")).length;

  v.innerHTML = `
    <div class="dash-range-bar" style="display:flex;gap:6px;margin-bottom:14px;align-items:center">
      <span style="font-size:13px;font-weight:600;margin-right:4px">Period:</span>
      ${[{l:"All Time",d:0},{l:"7 Days",d:7},{l:"14 Days",d:14},{l:"30 Days",d:30},{l:"90 Days",d:90}]
        .map(r => `<button class="btn btn-sm dash-range-btn${rangeDays===r.d?" btn-primary":""}" data-range="${r.d}">${r.l}</button>`).join("")}
      <button class="btn btn-secondary btn-sm" style="margin-left:auto" onclick="exportDashboard()">⬇ Export</button>
    </div>
    <div class="kpi-row">
      ${kpiCard("Total Leads", fmt(totalLeads), `${S.campaigns.length} campaigns`, "blue")}
      ${kpiCard("High Priority", fmt(highPriority), `${pct(highPriority, totalLeads)} of total`, "red")}
      ${kpiCard("Priority Leads", fmt(priorityLeadsCount), "In pipeline", "yellow")}
      ${kpiCard("Hot Leads", fmt(leads.filter(l => (l.priority || "").includes("High")).length), "Needs attention", "red")}
    </div>
    <div class="kpi-row">
      ${kpiCard("Opens", fmt(totalOpens), `${leads.filter(l => l.opens > 0).length} contacts`, "blue")}
      ${kpiCard("Clicks", fmt(totalClicks), `Qualified clicks only`, "green")}
      ${kpiCard("Replies", fmt(totalReplies), `${pct(totalReplies, totalLeads)} response rate`, "yellow")}
      ${kpiCard("Calendar Clicks", fmt(calendarClicks), `${leads.filter(l => l._bookedMeeting).length} booked · ${calendarClicks - leads.filter(l => l._bookedMeeting).length} not booked`, "red")}
    </div>

    ${(() => {
      const os = getCallOutcomeStats();
      return `<div class="kpi-row">
        ${kpiCard("Total Calls", fmt(os._total || 0), "All logged outcomes", "blue")}
        ${kpiCard("Interested", fmt((os["Interested"]||0) + (os["Contact in Future"]||0)), `${os["Interested"]||0} now · ${os["Contact in Future"]||0} future`, "green")}
        ${kpiCard("Not Interested", fmt(os["Not Interested"]||0), os._total ? pct(os["Not Interested"]||0, os._total) + " of calls" : "", "red")}
        ${kpiCard("VM Sent", fmt(os["VM Sent"]||0), os._total ? pct(os["VM Sent"]||0, os._total) + " of calls" : "", "yellow")}
      </div>`;
    })()}

    <div class="kpi-row">
      ${kpiCard("Sales Pipeline", fmt(salesLeadsAll.length), "Total in pipeline", "blue")}
      ${kpiCard("Appointments", fmt(salesAppts), "", "green")}
      ${kpiCard("Follow ups", fmt(salesFollowups), "", "yellow")}
      ${kpiCard("Deals Won", fmt(salesWon), "", "green")}
    </div>

    <div class="card-grid">
      <div class="card">
        <h3>Engagement Funnel</h3>
        <div id="dashFunnel" style="padding:16px"></div>
      </div>
      <div class="card">
        <h3>Top Campaigns by Engagement</h3>
        <div id="dashCampChart" style="padding:16px"></div>
      </div>
    </div>

    <div class="card" style="margin-top:16px">
      <h3>Top Engaged Titles</h3>
      <div id="dashTitleEngagement" style="padding:8px 0"></div>
    </div>

    <div class="card" style="margin-top:16px">
      <h3 style="margin-bottom:12px">Hot Leads — Needs Immediate Attention</h3>
      <div id="dashHotTable"></div>
    </div>

    <div style="text-align:center;padding:16px;color:var(--text-muted);font-size:12px">
      Last sync: ${S.lastSync ? S.lastSync.toLocaleString() : "Never"} ·
      <a href="#" id="dashResync">Sync now</a>
    </div>`;

  // Funnel
  const sent = sum(leads, "sent") || totalLeads;
  document.getElementById("dashFunnel").innerHTML = funnelChart([
    { label: "Sent", value: sent },
    { label: "Opened", value: leads.filter(l => l.opens > 0).length },
    { label: "Clicked", value: leads.filter(l => l.clicks > 0).length },
    { label: "Replied", value: leads.filter(l => l.replies > 0).length },
    { label: "Calendar", value: calendarClicks }
  ]);

  // Campaign bar — sorted by engagement rate (replies+clicks+calendar / leads)
  const topCamps = [...S.campaigns].map(c => {
    const cLeads = S.leads.filter(l => l.campaignId === c.id);
    const total = cLeads.length || 1;
    const eng = ((c.replies || 0) + (c.clicks || 0) + (c.calendarClicks || 0)) / total * 100;
    return { ...c, engRate: Math.round(eng), _total: cLeads.length };
  }).filter(c => c._total > 0 && c.engRate > 0).sort((a, b) => b.engRate - a.engRate).slice(0, 8);
  document.getElementById("dashCampChart").innerHTML = barChart(topCamps.map(c => ({ label: c.name.slice(0, 15), value: c.engRate }))) +
    `<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">${topCamps.map(c =>
      `<button class="btn btn-ghost btn-sm campaign-dive-btn" data-camp="${esc(c.id || c.name)}" style="font-size:10px;padding:3px 8px">🔍 ${esc(c.name.slice(0, 20))}</button>`
    ).join("")}</div>`;

  // Campaign deep dive buttons
  document.querySelectorAll(".campaign-dive-btn").forEach(btn => btn.addEventListener("click", () => {
    const campId = btn.dataset.camp;
    const camp = S.campaigns.find(c => (c.id || c.name) === campId);
    if (camp) openCampaignDeepDive(camp);
  }));

  // Top engaged titles
  const te = titleEngagement(leads);
  document.getElementById("dashTitleEngagement").innerHTML =
    '<table class="data-table"><thead><tr><th>Title</th><th>#</th><th>Replies</th><th>Clicks</th><th>Cal</th><th>Eng%</th></tr></thead><tbody>' +
    te.slice(0, 10).map(function(r) {
      var engRate = r.count ? Math.round(((r.clicks + r.replies + r.calendar) / r.count) * 100) : 0;
      return '<tr><td><strong>' + esc(r.label) + '</strong></td><td>' + r.count + '</td><td>' + r.replies + '</td><td>' + r.clicks + '</td><td>' + r.calendar + '</td><td>' + engRate + '%</td></tr>';
    }).join("") +
    '</tbody></table>';

  // Hot leads table
  const hot = [...leads].sort((a, b) => (b.totalScore || b.score || 0) - (a.totalScore || a.score || 0)).filter(l => (l.priority || "").includes("High")).slice(0, 10);
  if (hot.length) {
    document.getElementById("dashHotTable").innerHTML = `<table class="data-table"><thead><tr><th>Name</th><th>Company</th><th>Score</th><th>Priority</th><th>Booking</th><th>Next Step</th><th>Campaign</th></tr></thead><tbody>
      ${hot.map(l => `<tr class="lead-row" data-id="${l.id}"><td><strong>${esc(l.fullName)}</strong><br><small>${esc(l.email)}</small></td><td>${esc(l.company)}</td><td>${scorePill(l.totalScore || l.score)}</td><td>${priorityBadge(l.priority)}</td><td>${bookingBadge(l)}</td><td>${esc(l.next)}</td><td>${esc(l.campaign).slice(0, 25)}</td></tr>`).join("")}
    </tbody></table>`;
    document.getElementById("dashHotTable").querySelectorAll(".lead-row").forEach(r => r.addEventListener("click", () => openContactDrawer(r.dataset.id)));
  } else {
    document.getElementById("dashHotTable").innerHTML = `<div class="empty-state"><p>No high-priority leads yet. Sync data to populate.</p></div>`;
  }

  document.getElementById("dashResync").addEventListener("click", e => { e.preventDefault(); sync(); });
  v.querySelectorAll(".dash-range-btn").forEach(b => b.addEventListener("click", () => { S._dashRange = Number(b.dataset.range); pgDashboard(v); }));
  // no filters on dashboard
}

// ═══════════════════════════════════════════════════════════
// PAGE: Campaigns
// ═══════════════════════════════════════════════════════════
function pgCampaigns(v) {
  const camps = S.campaigns;
  if (!camps.length) { v.innerHTML = `<div class="empty-state"><h3>No campaigns loaded</h3><p>Click Sync to load from Lemlist</p><button class="btn btn-primary" onclick="sync()">Sync Now</button></div>`; return; }

  v.innerHTML = `
    <div class="kpi-row">
      ${kpiCard("Active Campaigns", fmt(camps.filter(c => c.status !== "Archived" && c.campaignStatus !== "Archived").length), `of ${camps.length} total`, "blue")}
      ${kpiCard("Total Leads", fmt(sum(camps, "leads")), "", "green")}
      ${kpiCard("Total Replies", fmt(sum(camps, "replies")), "", "yellow")}
      ${kpiCard("Calendar Clicks", fmt(sum(camps, "calendarClicks")), "", "red")}
    </div>
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px">
        <h3>All Campaigns</h3>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input class="form-input" id="campSearch" placeholder="Search campaigns…" style="width:200px;font-size:12px" />
          ${multiSelectDropdown("campTrackFilter", "All Tracks", TRACKS, S._campTrackFilter || [])}
          ${multiSelectDropdown("campStatusFilter", "All Statuses", ["Running", "Paused", "Archived", "Draft"], S._campStatusFilter || [])}
          <button class="btn btn-ghost btn-sm" id="campClearFilters" style="font-size:11px">Clear</button>
          <button class="btn btn-secondary btn-sm" onclick="exportCampaigns()">⬇ Export</button>
        </div>
      </div>
      <div id="campTable"></div>
    </div>`;

  function filterCampaigns() {
    const q = (document.getElementById("campSearch")?.value || "").toLowerCase();
    const trackF = getMultiSelectValues("campTrackFilter");
    const statusF = getMultiSelectValues("campStatusFilter");
    S._campTrackFilter = trackF;
    S._campStatusFilter = statusF;
    let filtered = camps;
    if (q) filtered = filtered.filter(c => c.name.toLowerCase().includes(q));
    if (trackF.length) filtered = filtered.filter(c => trackF.includes(c.track));
    if (statusF.length) filtered = filtered.filter(c => statusF.some(s => (c.campaignStatus || c.status || "").toLowerCase().includes(s.toLowerCase())));
    renderCampaignTable(filtered);
  }
  renderCampaignTable(camps);
  document.getElementById("campSearch").addEventListener("input", filterCampaigns);
  document.querySelectorAll("[id^='campTrackFilter'] .ms-cb, [id^='campStatusFilter'] .ms-cb").forEach(cb => cb.addEventListener("change", filterCampaigns));
  initMultiSelects();
  document.getElementById("campClearFilters").addEventListener("click", () => { S._campTrackFilter = []; S._campStatusFilter = []; pgCampaigns(v); });
}

function renderCampaignTable(camps) {
  const sorted = [...camps].sort((a, b) => {
    const aEng = a.leads ? ((a.replies||0)+(a.clicks||0)+(a.calendarClicks||0))/a.leads*100 : 0;
    const bEng = b.leads ? ((b.replies||0)+(b.clicks||0)+(b.calendarClicks||0))/b.leads*100 : 0;
    return bEng - aEng;
  });
  document.getElementById("campTable").innerHTML = `<table class="data-table"><thead><tr>
    <th>Campaign</th><th>Track</th><th>Status</th><th>Leads</th><th>Opens</th><th>Clicks</th><th>Replies</th><th>Calendar</th><th>Eng%</th><th>ICP%</th><th></th>
  </tr></thead><tbody>
    ${sorted.map(c => {
      const cl = S.leads.filter(l => l.campaignId === c.id);
      const engRate = c.leads ? Math.round(((c.replies||0)+(c.clicks||0)+(c.calendarClicks||0))/c.leads*100) : 0;
      const icpCount = cl.filter(l => { const cat = classifyTitle(l.title || "", c.track); return cat !== "Other" && cat !== "No Title"; }).length;
      const icpRate = cl.length ? Math.round(icpCount/cl.length*100) : 0;
      return `<tr class="camp-row" data-id="${c.id}">
      <td><strong>${esc(c.name)}</strong></td>
      <td><span class="badge badge-blue">${esc(c.track)}</span></td>
      <td>${stageBadge(c.campaignStatus || c.status)}</td>
      <td>${fmt(c.leads)}</td>
      <td>${fmt(c.opens)}</td><td>${fmt(c.clicks)}</td><td>${fmt(c.replies)}</td><td>${fmt(c.calendarClicks)}</td>
      <td><strong>${engRate}%</strong></td>
      <td>${icpRate}%</td>
      <td><button class="btn btn-ghost btn-sm camp-dive-btn" data-id="${c.id}" style="font-size:11px;white-space:nowrap">🔍 Deep Dive</button></td>
    </tr>`;
    }).join("")}
  </tbody></table>`;

  document.getElementById("campTable").querySelectorAll(".camp-row").forEach(r => {
    r.addEventListener("click", e => {
      if (e.target.closest(".camp-dive-btn")) return;
      const camp = S.campaigns.find(c => c.id === r.dataset.id);
      if (camp) openCampaignDrawer(camp);
    });
  });
  document.getElementById("campTable").querySelectorAll(".camp-dive-btn").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const camp = S.campaigns.find(c => c.id === btn.dataset.id);
      if (camp) openCampaignDeepDive(camp);
    });
  });
}

function openCampaignDrawer(camp) {
  const campLeads = S.leads.filter(l => l.campaignId === camp.id);
  openDrawer(camp.name, `
    <div class="form-stack">
      <div class="kpi-row" style="margin-bottom:12px">
        ${kpiCard("Leads", fmt(camp.leads), "", "blue")}
        ${kpiCard("Score", fmt(camp.score || 0), "", "green")}
      </div>
      <h4>Details</h4>
      <table class="detail-table">
        <tr><td>Track</td><td>${esc(camp.track)}</td></tr>
        <tr><td>Status</td><td>${esc(camp.campaignStatus || camp.status)}</td></tr>
        <tr><td>Opens</td><td>${fmt(camp.opens)}</td></tr>
        <tr><td>Clicks</td><td>${fmt(camp.clicks)} (${fmt(camp.botClicks)} bot)</td></tr>
        <tr><td>Replies</td><td>${fmt(camp.replies)}</td></tr>
        <tr><td>Calendar</td><td>${fmt(camp.calendarClicks)}</td></tr>
        <tr><td>Action</td><td>${esc(camp.action)}</td></tr>
        ${camp.topContent ? `<tr><td>Top Content</td><td><a href="${esc(camp.topContent)}" target="_blank">${esc(camp.topContent).slice(0, 50)}</a></td></tr>` : ""}
      </table>
      <h4 style="margin-top:16px">All Titles in Campaign (Data Quality)</h4>
      ${(() => {
        const tbt = titleBreakdownByTrack(campLeads);
        const trackKey = String(camp.track || "").toLowerCase().includes("mission") ? "mission"
          : String(camp.track || "").toLowerCase().includes("partner") ? "partner" : "commercial";
        const td = tbt[trackKey];
        let icpCount = 0;
        const rows = td.titles.map(([title, count]) => {
          const cat = classifyTitle(title === "(No Title)" ? "" : title, camp.track);
          const isIcp = cat !== "Other" && cat !== "No Title";
          if (isIcp) icpCount += count;
          const bg = title === "(No Title)" ? ' style="background:#fff3f3"' : isIcp ? ' style="background:#f0fff0"' : '';
          return '<tr' + bg + '><td>' + esc(title) + '</td><td>' + count + '</td><td>' + pct(count, td.total) + '</td><td>' + (isIcp ? '<span class="badge badge-green">ICP</span>' : '') + '</td></tr>';
        });
        return '<div style="margin-bottom:8px;font-size:12px;color:var(--text-secondary)"><strong>ICP Match: ' + pct(icpCount, td.total) + '</strong> (' + icpCount + ' of ' + td.total + ' contacts)</div>' +
          '<div style="max-height:300px;overflow-y:auto"><table class="data-table"><thead><tr><th>Title</th><th>#</th><th>%</th><th></th></tr></thead><tbody>' +
          rows.join("") +
          '<tr style="font-weight:600;border-top:2px solid var(--border)"><td>Total</td><td>' + td.total + '</td><td>100%</td><td></td></tr>' +
          '</tbody></table></div>';
      })()}

      <h4 style="margin-top:16px">Title Engagement</h4>
      ${(() => {
        const te = titleEngagement(campLeads, camp.track);
        return `<table class="data-table"><thead><tr><th>Title</th><th>#</th><th>Opens</th><th>Clicks</th><th>Replies</th><th>Cal</th><th>Avg Score</th></tr></thead><tbody>
          ${te.slice(0, 12).map(r => `<tr><td>${esc(r.label)}</td><td>${r.count}</td><td>${r.opens}</td><td>${r.clicks}</td><td>${r.replies}</td><td>${r.calendar}</td><td>${scorePill(r.avgScore)}</td></tr>`).join("")}
        </tbody></table>`;
      })()}

      <h4 style="margin-top:16px">Leads in Campaign (${campLeads.length})</h4>
      ${campLeads.length ? `<table class="data-table"><thead><tr><th>Name</th><th>Title</th><th>Score</th><th>Priority</th></tr></thead><tbody>
        ${campLeads.sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0)).slice(0, 20).map(l => `<tr class="lead-row" data-id="${l.id}"><td>${esc(l.fullName)}</td><td style="font-size:11px">${esc(l.title || "—")}</td><td>${scorePill(l.totalScore || l.score)}</td><td>${priorityBadge(l.priority)}</td></tr>`).join("")}
      </tbody></table>` : `<p class="text-muted">No leads</p>`}
    </div>`);
}

// ═══════════════════════════════════════════════════════════
// PAGE: Contacts (CRM-style)
// ═══════════════════════════════════════════════════════════
function pgContacts(v) {
  const { leads: pageLeads, total, pages } = paginatedLeads();
  const allCampaigns = unique(S.leads, "campaign");

  v.innerHTML = `
    <div style="display:flex;gap:0;height:calc(100vh - 80px)">
      <div id="ctFilterPanel" class="filter-side-panel" style="display:${S.advFilterOpen ? "block" : "none"}">
        <div class="fsp-header">
          <strong>Filters</strong>
          <button id="ctFilterClose" style="border:none;background:none;font-size:18px;cursor:pointer;color:var(--text-muted)">&times;</button>
        </div>
        <div class="fsp-body" id="ctAdvPanel"></div>
      </div>
      <div style="flex:1;overflow-y:auto;padding:0 4px">
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap">
          <input class="form-input" id="ctSearch" placeholder="Search name, email, company…" value="${esc(S.filters.search)}" style="width:220px;font-size:12px" />
          <button class="btn btn-secondary btn-sm" id="ctFilterToggle" style="font-size:12px">☰ Filters${S.advFilters.length ? " (" + S.advFilters.length + ")" : ""}</button>
          <span id="ctCount" style="color:var(--text-muted);font-size:12px">${fmt(total)} contacts</span>
          <span style="flex:1"></span>
          <button class="btn btn-sm" id="ctEnrichBtn" style="font-size:11px;background:var(--accent);color:#fff">🔍 Enrich Missing Titles</button>
          <button class="btn btn-primary btn-sm" id="addContactBtn">+ Add Contact</button>
          <button class="btn btn-secondary btn-sm" onclick="exportContacts()">⬇ Export</button>
        </div>
        ${advFilterChips()}
        <div class="card">
          <div class="table-wrap" id="ctTableWrap"></div>
          <div class="pagination" id="ctPagination"></div>
        </div>
      </div>
    </div>`;

  renderContactTable(pageLeads);
  renderPagination(pages, total);

  function updateContactsView() {
    S.contactPage = 1;
    const { leads: pl, total: t, pages: pg } = paginatedLeads();
    renderContactTable(pl);
    renderPagination(pg, t);
    const countEl = document.getElementById("ctCount");
    if (countEl) countEl.textContent = fmt(t) + " contacts";
  }
  document.getElementById("ctSearch")?.addEventListener("input", (e) => {
    S.filters.search = (e.target.value || "").toLowerCase();
    updateContactsView();
  });
  document.getElementById("ctFilterToggle")?.addEventListener("click", () => {
    S.advFilterOpen = !S.advFilterOpen;
    const panel = document.getElementById("ctFilterPanel");
    if (panel) { panel.style.display = S.advFilterOpen ? "block" : "none"; }
    if (S.advFilterOpen) renderAdvFilterPanel("ct");
  });
  document.getElementById("ctFilterClose")?.addEventListener("click", () => {
    S.advFilterOpen = false;
    document.getElementById("ctFilterPanel").style.display = "none";
  });
  if (S.advFilterOpen) renderAdvFilterPanel("ct");
  document.getElementById("addContactBtn").addEventListener("click", openAddContactForm);
  document.getElementById("ctEnrichBtn").addEventListener("click", bulkEnrichMissing);
}

function openAddContactForm() {
  const cols = getSalesColumns();
  const types = getPipeTypes();
  const drawer = document.getElementById("leadDrawer");
  drawer.innerHTML = `
    <div style="padding:20px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
        <h2 style="margin:0;font-size:18px">+ Add Contact</h2>
        <button class="btn btn-ghost" onclick="document.getElementById('leadDrawer').classList.remove('open')">✕</button>
      </div>
      <p style="color:var(--text-secondary);font-size:12px;margin-bottom:16px">Add a contact manually (e.g., from events, referrals, or campaigns outside Lemlist).</p>
      <div class="form-stack" style="display:flex;flex-direction:column;gap:10px">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <label style="font-size:12px">First Name *<input class="form-input" id="mc_first" placeholder="First name" required></label>
          <label style="font-size:12px">Last Name *<input class="form-input" id="mc_last" placeholder="Last name" required></label>
        </div>
        <label style="font-size:12px">Email *<input class="form-input" id="mc_email" placeholder="email@company.com" type="email" required></label>
        <label style="font-size:12px">Company<input class="form-input" id="mc_company" placeholder="Company name"></label>
        <label style="font-size:12px">Job Title<input class="form-input" id="mc_title" placeholder="e.g., Chief People Officer"></label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <label style="font-size:12px">Phone<input class="form-input" id="mc_phone" placeholder="Phone number"></label>
          <label style="font-size:12px">LinkedIn<input class="form-input" id="mc_linkedin" placeholder="LinkedIn URL"></label>
        </div>
        <label style="font-size:12px">Source / Campaign
          <input class="form-input" id="mc_source" placeholder="e.g., Webinar, Referral, LinkedIn DM">
        </label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <label style="font-size:12px">Sales Column
            <select class="form-input" id="mc_salesCol">
              <option value="">— Not in sales pipeline —</option>
              ${cols.map(c => `<option>${c}</option>`).join("")}
            </select>
          </label>
          <label style="font-size:12px">Pipeline Type
            <select class="form-input" id="mc_pipeType">
              <option value="">— Select —</option>
              ${types.map(t => `<option>${t}</option>`).join("")}
            </select>
          </label>
        </div>
        <label style="font-size:12px">Notes<textarea class="form-textarea" id="mc_notes" rows="3" placeholder="Any context about this contact…"></textarea></label>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn btn-primary" id="mc_save">Save Contact</button>
          <button class="btn btn-ghost" onclick="document.getElementById('leadDrawer').classList.remove('open')">Cancel</button>
        </div>
      </div>
    </div>`;
  drawer.classList.add("open");

  document.getElementById("mc_save").addEventListener("click", () => {
    const first = document.getElementById("mc_first").value.trim();
    const last = document.getElementById("mc_last").value.trim();
    const email = document.getElementById("mc_email").value.trim();
    if (!first || !last || !email) { toast("First name, last name, and email are required", "danger"); return; }
    if (S.leads.find(l => l.email === email)) { toast("A contact with this email already exists", "danger"); return; }

    const id = "manual_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
    const lead = {
      id, email, firstName: first, lastName: last, fullName: first + " " + last,
      company: document.getElementById("mc_company").value.trim(),
      title: document.getElementById("mc_title").value.trim(),
      phone: document.getElementById("mc_phone").value.trim(),
      linkedin: document.getElementById("mc_linkedin").value.trim(),
      campaign: document.getElementById("mc_source").value.trim() || "Manual",
      campaignId: "manual",
      track: "Commercial",
      opens: 0, clicks: 0, replies: 0, botClicks: 0, score: 0, totalScore: 0,
      priority: "Low", stage: "New", events: [], bounced: false, calendar: false,
      owner: S.user?.email || "", createdAt: new Date().toISOString(),
      latest: "Manually added", latestActivityDate: new Date().toISOString(),
      next: "Reach out", _manual: true
    };
    S.leads.push(lead);

    const store = {};
    const salesCol = document.getElementById("mc_salesCol").value;
    const pipeType = document.getElementById("mc_pipeType").value;
    const notes = document.getElementById("mc_notes").value.trim();
    if (salesCol) store.salesColumn = salesCol;
    if (pipeType) store.pipelineType = pipeType;
    if (notes) store.notes = notes;
    if (Object.keys(store).length) { S.store[id] = store; saveStore(); }

    // Persist manual contacts
    const manualContacts = JSON.parse(localStorage.getItem("pie_manual_contacts") || "[]");
    manualContacts.push(lead);
    localStorage.setItem("pie_manual_contacts", JSON.stringify(manualContacts));

    toast(`${lead.fullName} added successfully`, "success");
    drawer.classList.remove("open");
    renderPage();
  });
}

function renderContactTable(leads) {
  const wrap = document.getElementById("ctTableWrap");
  wrap.innerHTML = `<table class="data-table" id="ctTable"><thead><tr>
    ${thSort("Name", "fullName")}${thSort("Title", "title")}${thSort("Company", "company")}
    <th>Size</th>
    ${thSort("Score", "score")}${thSort("Priority", "priority")}${thSort("Stage", "stage")}
    ${thSort("Opens", "opens")}${thSort("Clicks", "clicks")}${thSort("Replies", "replies")}
    <th>Booking</th><th>Form</th><th>Campaign</th><th>Latest</th>
  </tr></thead><tbody>
    ${leads.length ? leads.map(l => `<tr class="lead-row" data-id="${l.id}">
      <td><strong>${esc(l.fullName)}</strong><br><small>${esc(l.email)}</small></td>
      <td>${esc(l.title)}</td><td>${esc(l.company)}</td>
      <td style="font-size:11px">${esc(getCompanySize(l) || "—")}</td>
      <td>${scorePill(l.totalScore || l.score)}</td><td>${priorityBadge(l.priority)}</td><td>${stageBadge(l.stage)}</td>
      <td>${fmt(l.opens)}</td><td>${fmt(l.clicks)}</td><td>${fmt(l.replies)}</td>
      <td>${bookingBadge(l)}</td>
      <td>${formBadge(l)}</td>
      <td title="${esc(l.campaign)}">${esc((l.campaign || "").slice(0, 20))}</td>
      <td title="${l.latestActivityDate}">${ago(l.latestActivityDate)}</td>
    </tr>`).join("") : `<tr><td colspan="14"><div class="empty-state"><p>No contacts match your filters</p></div></td></tr>`}
  </tbody></table>`;

  wireTableSort(document.getElementById("ctTable"));
  wrap.onclick = e => {
    const row = e.target.closest(".lead-row");
    if (row && row.dataset.id) openContactDrawer(row.dataset.id);
  };
}

function renderPagination(pages, total) {
  const pg = document.getElementById("ctPagination");
  if (pages <= 1) { pg.innerHTML = ""; return; }
  let btns = "";
  btns += `<button class="btn btn-ghost btn-sm" ${S.contactPage <= 1 ? "disabled" : ""} data-pg="${S.contactPage - 1}">← Prev</button>`;
  const start = Math.max(1, S.contactPage - 2), end = Math.min(pages, S.contactPage + 2);
  for (let i = start; i <= end; i++) btns += `<button class="btn ${i === S.contactPage ? "btn-primary" : "btn-ghost"} btn-sm" data-pg="${i}">${i}</button>`;
  btns += `<button class="btn btn-ghost btn-sm" ${S.contactPage >= pages ? "disabled" : ""} data-pg="${S.contactPage + 1}">Next →</button>`;
  pg.innerHTML = `<div style="display:flex;gap:4px;align-items:center;justify-content:center;padding:12px">${btns}</div>`;
  pg.querySelectorAll("[data-pg]").forEach(b => b.addEventListener("click", () => {
    S.contactPage = Number(b.dataset.pg);
    renderPage();
  }));
}

// ── Contact drawer ──
function openContactDrawer(id) {
  const lead = S.leads.find(l => l.id === id);
  if (!lead) return;
  const bf = buyerFitScore(lead.title, lead.track, lead.industry);
  const eng = engagementScore(lead);
  const actions = (S.store[id]?.actions || []).slice(-10).reverse();

  openDrawer(lead.fullName, `
    <div class="form-stack">
      <div class="kpi-row">
        ${kpiCard("Total Score", fmt(lead.totalScore || lead.score), "Engagement + ICP fit", (lead.totalScore || lead.score) >= 70 ? "green" : (lead.totalScore || lead.score) >= 35 ? "yellow" : "blue")}
        ${kpiCard("Engagement", fmt(lead.score), `Opens ${lead.opens} · Clicks ${lead.clicks} · Replies ${lead.replies}`, "green")}
        ${kpiCard("Buyer Fit", fmt(bf), `Title: ${bf > 0 ? "Match" : "No match"}`, bf > 0 ? "green" : "red")}
      </div>
      <p style="font-size:12px;color:var(--text-muted);margin:-8px 0 8px">Track: ${esc(lead.track || "Commercial")} · Industry: ${esc(lead.industry || "Unknown")}</p>

      <h4>Contact Info</h4>
      <table class="detail-table">
        <tr><td>Email</td><td>${lead.email ? `<a href="mailto:${esc(lead.email)}">${esc(lead.email)}</a>` : "—"}</td></tr>
        <tr><td>Title</td><td>${esc(lead.title) || "—"}</td></tr>
        <tr><td>Company</td><td>${esc(lead.company) || "—"}</td></tr>
        <tr><td>Domain</td><td>${lead.domain ? `<a href="https://${esc(lead.domain)}" target="_blank">${esc(lead.domain)}</a>` : "—"}</td></tr>
        <tr><td>LinkedIn</td><td>${lead.linkedin ? `<a href="${esc(lead.linkedin)}" target="_blank">View Profile</a>` : "—"}</td></tr>
        <tr><td>Phone</td><td>${esc(lead.phone) || `<button class="btn btn-ghost btn-sm" onclick="enrichPhone('${esc(id)}')">Enrich via Apollo</button>`}</td></tr>
        <tr><td>Location</td><td>${esc(lead.location) || "—"}</td></tr>
        <tr><td>Industry</td><td>${esc(lead.industry) || "—"}</td></tr>
      </table>

      <h4>Engagement</h4>
      <table class="detail-table">
        <tr><td>Priority</td><td>${priorityBadge(lead.priority)}</td></tr>
        <tr><td>Stage</td><td>
          <select class="form-select" onchange="setOverride('${esc(id)}','stage',this.value);renderPage()">
            ${STAGES.map(s => `<option${lead.stage === s ? " selected" : ""}>${s}</option>`).join("")}
          </select>
        </td></tr>
        <tr><td>Next Step</td><td>${esc(lead.next)}</td></tr>
        <tr><td>Campaign</td><td>${esc(lead.campaign)}</td></tr>
        <tr><td>Track</td><td>${esc(lead.track)}</td></tr>
        <tr><td>Opens</td><td>${fmt(lead.opens)}</td></tr>
        <tr><td>Clicks</td><td>${fmt(lead.clicks)} (${fmt(lead.botClicks)} bot)</td></tr>
        <tr><td>Replies</td><td>${fmt(lead.replies)}</td></tr>
        <tr><td>Calendar</td><td>${lead.calendar ? "✓ Clicked" : "No"}</td></tr>
        <tr><td>Form Submitted</td><td>${(S.store[id]?._formSubmissions || []).length ? (S.store[id]._formSubmissions.map(f => '<span class="badge" style="background:#8e44ad;color:#fff;font-size:10px;margin:2px">📋 ' + esc(f.formName) + '</span> <small>' + new Date(f.submittedAt).toLocaleDateString() + '</small>').join('<br>')) : 'No'} <button class="btn btn-ghost btn-sm" style="font-size:10px;margin-left:4px" onclick="markFormSubmitted('${esc(id)}')">+ Add form</button></td></tr>
        <tr><td>Zoho CRM</td><td>${(S.store[id] || {})._pushedToZoho ? '<span class="badge badge-green">✓ Pushed to ' + esc((S.store[id] || {})._zohoPipeline || "Zoho") + '</span>' : lead.replies > 0 ? '<button class="btn btn-sm" style="background:#e74c3c;color:#fff;font-size:10px" onclick="pushReplyToZoho(S.leads.find(l=>l.id===\'' + lead.id + '\'));setTimeout(()=>openContactDrawer(\'' + lead.id + '\'),1000)">🚀 Push to Zoho</button>' : '<span style="color:var(--text-muted);font-size:11px">No reply yet</span>'}</td></tr>
        ${lead.calendar ? `<tr><td>Booking Status</td><td>${lead._bookedMeeting
          ? '<span class="badge badge-green">Booked</span> · ' + esc(lead._bookedMeeting) + ' <button class="btn btn-ghost btn-sm" onclick="setOverride(\'' + esc(id) + '\',\'bookedMeeting\',\'\');openContactDrawer(\'' + esc(id) + '\')">Clear</button>'
          : '<span class="badge badge-red">Not booked</span> <button class="btn btn-ghost btn-sm" onclick="markAsBooked(\'' + esc(id) + '\')">Mark as booked</button>'}</td></tr>` : ""}
        <tr><td>Latest</td><td>${esc(lead.latest)} · ${ago(lead.latestActivityDate)}</td></tr>
      </table>

      <h4>Owner</h4>
      <input class="form-input" value="${esc(lead.owner)}" onchange="setOverride('${esc(id)}','owner',this.value)" placeholder="Assign owner…" />

      <h4>Sales Pipeline</h4>
      <div style="display:flex;gap:8px;margin-bottom:8px">
        <select class="form-input" style="flex:1" onchange="setPipeField('${esc(id)}','salesColumn',this.value)">
          <option value="">— Not in sales pipeline —</option>
          ${getSalesColumns().map(c => `<option${(S.store[id] && S.store[id].salesColumn) === c ? " selected" : ""}>${c}</option>`).join("")}
        </select>
        <select class="form-input" style="flex:1" onchange="setPipeField('${esc(id)}','pipelineType',this.value)">
          <option value="">Type…</option>
          ${getPipeTypes().map(t => `<option${(S.store[id] && S.store[id].pipelineType) === t ? " selected" : ""}>${t}</option>`).join("")}
        </select>
      </div>
      <textarea class="form-textarea" rows="2" onchange="setPipeField('${esc(id)}','pipeNote',this.value)" placeholder="Pipeline note (visible on card)…">${esc((S.store[id] && S.store[id].pipeNote) || "")}</textarea>
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px">
        ${getSalesTags().map(t => {
          const active = ((S.store[id] && S.store[id].salesTags) || []).includes(t.id);
          return `<button class="btn btn-sm" style="font-size:10px;padding:2px 8px;border-radius:12px;background:${active ? t.color : 'var(--bg-secondary)'};color:${active ? '#fff' : 'var(--text-secondary)'};border:1px solid ${active ? t.color : 'var(--border)'}" onclick="toggleSalesTag('${esc(id)}','${t.id}')">${esc(t.label)}</button>`;
        }).join("")}
      </div>

      <h4>Log Call Outcome</h4>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">
        ${getCallOutcomes().map(o => `<button class="btn btn-sm ${getOutcomeStyle(o)}" onclick="quickLogOutcome('${esc(id)}','${esc(o)}')">${o}</button>`).join("")}
      </div>

      <h4>Notes</h4>
      <textarea class="form-textarea" rows="3" onchange="setOverride('${esc(id)}','notes',this.value)" placeholder="Add notes…">${esc(lead.userNotes || "")}</textarea>

      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">
        ${lead.replies > 0 ? '<span class="badge" style="background:#27ae60;color:#fff;padding:4px 10px;border-radius:12px;font-size:11px">💬 Replied (' + lead.replies + ')</span>' : ""}
        ${lead.clicks > 0 ? '<span class="badge" style="background:#2980b9;color:#fff;padding:4px 10px;border-radius:12px;font-size:11px">🔗 Clicked (' + lead.clicks + ')</span>' : ""}
        ${lead.linkedinAccepted ? '<span class="badge" style="background:#0077B5;color:#fff;padding:4px 10px;border-radius:12px;font-size:11px">🤝 LinkedIn Connected</span>' : ""}
        ${lead.calendar ? '<span class="badge" style="background:#e67e22;color:#fff;padding:4px 10px;border-radius:12px;font-size:11px">📅 Calendar Click</span>' : ""}
        ${(S.store[lead.id]?._formSubmissions || []).length ? '<span class="badge" style="background:#8e44ad;color:#fff;padding:4px 10px;border-radius:12px;font-size:11px">📋 Form (' + (S.store[lead.id]._formSubmissions || []).length + ')</span>' : ""}
        ${lead.opens > 0 ? '<span class="badge" style="background:#95a5a6;color:#fff;padding:4px 10px;border-radius:12px;font-size:11px">📧 Opened (' + lead.opens + ')</span>' : ""}
      </div>
      <h4>Activity Timeline (${(lead.events || []).length} events)</h4>
      <div class="timeline">
        ${(lead.events || []).slice(-15).reverse().map(ev => `
          <div class="timeline-item">
            <div class="timeline-dot"></div>
            <div class="timeline-content">
              <strong>${esc(ev.type)}</strong> ${ev.bot ? '<span class="badge badge-gray">Bot</span>' : ""} ${ev.qualifiedClick ? '<span class="badge badge-green">Qualified</span>' : ""}
              <br><small>${shortDate(ev.date)} · ${esc(ev.campaign || "")}</small>
              ${ev.url ? `<br><a href="${esc(ev.url)}" target="_blank" style="font-size:11px">${esc(ev.url).slice(0, 60)}</a>` : ""}
            </div>
          </div>`).join("")}
      </div>

      ${actions.length ? `<h4>Logged Actions</h4>${actions.map(a => `<div style="padding:6px 0;border-bottom:1px solid var(--border)"><strong>${esc(a.type)}</strong>${a.outcome ? ` <span class="badge ${getOutcomeBadge(a.outcome)}">${esc(a.outcome)}</span>` : ""} · ${shortDate(a.date)}<br><small>${esc(a.notes)}</small></div>`).join("")}` : ""}

      <div id="leadIntelSection"></div>

      <div style="padding-top:12px;display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary btn-sm" onclick="openModal('Log Action',logActionForm('${esc(id)}'))">Log Action</button>
        <button class="btn btn-secondary btn-sm" onclick="enrichPhone('${esc(id)}')">Enrich Phone</button>
        <button class="btn btn-secondary btn-sm" id="btnLeadIntel" onclick="fetchLeadIntel('${esc(id)}')">Lead Intelligence</button>
        <button class="btn btn-secondary btn-sm" id="btnLeadMagnet" onclick="fetchLeadIntel('${esc(id)}', true)" style="display:none">Generate Lead Magnet</button>
        <button class="btn btn-sm" style="background:#6C5CE7;color:#fff;border:none" onclick="openPushToLemlist('${esc(id)}')">Push to Lemlist</button>
      </div>
    </div>`);

  // Auto-render cached intel if available
  if (lead._intel) {
    setTimeout(() => fetchLeadIntel(id), 50);
  }
}

async function openPushToLemlist(leadId) {
  const lead = S.leads.find(l => l.id === leadId);
  if (!lead || !lead.email) { toast("Lead has no email address", "danger"); return; }
  const campaigns = S.campaigns.filter(c => c.status !== "Archived");
  const opts = campaigns.map(c => '<option value="' + esc(c.id) + '">' + esc(c.name) + ' (' + c.status + ')</option>').join("");
  openModal("Push to Lemlist Campaign",
    '<div class="form-stack">' +
    '<p style="margin:0 0 8px;font-size:13px">Push <strong>' + esc(lead.fullName) + '</strong> (' + esc(lead.email) + ') to a Lemlist campaign:</p>' +
    '<select class="form-select" id="pushCampaignId" style="width:100%"><option value="">Select a campaign…</option>' + opts + '</select>' +
    '<div style="margin-top:12px;display:flex;gap:8px">' +
    '<button class="btn btn-primary" onclick="doPushToLemlist(\'' + esc(leadId) + '\')">Push Lead</button>' +
    '<button class="btn btn-secondary" onclick="closeModal()">Cancel</button></div>' +
    '<div id="pushResult" style="margin-top:8px"></div></div>');
}

async function doPushToLemlist(leadId) {
  const lead = S.leads.find(l => l.id === leadId);
  if (!lead) return;
  const campaignId = document.getElementById("pushCampaignId").value;
  if (!campaignId) { toast("Select a campaign first", "danger"); return; }
  const resultEl = document.getElementById("pushResult");
  resultEl.innerHTML = '<p style="color:var(--text-muted)">Pushing…</p>';
  try {
    const res = await fetch("/api/lemlist/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaignId,
        leads: [{ email: lead.email, firstName: lead.firstName, lastName: lead.lastName, company: lead.company, title: lead.title, linkedinUrl: lead.linkedin }]
      })
    });
    const data = await res.json();
    if (data.pushed > 0) {
      resultEl.innerHTML = '<p style="color:#34C38F;font-weight:600">Successfully pushed to campaign!</p>';
      toast(lead.fullName + " added to campaign", "success");
    } else {
      resultEl.innerHTML = '<p style="color:#E53E3E">' + esc(data.results?.[0]?.error || data.error || "Failed to push") + '</p>';
    }
  } catch (err) {
    resultEl.innerHTML = '<p style="color:#E53E3E">Error: ' + esc(err.message) + '</p>';
  }
}

async function enrichPhone(leadId) {
  const lead = S.leads.find(l => l.id === leadId);
  if (!lead) return;
  toast("Enriching via Apollo…", "info");
  try {
    const res = await fetch("/api/apollo/enrich", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: lead.fullName, email: lead.email, company: lead.company, domain: lead.domain })
    });
    const data = await res.json();
    if (data.phone) {
      setOverride(leadId, "phone", data.phone);
      lead.phone = data.phone;
      toast("Phone found: " + data.phone, "success");
    } else {
      toast("No phone number found", "warning");
    }
    if (data.title && !lead.title) lead.title = data.title;
    if (data.linkedin && !lead.linkedin) lead.linkedin = data.linkedin;
    openContactDrawer(leadId);
  } catch (err) {
    toast("Apollo enrichment failed: " + err.message, "danger");
  }
}

async function bulkEnrichMissing() {
  const missing = S.leads.filter(l => {
    const t = String(l.title || "").toLowerCase();
    const sd = S.store[l.id] || {};
    return (!t || t === "unknown" || !sd.employeeCount) && l.email;
  });
  if (!missing.length) { toast("All contacts already have title and company size data", "success"); return; }
  toast(`Enriching ${missing.length} contacts via Apollo…`, "info");
  let enriched = 0, failed = 0;
  for (const lead of missing.slice(0, 50)) {
    try {
      const res = await fetch("/api/apollo/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: lead.fullName, email: lead.email, company: lead.company, domain: lead.domain })
      });
      const data = await res.json();
      if (data.title && (!lead.title || lead.title.toLowerCase() === "unknown")) {
        lead.title = data.title;
        setOverride(lead.id, "title", data.title);
      }
      const ec = data.employeeCount || data.raw?.person?.organization?.estimated_num_employees;
      if (ec) {
        if (!S.store[lead.id]) S.store[lead.id] = {};
        S.store[lead.id].employeeCount = ec;
        lead.employeeCount = ec;
      }
      enriched++;
    } catch { failed++; }
  }
  saveStore();
  toast(`Enriched ${enriched} contacts (${failed} failed). ${missing.length > 50 ? (missing.length - 50) + " remaining." : ""}`, enriched > 0 ? "success" : "warning");
  renderPage();
}

async function fetchLeadIntel(leadId, showMagnet) {
  const lead = S.leads.find(l => l.id === leadId);
  if (!lead) return;
  const section = document.getElementById("leadIntelSection");
  const btn = document.getElementById("btnLeadIntel");

  // Use cached intel if available (skip API call)
  if (lead._intel && !showMagnet) {
    renderLeadIntelHTML(leadId, lead._intel, section);
    if (btn) btn.textContent = "🔄 Refresh Intelligence";
    btn?.addEventListener("click", () => { lead._intel = null; fetchLeadIntel(leadId); }, { once: true });
    return;
  }

  if (btn) btn.disabled = true;
  section.innerHTML = '<div style="padding:16px;text-align:center;color:var(--text-muted)">Fetching intelligence for ' + esc(lead.company || lead.fullName) + '...</div>';

  try {
    const res = await fetch("/api/lead-intel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: lead.fullName, email: lead.email, company: lead.company, domain: lead.domain, title: lead.title, track: lead.track, industry: lead.industry })
    });
    const intel = await res.json();
    if (!res.ok) throw new Error(intel.error || "Failed");

    lead._intel = intel;
    renderLeadIntelHTML(leadId, intel, section);
  } catch (err) {
    section.innerHTML = '<div style="padding:12px;color:red">Intelligence fetch failed: ' + esc(err.message) + '</div>';
  }
  if (btn) btn.disabled = false;
}

function renderLeadIntelHTML(leadId, intel, section) {
    var html = '<h4 style="margin-top:16px;color:var(--primary)">Lead Intelligence</h4>';

    var cp = intel.companyProfile;
    if (cp && !cp.error) {
      html += '<h4 style="margin-top:12px">Company Profile</h4>';
      html += '<table class="detail-table">';
      if (cp.description) html += '<tr><td>About</td><td>' + esc(cp.description) + '</td></tr>';
      if (cp.industry) html += '<tr><td>Industry</td><td>' + esc(cp.industry) + (cp.subIndustry ? ' / ' + esc(cp.subIndustry) : '') + '</td></tr>';
      if (cp.employeeCount) html += '<tr><td>Employees</td><td>' + esc(String(cp.employeeCount)) + '</td></tr>';
      if (cp.revenue) html += '<tr><td>Revenue</td><td>' + esc(String(cp.revenue)) + '</td></tr>';
      if (cp.founded) html += '<tr><td>Founded</td><td>' + esc(String(cp.founded)) + '</td></tr>';
      if (cp.location) html += '<tr><td>HQ</td><td>' + esc(cp.location) + '</td></tr>';
      if (cp.totalFunding) html += '<tr><td>Funding</td><td>' + esc(String(cp.totalFunding)) + (cp.recentFunding ? ' (' + esc(cp.recentFunding) + ')' : '') + '</td></tr>';
      if (cp.linkedin) html += '<tr><td>LinkedIn</td><td><a href="' + esc(cp.linkedin) + '" target="_blank">Company Page</a></td></tr>';
      html += '</table>';
      if (cp.technologies && cp.technologies.length) {
        html += '<div style="margin-top:8px"><strong style="font-size:12px">Technologies:</strong> <span style="font-size:11px">' + cp.technologies.map(function(t) { return esc(String(t)); }).join(", ") + '</span></div>';
      }
    }

    // Lead Profile
    var lp = intel.leadProfile;
    if (lp && !lp.error) {
      html += '<h4 style="margin-top:16px">Lead Profile</h4>';
      html += '<table class="detail-table">';
      if (lp.title) html += '<tr><td>Current Title</td><td>' + esc(lp.title) + '</td></tr>';
      if (lp.headline) html += '<tr><td>Headline</td><td>' + esc(lp.headline) + '</td></tr>';
      if (lp.seniority) html += '<tr><td>Seniority</td><td>' + esc(lp.seniority) + '</td></tr>';
      if (lp.city || lp.country) html += '<tr><td>Location</td><td>' + esc([lp.city, lp.state, lp.country].filter(Boolean).join(", ")) + '</td></tr>';
      if (lp.linkedin) html += '<tr><td>LinkedIn</td><td><a href="' + esc(lp.linkedin) + '" target="_blank">View Profile</a></td></tr>';
      html += '</table>';
      if (lp.employmentHistory && lp.employmentHistory.length) {
        html += '<div style="margin-top:8px"><strong style="font-size:12px">Career History:</strong></div>';
        html += '<div style="font-size:11px;margin-top:4px">';
        lp.employmentHistory.forEach(function(e) {
          html += '<div style="padding:2px 0">' + (e.current ? '<strong>' : '') + esc(e.title || "") + ' at ' + esc(e.company || "") + (e.current ? ' (Current)</strong>' : '') + '</div>';
        });
        html += '</div>';
      }
    }

    // Buying Signals
    var bs = intel.buyingSignals;
    if (bs && bs.length) {
      html += '<h4 style="margin-top:16px;color:var(--primary)">Buying Signals</h4>';
      html += '<div style="margin-bottom:12px">';
      var strengthColors = { high: "badge-red", medium: "badge-yellow", info: "badge-blue" };
      var strengthIcons = { high: "🔥", medium: "⚡", info: "ℹ️" };
      bs.forEach(function(s) {
        var color = strengthColors[s.strength] || "badge-gray";
        var icon = strengthIcons[s.strength] || "";
        html += '<div style="padding:8px 12px;margin-bottom:6px;background:var(--bg-secondary);border-radius:8px;border-left:3px solid ' + (s.strength === "high" ? "var(--danger)" : s.strength === "medium" ? "var(--warning, #d97706)" : "var(--primary)") + '">';
        html += '<div style="display:flex;align-items:center;gap:6px;margin-bottom:3px"><span>' + icon + '</span><strong style="font-size:13px">' + esc(s.label) + '</strong><span class="badge ' + color + '" style="font-size:10px">' + esc(s.strength) + '</span></div>';
        html += '<div style="font-size:12px;color:var(--text-secondary)">' + esc(s.detail) + '</div>';
        html += '</div>';
      });
      html += '</div>';
    }

    // Job Postings
    var jp = intel.jobPostings;
    if (jp && jp.length) {
      html += '<h4 style="margin-top:12px">Open Positions (' + jp.length + ')</h4>';
      html += '<div style="max-height:200px;overflow-y:auto;font-size:12px">';
      jp.forEach(function(j) {
        html += '<div style="padding:4px 0;border-bottom:1px solid var(--border)">';
        html += '<strong>' + esc(j.title) + '</strong>';
        if (j.location) html += ' · ' + esc(j.location);
        if (j.url) html += ' · <a href="' + esc(j.url) + '" target="_blank">View</a>';
        html += '</div>';
      });
      html += '</div>';
    }

    // ICP Fit
    var pf = intel.icpFit;
    if (pf) {
      html += '<h4 style="margin-top:16px;color:var(--primary)">ICP Fit Analysis</h4>';
      if (pf.wellbeingRelevance && pf.wellbeingRelevance.length) {
        html += '<div style="margin-bottom:8px">';
        pf.wellbeingRelevance.forEach(function(r) { html += '<div style="padding:3px 0"><span class="badge badge-green" style="font-size:11px">✓</span> ' + esc(r) + '</div>'; });
        html += '</div>';
      }
      if (pf.suggestedQuestions && pf.suggestedQuestions.length) {
        html += '<div style="margin-top:8px"><strong style="font-size:12px">Discovery Questions:</strong></div>';
        html += '<ol style="font-size:12px;padding-left:18px;margin:4px 0">';
        pf.suggestedQuestions.forEach(function(q) { html += '<li style="padding:2px 0">' + esc(q) + '</li>'; });
        html += '</ol>';
      }
    }

    // Show Lead Magnet button
    html += '<div style="margin-top:12px"><button class="btn btn-primary btn-sm" onclick="showLeadMagnet(\'' + esc(leadId) + '\')">Generate Lead Magnet</button></div>';

    section.innerHTML = html;
}

function showLeadMagnet(leadId) {
  var lead = S.leads.find(function(l) { return l.id === leadId; });
  if (!lead || !lead._intel || !lead._intel.icpFit) { toast("Fetch Lead Intelligence first", "warning"); return; }
  var uc = lead._intel.icpFit.useCaseTemplate;
  if (!uc) return;

  var d = el("div", "form-stack");
  d.innerHTML =
    '<h3 style="color:var(--primary)">' + esc(uc.headline) + '</h3>' +
    '<div class="form-group"><label>Challenge</label><textarea class="form-textarea" id="lmChallenge" rows="4">' + esc(uc.challenge) + '</textarea></div>' +
    '<div class="form-group"><label>Solution</label><textarea class="form-textarea" id="lmSolution" rows="5">' + esc(uc.solution) + '</textarea></div>' +
    '<div class="form-group"><label>Impact</label><textarea class="form-textarea" id="lmImpact" rows="4">' + esc(uc.impact) + '</textarea></div>' +
    '<div class="form-group"><label>Call to Action</label><textarea class="form-textarea" id="lmCta" rows="2">' + esc(uc.callToAction) + '</textarea></div>' +
    '<div style="display:flex;gap:8px"><button class="btn btn-primary btn-sm" id="lmCopy">Copy to Clipboard</button><button class="btn btn-secondary btn-sm" id="lmSave">Save to Notes</button></div>';

  openModal("Lead Magnet — " + esc(lead.company || lead.fullName), d);

  setTimeout(function() {
    document.getElementById("lmCopy")?.addEventListener("click", function() {
      var text = document.getElementById("lmChallenge").value + "\n\n" + document.getElementById("lmSolution").value + "\n\n" + document.getElementById("lmImpact").value + "\n\n" + document.getElementById("lmCta").value;
      navigator.clipboard.writeText(uc.headline + "\n\n" + text).then(function() { toast("Copied to clipboard", "success"); });
    });
    document.getElementById("lmSave")?.addEventListener("click", function() {
      var text = uc.headline + "\n\n" + document.getElementById("lmChallenge").value + "\n\n" + document.getElementById("lmSolution").value + "\n\n" + document.getElementById("lmImpact").value + "\n\n" + document.getElementById("lmCta").value;
      setOverride(leadId, "notes", (lead.userNotes ? lead.userNotes + "\n\n---\n\n" : "") + text);
      lead.userNotes = (lead.userNotes || "") + "\n\n---\n\n" + text;
      toast("Saved to lead notes", "success");
      closeModal();
    });
  }, 0);
}

// ═══════════════════════════════════════════════════════════
// PAGE: Priority Leads (original pipeline kanban)
// ═══════════════════════════════════════════════════════════
function pgPipeline(v) {
  const PIPE_STAGES = ["Qualified", "Prospect", "Engaged", "Aware"];
  const base = filteredLeads();
  const priorityLeads = base.filter(l => l.score > 0 || l.replies > 0 || l.clicks > 0 || l.calendar || (l.priority || "").includes("High") || (l.priority || "").includes("Medium"));
  const stageLeads = {};
  for (const s of PIPE_STAGES) stageLeads[s] = [];
  for (const l of priorityLeads) {
    let mapped = mapToStage(l.stage);
    if (l.replies > 0 && !["Qualified","Prospect"].includes(mapped)) mapped = "Prospect";
    if (["Appointment","Won","Lost","DNC"].includes(mapped)) mapped = "Engaged";
    const target = PIPE_STAGES.includes(mapped) ? mapped : "Engaged";
    stageLeads[target].push(l);
  }
  const totalPipeline = priorityLeads.length;

  v.innerHTML = `
    <div style="display:flex;gap:0;height:calc(100vh - 80px)">
      <div id="pipeFilterPanel" class="filter-side-panel" style="display:${S.advFilterOpen ? "block" : "none"}">
        <div class="fsp-header">
          <strong>Filters</strong>
          <button id="pipeFilterClose" style="border:none;background:none;font-size:18px;cursor:pointer;color:var(--text-muted)">&times;</button>
        </div>
        <div class="fsp-body" id="pipeAdvPanel"></div>
      </div>
      <div style="flex:1;overflow-y:auto;padding:0 4px">
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap">
      <input class="form-input" id="pipeSearch" placeholder="Search name, email, company…" value="${esc(S.filters.search)}" style="width:220px;font-size:12px" />
      <button class="btn btn-secondary btn-sm" id="pipeFilterToggle" style="font-size:12px">☰ Filters${S.advFilters.length ? " (" + S.advFilters.length + ")" : ""}</button>
    </div>
    ${advFilterChips()}
    <div class="card" style="margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div>
          <h3>Priority Leads</h3>
          <small>${fmt(totalPipeline)} priority leads (score &gt; 0 or engaged) out of ${fmt(base.length)} total</small>
        </div>
        <div style="display:flex;gap:12px;align-items:center">
          <div class="kpi-row" style="margin:0;gap:12px">
            ${kpiCard("In Pipeline", fmt(totalPipeline), "", "blue")}
            ${kpiCard("Prospects", fmt(stageLeads["Prospect"]?.length || 0), "Replied leads", "green")}
          </div>
          <button class="btn btn-secondary btn-sm" onclick="exportPipeline()">⬇ Export</button>
        </div>
      </div>
    </div>
    <div class="kanban" id="kanban">
    ${PIPE_STAGES.map(s => `
      <div class="kanban-col" data-stage="${s}">
        <div class="kanban-col-head">
          <span>${s}</span>
          <span class="badge badge-gray">${stageLeads[s].length}</span>
        </div>
        <div class="kanban-cards" data-stage="${s}">
          ${stageLeads[s].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 40).map(l => `
            <div class="kanban-card" draggable="true" data-id="${l.id}">
              <strong>${esc(l.fullName)}</strong>
              <small>${esc(l.company)}</small>
              <div style="margin-top:6px;display:flex;gap:4px;flex-wrap:wrap;align-items:center">
                ${scorePill(l.totalScore || l.score)}
                ${l.replies > 0 ? '<span class="badge" style="background:#27ae60;color:#fff;font-size:9px;padding:1px 5px">💬 Reply</span>' : ""}
                ${l.clicks > 0 ? '<span class="badge" style="background:#2980b9;color:#fff;font-size:9px;padding:1px 5px">🔗 Click</span>' : ""}
                ${l.linkedinAccepted ? '<span class="badge" style="background:#0077B5;color:#fff;font-size:9px;padding:1px 5px">🤝 LinkedIn</span>' : ""}
                ${l.calendar ? '<span class="badge" style="background:#e67e22;color:#fff;font-size:9px;padding:1px 5px">📅 Calendar</span>' : ""}
                ${(S.store[l.id]?._formSubmissions || []).length ? '<span class="badge" style="background:#8e44ad;color:#fff;font-size:9px;padding:1px 5px">📋 Form</span>' : ""}
              </div>
              <small style="color:var(--text-muted)">${esc(l.next)}</small>
            </div>`).join("")}
        </div>
      </div>`).join("")}
  </div>
  </div></div>`;

  // Drag and drop
  const board = document.getElementById("kanban");
  board.querySelectorAll(".kanban-card").forEach(card => {
    card.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", card.dataset.id); card.classList.add("dragging"); });
    card.addEventListener("dragend", () => card.classList.remove("dragging"));
    card.addEventListener("click", () => openContactDrawer(card.dataset.id));
  });
  board.querySelectorAll(".kanban-cards").forEach(col => {
    col.addEventListener("dragover", e => { e.preventDefault(); col.classList.add("drag-over"); });
    col.addEventListener("dragleave", () => col.classList.remove("drag-over"));
    col.addEventListener("drop", e => {
      e.preventDefault();
      col.classList.remove("drag-over");
      const id = e.dataTransfer.getData("text/plain");
      const newStage = col.dataset.stage;
      setOverride(id, "stage", newStage);
      toast(`Moved to ${newStage}`, "success");
      renderPage();
    });
  });
  document.getElementById("pipeSearch")?.addEventListener("input", (e) => {
    S.filters.search = (e.target.value || "").toLowerCase();
    pgPipeline(v);
  });
  document.getElementById("pipeFilterToggle")?.addEventListener("click", () => {
    S.advFilterOpen = !S.advFilterOpen;
    document.getElementById("pipeFilterPanel").style.display = S.advFilterOpen ? "block" : "none";
    if (S.advFilterOpen) renderAdvFilterPanel("pipe");
  });
  document.getElementById("pipeFilterClose")?.addEventListener("click", () => {
    S.advFilterOpen = false;
    document.getElementById("pipeFilterPanel").style.display = "none";
  });
  if (S.advFilterOpen) renderAdvFilterPanel("pipe");
}

// ═══════════════════════════════════════════════════════════
// PAGE: Click Tracker (leads who clicked, assigned for follow-up calls)
// ═══════════════════════════════════════════════════════════
function pgClicks(v) {
  const activeCamp = S._clickCamp || "All";
  const activeOwner = S._clickOwner || "All";
  const activeCategory = S._clickCategory || "All";
  const onlyUnassigned = S._clickUnassigned || false;
  const rangeDays = S._clickRange || 30;
  const cutoff = new Date(Date.now() - rangeDays * 864e5);

  const allClicks = [];
  for (const l of S.leads) {
    for (const ev of (l.events || [])) {
      if (!ev.type || !/click/i.test(ev.type)) continue;
      if (ev.bot) continue;
      if (!ev.qualifiedClick) continue;
      const evDate = ev.date ? new Date(ev.date) : null;
      if (evDate && evDate < cutoff) continue;
      allClicks.push({
        leadId: l.id,
        fullName: l.fullName || "Unknown",
        email: l.email || "",
        company: l.company || "",
        title: l.title || "",
        campaign: ev.campaign || l.campaign || "",
        campaignId: l.campaignId || "",
        url: ev.url || "",
        clickCategory: ev.clickCategory || "Content click",
        date: ev.date || "",
        owner: l.owner || "",
        score: l.totalScore || l.score || 0,
        inSales: Boolean(S.store[l.id]?.salesColumn),
        lead: l
      });
    }
  }

  const campaigns = [...new Set(allClicks.map(c => c.campaign))].filter(Boolean).sort();
  const categories = [...new Set(allClicks.map(c => c.clickCategory))].sort();
  const owners = [...new Set(allClicks.map(c => (c.owner || "").split("@")[0].toLowerCase()).filter(Boolean))].sort();

  let filtered = allClicks;
  if (activeCamp !== "All") filtered = filtered.filter(c => c.campaign === activeCamp);
  if (activeOwner !== "All") filtered = filtered.filter(c => {
    const ow = (c.owner || "").split("@")[0].toLowerCase();
    return activeOwner === "unassigned" ? !ow : ow === activeOwner;
  });
  if (activeCategory !== "All") filtered = filtered.filter(c => c.clickCategory === activeCategory);
  if (onlyUnassigned) filtered = filtered.filter(c => !(c.owner || "").trim());

  filtered.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  const uniqueLeads = new Set(filtered.map(c => c.leadId));
  const calendarCount = filtered.filter(c => c.clickCategory === "Calendar link click").length;
  const linkedinCount = filtered.filter(c => c.clickCategory === "LinkedIn click").length;
  const contentCount = filtered.filter(c => c.clickCategory === "Content click").length;
  const unassignedCount = filtered.filter(c => !(c.owner || "").trim()).length;

  v.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
        <div>
          <h3>Click Tracker</h3>
          <small>${fmt(filtered.length)} qualified clicks from ${fmt(uniqueLeads.size)} leads · ${fmt(unassignedCount)} unassigned</small>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <select class="form-input" id="clickRangeFilter" style="width:auto;padding:6px 10px;font-size:12px">
            ${[{l:"7 Days",d:7},{l:"14 Days",d:14},{l:"30 Days",d:30},{l:"60 Days",d:60},{l:"90 Days",d:90},{l:"All Time",d:9999}]
              .map(r => `<option value="${r.d}"${rangeDays===r.d?" selected":""}>${r.l}</option>`).join("")}
          </select>
          <select class="form-input" id="clickCampFilter" style="width:auto;padding:6px 10px;font-size:12px;max-width:200px">
            <option value="All"${activeCamp==="All"?" selected":""}>All Campaigns</option>
            ${campaigns.map(c => `<option value="${esc(c)}"${activeCamp===c?" selected":""}>${esc(c.length > 30 ? c.slice(0,30)+"…" : c)}</option>`).join("")}
          </select>
          <select class="form-input" id="clickCategoryFilter" style="width:auto;padding:6px 10px;font-size:12px">
            <option value="All"${activeCategory==="All"?" selected":""}>All Types</option>
            ${categories.map(c => `<option value="${esc(c)}"${activeCategory===c?" selected":""}>${esc(c)}</option>`).join("")}
          </select>
          <select class="form-input" id="clickOwnerFilter" style="width:auto;padding:6px 10px;font-size:12px">
            <option value="All"${activeOwner==="All"?" selected":""}>All Owners</option>
            ${owners.map(o => `<option value="${esc(o)}"${activeOwner===o?" selected":""}>${esc(o)}</option>`).join("")}
            <option value="unassigned"${activeOwner==="unassigned"?" selected":""}>Unassigned</option>
          </select>
          <label style="font-size:12px;display:flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="clickUnassignedOnly" ${onlyUnassigned?"checked":""} /> Unassigned only
          </label>
          <button class="btn btn-secondary btn-sm" onclick="exportClickTracker()">⬇ Export CSV</button>
        </div>
      </div>
      <div class="kpi-row" style="margin-top:12px">
        ${kpiCard("Total Clicks", fmt(filtered.length), `${fmt(uniqueLeads.size)} unique leads`, "blue")}
        ${kpiCard("Calendar", fmt(calendarCount), "Booking intent", "red")}
        ${kpiCard("LinkedIn", fmt(linkedinCount), "Profile views", "green")}
        ${kpiCard("Content", fmt(contentCount), "Link clicks", "yellow")}
      </div>
    </div>

    <div class="card">
      <table class="data-table" id="clickTable">
        <thead>
          <tr>
            <th>Lead</th>
            <th>Company</th>
            <th>Campaign</th>
            <th>What They Clicked</th>
            <th>Type</th>
            <th>When</th>
            <th>Score</th>
            <th>Owner</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.slice(0, 200).map(c => {
            const ow = (c.owner || "").split("@")[0];
            const owColor = getOwnerColor(c.owner);
            const urlDisplay = c.url ? (c.url.length > 45 ? c.url.slice(0, 45) + "…" : c.url) : "—";
            const catBadge = c.clickCategory === "Calendar link click" ? "badge-red"
              : c.clickCategory === "LinkedIn click" ? "badge-green"
              : "badge-blue";
            return `<tr class="click-row" data-id="${c.leadId}">
              <td>
                <strong style="cursor:pointer" onclick="openContactDrawer('${esc(c.leadId)}')">${esc(c.fullName)}</strong>
                <br><small style="color:var(--text-secondary)">${esc(c.email)}</small>
                ${c.title ? `<br><small style="color:var(--text-muted)">${esc(c.title)}</small>` : ""}
              </td>
              <td>${esc(c.company)}</td>
              <td><small>${esc(c.campaign.length > 25 ? c.campaign.slice(0,25)+"…" : c.campaign)}</small></td>
              <td>${c.url ? `<a href="${esc(c.url)}" target="_blank" style="font-size:11px;word-break:break-all">${esc(urlDisplay)}</a>` : "—"}</td>
              <td><span class="badge ${catBadge}" style="font-size:10px">${esc(c.clickCategory.replace(" click",""))}</span></td>
              <td><small>${shortDate(c.date)}</small></td>
              <td>${scorePill(c.score)}</td>
              <td>${ow ? `<span style="color:${owColor.border};font-weight:600;font-size:11px">${esc(ow)}</span>` : '<span style="color:var(--text-muted);font-size:11px">—</span>'}</td>
              <td>
                <div style="display:flex;gap:4px;flex-wrap:wrap">
                  ${!c.inSales ? `<button class="btn btn-sm" style="font-size:10px;padding:2px 8px;background:var(--accent);color:#fff;border:none" onclick="event.stopPropagation();assignClickForCall('${esc(c.leadId)}')">Assign Call</button>` : '<span class="badge badge-green" style="font-size:9px">In Pipeline</span>'}
                  <button class="btn btn-sm btn-ghost" style="font-size:10px;padding:2px 6px" onclick="event.stopPropagation();openContactDrawer('${esc(c.leadId)}')">View</button>
                </div>
              </td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
      ${filtered.length > 200 ? `<p style="text-align:center;padding:12px;color:var(--text-muted);font-size:12px">Showing first 200 of ${filtered.length} clicks. Use filters to narrow down.</p>` : ""}
    </div>`;

  document.getElementById("clickRangeFilter").addEventListener("change", e => { S._clickRange = Number(e.target.value); renderPage(); });
  document.getElementById("clickCampFilter").addEventListener("change", e => { S._clickCamp = e.target.value; renderPage(); });
  document.getElementById("clickCategoryFilter").addEventListener("change", e => { S._clickCategory = e.target.value; renderPage(); });
  document.getElementById("clickOwnerFilter").addEventListener("change", e => { S._clickOwner = e.target.value; renderPage(); });
  document.getElementById("clickUnassignedOnly").addEventListener("change", e => { S._clickUnassigned = e.target.checked; renderPage(); });
}

function assignClickForCall(leadId) {
  const lead = S.leads.find(l => l.id === leadId);
  if (!lead) return;
  const allOwners = getAllOwners().filter(o => o !== "unassigned");
  const cols = getSalesColumns();
  openModal("Assign for Follow-up Call", `
    <div class="form-stack">
      <p style="margin:0 0 8px;font-size:13px">Assign <strong>${esc(lead.fullName)}</strong> (${esc(lead.company)}) for a follow-up call.</p>
      ${lead.events ? `<div style="margin-bottom:12px;padding:8px 12px;background:var(--bg-secondary);border-radius:8px;font-size:11px">
        <strong>Recent clicks:</strong><br>
        ${(lead.events || []).filter(e => /click/i.test(e.type || "") && e.qualifiedClick).slice(-3).reverse()
          .map(e => `${esc(e.clickCategory || "Click")} · ${e.url ? '<a href="' + esc(e.url) + '" target="_blank">' + esc((e.url || "").slice(0,50)) + '</a>' : ""} · ${shortDate(e.date)}`)
          .join("<br>")}
      </div>` : ""}
      <label style="font-size:12px;font-weight:600">Assign Owner</label>
      <select class="form-select" id="assignCallOwner" style="width:100%">
        <option value="">Select owner…</option>
        ${allOwners.map(o => `<option value="${esc(o)}"${(lead.owner||"").split("@")[0].toLowerCase()===o?" selected":""}>${esc(o)}</option>`).join("")}
      </select>
      <label style="font-size:12px;font-weight:600;margin-top:8px">Sales Column</label>
      <select class="form-select" id="assignCallColumn" style="width:100%">
        ${cols.map((c,i) => `<option value="${esc(c)}"${i===1?" selected":""}>${esc(c)}</option>`).join("")}
      </select>
      <label style="font-size:12px;font-weight:600;margin-top:8px">Note</label>
      <input class="form-input" id="assignCallNote" placeholder="e.g., Clicked calendar link — call to confirm booking" value="Clicked ${esc((lead.events||[]).filter(e => /click/i.test(e.type||"") && e.qualifiedClick).slice(-1).map(e => e.clickCategory || "content link")[0] || "content link")} — follow up with call" />
      <div style="margin-top:12px;display:flex;gap:8px">
        <button class="btn btn-primary" onclick="doAssignCall('${esc(leadId)}')">Assign & Move to Pipeline</button>
        <button class="btn btn-secondary" onclick="closeModal()">Cancel</button>
      </div>
    </div>`);
}

function doAssignCall(leadId) {
  const owner = document.getElementById("assignCallOwner").value;
  const col = document.getElementById("assignCallColumn").value;
  const note = document.getElementById("assignCallNote").value;
  if (!owner) { toast("Please select an owner", "warning"); return; }
  const lead = S.leads.find(l => l.id === leadId);
  if (lead) lead.owner = owner;
  if (!S.store[leadId]) S.store[leadId] = {};
  S.store[leadId].salesColumn = col;
  S.store[leadId].pipeNote = note;
  S.store[leadId].assignedAt = new Date().toISOString();
  S.store[leadId].assignedFrom = "click-tracker";
  saveStore();
  closeModal();
  toast(`${lead?.fullName || "Lead"} assigned to ${owner} in "${col}"`, "success");
  renderPage();
}

function exportClickTracker() {
  const rangeDays = S._clickRange || 30;
  const cutoff = new Date(Date.now() - rangeDays * 864e5);
  const rows = [["Lead Name","Email","Title","Company","Campaign","URL Clicked","Click Type","Date","Score","Owner","In Sales Pipeline"]];
  for (const l of S.leads) {
    for (const ev of (l.events || [])) {
      if (!ev.type || !/click/i.test(ev.type) || ev.bot || !ev.qualifiedClick) continue;
      if (ev.date && new Date(ev.date) < cutoff) continue;
      rows.push([
        l.fullName || "", l.email || "", l.title || "", l.company || "",
        ev.campaign || l.campaign || "", ev.url || "", ev.clickCategory || "",
        ev.date || "", l.totalScore || l.score || 0, l.owner || "",
        S.store[l.id]?.salesColumn ? "Yes" : "No"
      ]);
    }
  }
  const csv = "﻿" + rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = `click-tracker-${new Date().toISOString().slice(0,10)}.csv`;
  a.click(); URL.revokeObjectURL(a.href);
  toast("Click tracker exported", "success");
}

// ═══════════════════════════════════════════════════════════
// PAGE: Sales Dashboard (deal pipeline kanban)
// ═══════════════════════════════════════════════════════════
function getSalesTags() {
  const cfg = getScoreConfig();
  return cfg.salesTags || SALES_TAGS;
}

function pgSales(v) {
  const cols = getSalesColumns();
  const types = getPipeTypes();
  const tags = getSalesTags();
  const activePipeType = S._pipeType || "All";
  const activeOwner = S._salesOwner || "All";
  const activeTag = S._salesTag || "All";

  const base = filteredLeads();
  const salesLeads = base.filter(l => {
    const sd = S.store[l.id];
    if (!sd || !sd.salesColumn) return false;
    if (activePipeType !== "All" && (sd.pipelineType || "") !== activePipeType) return false;
    if (activeOwner !== "All") {
      const ownerKey = (l.owner || "").split("@")[0].toLowerCase();
      if (activeOwner === "unassigned" ? ownerKey : ownerKey !== activeOwner) return false;
    }
    if (activeTag !== "All") {
      const lt = sd.salesTags || [];
      if (!lt.includes(activeTag)) return false;
    }
    return true;
  });

  const colLeads = {};
  for (const c of cols) colLeads[c] = [];
  for (const l of salesLeads) {
    const col = S.store[l.id].salesColumn;
    const target = cols.includes(col) ? col : cols[0];
    colLeads[target].push(l);
  }

  const ownerKeys = [...new Set(S.leads.filter(l => S.store[l.id]?.salesColumn).map(l => (l.owner || "").split("@")[0].toLowerCase()).filter(Boolean))];

  v.innerHTML = `
    <div style="display:flex;gap:0;height:calc(100vh - 80px)">
      <div id="salesFilterPanel" class="filter-side-panel" style="display:${S.advFilterOpen ? "block" : "none"}">
        <div class="fsp-header">
          <strong>Filters</strong>
          <button id="salesFilterClose" style="border:none;background:none;font-size:18px;cursor:pointer;color:var(--text-muted)">&times;</button>
        </div>
        <div class="fsp-body" id="salesAdvPanel"></div>
      </div>
      <div style="flex:1;overflow-y:auto;padding:0 4px">
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap">
      <input class="form-input" id="salesSearch" placeholder="Search name, email, company…" value="${esc(S.filters.search)}" style="width:220px;font-size:12px" />
      <button class="btn btn-secondary btn-sm" id="salesFilterToggle" style="font-size:12px">☰ Filters${S.advFilters.length ? " (" + S.advFilters.length + ")" : ""}</button>
    </div>
    ${advFilterChips()}
    <div class="card" style="margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
        <div>
          <h3>Sales Dashboard</h3>
          <small>${fmt(salesLeads.length)} leads in sales pipeline</small>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <select class="form-input" id="salesTypeFilter" style="width:auto;padding:6px 10px;font-size:12px">
            <option${activePipeType === "All" ? " selected" : ""}>All</option>
            ${types.map(t => `<option${activePipeType === t ? " selected" : ""}>${t}</option>`).join("")}
          </select>
          <select class="form-input" id="salesOwnerFilter" style="width:auto;padding:6px 10px;font-size:12px">
            <option value="All"${activeOwner === "All" ? " selected" : ""}>All Owners</option>
            ${ownerKeys.map(k => `<option value="${k}"${activeOwner === k ? " selected" : ""}>${k}</option>`).join("")}
            <option value="unassigned"${activeOwner === "unassigned" ? " selected" : ""}>Unassigned</option>
          </select>
          <select class="form-input" id="salesTagFilter" style="width:auto;padding:6px 10px;font-size:12px">
            <option value="All"${activeTag === "All" ? " selected" : ""}>All Tags</option>
            ${tags.map(t => `<option value="${t.id}"${activeTag === t.id ? " selected" : ""}>${t.label}</option>`).join("")}
          </select>
          <span id="zohoSyncStatus" style="font-size:11px;color:var(--text-muted)"></span>
          <button class="btn btn-sm" id="zohoSyncBtn" style="background:var(--accent);color:#fff" onclick="zohoSyncPull()">🔄 Sync Zoho CRM</button>
          <div style="position:relative;display:inline-block">
            <button class="btn btn-secondary btn-sm" id="salesExportBtn">⬇ Export</button>
            <div id="salesExportMenu" style="display:none;position:absolute;right:0;top:100%;background:var(--bg-primary);border:1px solid var(--border);border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,.15);z-index:100;min-width:180px;margin-top:4px">
              <button class="btn btn-ghost" style="width:100%;text-align:left;padding:10px 14px;font-size:12px;border-radius:8px 8px 0 0" onclick="exportSalesFull()">Full Details (CSV)</button>
              <button class="btn btn-ghost" style="width:100%;text-align:left;padding:10px 14px;font-size:12px;border-radius:0 0 8px 8px" onclick="exportSalesSnapshot()">Kanban Snapshot (CSV)</button>
            </div>
          </div>
        </div>
      </div>
      <div class="kpi-row" style="margin-top:12px">
        ${kpiCard("Appointments", fmt(colLeads[cols[0]]?.length || 0), "", "green")}
        ${kpiCard("Follow ups", fmt(cols.filter(c => /follow/i.test(c)).reduce((s, c) => s + (colLeads[c]?.length || 0), 0)), "", "yellow")}
        ${kpiCard("Deals Won", fmt(cols.filter(c => /won/i.test(c)).reduce((s, c) => s + (colLeads[c]?.length || 0), 0)), "", "green")}
        ${kpiCard("Deals Lost", fmt(cols.filter(c => /lost/i.test(c)).reduce((s, c) => s + (colLeads[c]?.length || 0), 0)), "", "red")}
      </div>
    </div>
    <div class="kanban" id="salesKanban">
    ${cols.map(col => `
      <div class="kanban-col" data-stage="${esc(col)}">
        <div class="kanban-col-head">
          <span>${esc(col)}</span>
          <span class="badge badge-gray">${colLeads[col]?.length || 0}</span>
        </div>
        <div class="kanban-cards" data-stage="${esc(col)}">
          ${(colLeads[col] || []).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 50).map(l => {
            const oc = getOwnerColor(l.owner);
            const storeData = S.store[l.id] || {};
            const lastOutcome = (storeData.actions || []).filter(a => a.outcome).slice(-1)[0];
            const pipeNote = storeData.pipeNote || "";
            const ltags = storeData.salesTags || [];
            return `
            <div class="kanban-card" draggable="true" data-id="${l.id}" style="border-left:4px solid ${oc.border};background:${oc.bg}">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <strong style="font-size:12px">${esc(l.fullName)}</strong>
                <span style="display:flex;gap:2px">${getTagDots(ltags)}</span>
              </div>
              <small style="display:block;color:var(--text-secondary)">${esc(l.company)}</small>
              ${l.owner ? `<small style="color:${oc.border};font-weight:600">${esc(l.owner.split("@")[0])}</small>` : ""}
              ${lastOutcome ? `<span class="badge ${getOutcomeBadge(lastOutcome.outcome)}" style="font-size:9px;margin-top:2px">${esc(lastOutcome.outcome)}</span>` : ""}
              ${ltags.length ? `<div style="margin-top:3px">${getTagBadges(ltags)}</div>` : ""}
              ${pipeNote ? `<small style="display:block;margin-top:4px;color:var(--text-muted);font-size:10px;line-height:1.3">${esc(pipeNote).slice(0, 80)}</small>` : ""}
              <div style="margin-top:4px">
                ${scorePill(l.totalScore || l.score)}
              </div>
            </div>`;
          }).join("")}
        </div>
      </div>`).join("")}
  </div>
  </div></div>`;

  // Filters
  document.getElementById("salesTypeFilter").addEventListener("change", e => { S._pipeType = e.target.value; renderPage(); });
  document.getElementById("salesOwnerFilter").addEventListener("change", e => { S._salesOwner = e.target.value; renderPage(); });
  document.getElementById("salesTagFilter").addEventListener("change", e => { S._salesTag = e.target.value; renderPage(); });
  const exportBtn = document.getElementById("salesExportBtn");
  const exportMenu = document.getElementById("salesExportMenu");
  exportBtn.addEventListener("click", () => { exportMenu.style.display = exportMenu.style.display === "none" ? "block" : "none"; });
  document.addEventListener("click", e => { if (!exportBtn.contains(e.target) && !exportMenu.contains(e.target)) exportMenu.style.display = "none"; }, { once: true });

  fetch("/api/zoho/sync").then(r => r.json()).then(d => {
    const el = document.getElementById("zohoSyncStatus");
    if (el && d.lastSynced) el.textContent = "Last sync: " + ago(d.lastSynced);
  }).catch(() => {});

  document.getElementById("salesSearch")?.addEventListener("input", (e) => {
    S.filters.search = (e.target.value || "").toLowerCase();
    pgSales(v);
  });
  document.getElementById("salesFilterToggle")?.addEventListener("click", () => {
    S.advFilterOpen = !S.advFilterOpen;
    document.getElementById("salesFilterPanel").style.display = S.advFilterOpen ? "block" : "none";
    if (S.advFilterOpen) renderAdvFilterPanel("sales");
  });
  document.getElementById("salesFilterClose")?.addEventListener("click", () => {
    S.advFilterOpen = false;
    document.getElementById("salesFilterPanel").style.display = "none";
  });
  if (S.advFilterOpen) renderAdvFilterPanel("sales");

  // Drag and drop
  const board = document.getElementById("salesKanban");
  board.querySelectorAll(".kanban-card").forEach(card => {
    card.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", card.dataset.id); card.classList.add("dragging"); });
    card.addEventListener("dragend", () => card.classList.remove("dragging"));
    card.addEventListener("click", () => openContactDrawer(card.dataset.id));
  });
  board.querySelectorAll(".kanban-cards").forEach(col => {
    col.addEventListener("dragover", e => { e.preventDefault(); col.classList.add("drag-over"); });
    col.addEventListener("dragleave", () => col.classList.remove("drag-over"));
    col.addEventListener("drop", e => {
      e.preventDefault();
      col.classList.remove("drag-over");
      const id = e.dataTransfer.getData("text/plain");
      const newCol = col.dataset.stage;
      if (!S.store[id]) S.store[id] = {};
      const oldCol = S.store[id].salesColumn;
      S.store[id].salesColumn = newCol;
      saveStore();
      zohoOutboxPush(id, "stage_change", { from: oldCol, to: newCol });
      toast(`Moved to ${newCol}`, "success");
      renderPage();
    });
  });
  // filter panel handled above
}

function mapToStage(s) {
  const map = { "New Signal": "New", "Move to Nurture": "Aware", "Review Needed": "Engaged", "Good for Call": "Qualified" };
  return map[s] || (STAGES.includes(s) ? s : "New");
}

// ── ABM Scoring & Target List ──

const CORPORATE_SIGNALS = [
  { id: "leadership_change", label: "Leadership Change", pattern: /new\s*(chro|cfo|ceo|coo|head of|vp|chief)|recently\s*(appointed|hired|joined)/i, weight: 15 },
  { id: "workforce_pressure", label: "Workforce Pressure", pattern: /turnover|burnout|attrition|staffing\s*shortage|engagement\s*decline|retention\s*crisis/i, weight: 12 },
  { id: "business_disruption", label: "Business Disruption", pattern: /layoff|restructur|merger|acquisition|rapid\s*growth|return.to.office|transformation/i, weight: 10 },
  { id: "new_investment", label: "New Wellbeing Investment", pattern: /wellbeing\s*(program|initiative|platform)|employee\s*experience|mental\s*health\s*(program|invest)/i, weight: 12 },
  { id: "cost_pressure", label: "Cost Pressure", pattern: /benefit\s*cost|healthcare\s*cost|rising\s*cost|cost\s*contain|budget\s*pressure/i, weight: 10 },
  { id: "measurement_push", label: "Measurement Push", pattern: /people\s*analytics|workforce\s*analytics|hr\s*analytics|human.capital\s*roi|measure\s*(hr|people|workforce)/i, weight: 15 },
  { id: "executive_accountability", label: "Executive Accountability", pattern: /executive\s*comp.*retention|goal.*engagement|kpi.*(wellbeing|retention|safety)/i, weight: 10 },
  { id: "employee_listening", label: "Employee Listening", pattern: /employee\s*survey|pulse\s*survey|engagement\s*survey|glassdoor|great\s*place\s*to\s*work/i, weight: 8 },
  { id: "buying_activity", label: "Buying Activity", pattern: /rfp|procurement.*(wellbeing|people|hr)|hiring.*(people\s*analytics|workforce|hr\s*tech)/i, weight: 15 },
  { id: "trigger_event", label: "Trigger Event", pattern: /labor\s*dispute|union|glassdoor\s*(trend|negative)|failed\s*(initiative|program)|reputational/i, weight: 10 }
];

const ICP_GATES = [
  { id: "signal", label: "Observable Signal", check: (l, sd, intel) => (sd._abmSignals || []).length > 0 },
  { id: "executive", label: "Executive Relevance", check: (l, sd) => /ceo|cfo|coo|chro|cpo|chief|executive\s*director|president|vp|svp|evp|head\s*of/i.test(l.title || "") },
  { id: "need", label: "Measurement Need", check: () => true },
  { id: "data_ready", label: "Data Readiness", check: (l, sd, intel) => { const emp = intel?.companyProfile?.employeeCount; return emp && parseInt(emp) > 50; } },
  { id: "access", label: "Access Route", check: (l) => l.opens > 0 || l.clicks > 0 || l.replies > 0 || l.calendar },
  { id: "speed", label: "Speed to Signal", check: (l, sd) => { const col = sd.salesColumn || ""; return !/archive|lost/i.test(col); } },
  { id: "value", label: "Strategic Value", check: (l, sd, intel) => { const emp = intel?.companyProfile?.employeeCount; return (emp && parseInt(emp) > 200) || /partner|ambassador|investor/i.test(sd.pipelineType || ""); } }
];

function computeAbmScore(lead) {
  const sd = S.store[lead.id] || {};
  const intel = lead._intel || {};
  const cp = intel.companyProfile || {};
  const lp = intel.leadProfile || {};
  const pipeType = (sd.pipelineType || "").toLowerCase();
  let score = 0;
  const factors = [];
  const formSubs = (sd._formSubmissions || []).length;

  const segment = detectSegment(pipeType, lead);

  // Engagement scoring — weighted differently per segment
  const hasClicked = lead.clicks > 0;
  const hasReplied = lead.replies > 0;
  const hasForm = formSubs > 0;
  const hasCalendar = !!lead.calendar;
  const hasLinkedin = !!lead.linkedinAccepted;
  const engaged = lead.opens > 0 || hasClicked || hasReplied || hasCalendar;

  if (segment === "veterans") {
    // Veterans: decision-maker title + big VSO + at least one engagement (click, LinkedIn, or reply)
    if (!hasClicked && !hasLinkedin && !hasReplied) {
      return { score: 0, factors: ["Veteran lead with no clicks, LinkedIn connection, or reply"], segment, gatesPassed: 0, gates: [] };
    }

    if (lead.opens > 0) { score += 3; factors.push("Opened email (+3)"); }
    if (hasClicked) { score += 8; factors.push("Clicked link (+8)"); }
    if (hasReplied) { score += 15; factors.push("Replied (+15)"); }
    if (hasCalendar) { score += 20; factors.push("Calendar click (+20)"); }
    if (hasLinkedin) { score += 12; factors.push("LinkedIn connected (+12)"); }

    // Decision-maker title is critical
    if (/executive director|ceo|president|chief|founder|director/i.test(lead.title || "")) {
      score += 20; factors.push("Decision-maker title (+20)");
    } else if (/program director|vp|vice president|head of|manager|coordinator/i.test(lead.title || "")) {
      score += 10; factors.push("Senior staff (+10)");
    }

    // Big VSO serving huge veteran community
    const isVSO = /veteran|military|vso|vfw|american legion|disabled american|dav|wounded warrior|team rubicon|hire heroes|soldier|marine|army|navy|air force|coast guard|national guard|uso|fisher house|gary sinise|pat tillman|iraq.*afghanistan|bob woodruff/i.test(lead.company || "");
    if (isVSO) { score += 15; factors.push("VSO / veteran-serving org (+15)"); }

    // Large org = serves huge community
    const emp = parseInt(cp.employeeCount) || 0;
    if (emp > 500) { score += 15; factors.push("Large org (500+ staff) — serves huge community (+15)"); }
    else if (emp > 100) { score += 8; factors.push("Mid-size org (100+) (+8)"); }

    if (/national|federal|state|coalition|america|united/i.test(lead.company || "")) {
      score += 10; factors.push("National-level reach (+10)");
    }

    // Form filled is a bonus, not mandatory
    if (hasForm) { score += 15; factors.push("Form submitted — strong intent (+15)"); }

  } else if (segment === "coaches") {
    // Coaches: must have clicked/replied/submitted form + work with business owners, big clients, C-suites
    // Someone who can introduce us to decision makers in big organizations
    if (!hasClicked && !hasReplied && !hasForm) {
      return { score: 0, factors: ["Coach with no clicks, replies, or form — not engaged enough"], segment, gatesPassed: 0, gates: [] };
    }

    if (hasClicked) { score += 10; factors.push("Clicked link (+10)"); }
    if (lead.clicks > 2) { score += 5; factors.push("Multiple clicks (+5)"); }
    if (hasReplied) { score += 20; factors.push("Replied — warm conversation (+20)"); }
    if (hasForm) { score += 20; factors.push("Form submitted — high intent (+20)"); }
    if (hasCalendar) { score += 15; factors.push("Calendar click (+15)"); }

    // Works with business owners / C-suites / big clients — check title and history
    if (/executive.*coach|leadership.*coach|ceo.*coach|c-suite.*coach|business.*coach/i.test(lead.title || "")) {
      score += 20; factors.push("Executive/leadership coach — C-suite access (+20)");
    } else if (/coach|advisor|consultant|facilitator|trainer|mentor|speaker/i.test(lead.title || "")) {
      score += 10; factors.push("Coach/advisor title (+10)");
    }

    // Network breadth — multi-org history means more introductions
    const history = lp.employmentHistory || [];
    if (history.length > 5) { score += 15; factors.push("Broad network (" + history.length + " orgs) — many introductions (+15)"); }
    else if (history.length > 2) { score += 8; factors.push("Network across " + history.length + " orgs (+8)"); }

    // Works with large companies
    const emp = parseInt(cp.employeeCount) || 0;
    if (emp > 500) { score += 10; factors.push("Connected to large org (500+) (+10)"); }

    if (hasLinkedin) { score += 8; factors.push("LinkedIn connected (+8)"); }

  } else if (segment === "corporate" && /ceo.*mastermind|mastermind/i.test(pipeType)) {
    // CEO Mastermind Groups: big org with large members + engaged with outreach
    if (!engaged) return { score: 0, factors: ["No engagement"], segment, gatesPassed: 0, gates: [] };

    if (hasClicked) { score += 12; factors.push("Clicked (+12)"); }
    if (hasReplied) { score += 20; factors.push("Replied (+20)"); }
    if (hasCalendar) { score += 20; factors.push("Calendar click (+20)"); }
    if (hasForm) { score += 15; factors.push("Form submitted (+15)"); }

    // Big organization with large membership
    const emp = parseInt(cp.employeeCount) || 0;
    if (emp > 1000) { score += 20; factors.push("Large org (1000+) — big member base (+20)"); }
    else if (emp > 200) { score += 12; factors.push("Mid-size org (200+) (+12)"); }

    // Decision-maker
    if (/ceo|founder|president|managing director|owner/i.test(lead.title || "")) {
      score += 15; factors.push("CEO/Founder — direct decision-maker (+15)");
    } else if (/vp|director|chief|head/i.test(lead.title || "")) {
      score += 10; factors.push("Senior leader (+10)");
    }

    if (hasLinkedin) { score += 8; factors.push("LinkedIn connected (+8)"); }

  } else if (segment === "corporate") {
    // Corporate: ICP 7-gate scoring + corporate signals
    if (!engaged) return { score: 0, factors: ["No engagement — not aware of us"], segment, gatesPassed: 0, gates: [] };

    if (lead.opens > 0) { score += 5; factors.push("Opened email (+5)"); }
    if (hasClicked) { score += 10; factors.push("Clicked link (+10)"); }
    if (hasReplied) { score += 20; factors.push("Replied (+20)"); }
    if (hasCalendar) { score += 25; factors.push("Calendar click (+25)"); }

    const signals = sd._abmSignals || [];
    if (signals.length > 0) { score += signals.length * 5; factors.push(signals.length + " corporate signals detected (+" + (signals.length * 5) + ")"); }
    if (/ceo|cfo|coo|chro|cpo|chief/i.test(lead.title || "")) { score += 15; factors.push("C-suite executive (+15)"); }
    else if (/vp|svp|evp|head of|director/i.test(lead.title || "")) { score += 10; factors.push("Senior leader (+10)"); }
    const emp = parseInt(cp.employeeCount) || 0;
    if (emp > 1000) { score += 15; factors.push("Enterprise (1000+) — high strategic value (+15)"); }
    else if (emp > 200) { score += 10; factors.push("Mid-market (200+) — good fit (+10)"); }
    if (/health|hospital|financial|banking|insurance|retail|hospitality|manufacturing|tech/i.test(cp.industry || "")) {
      score += 8; factors.push("High-burnout industry (+8)");
    }
    if (hasForm) { score += 15; factors.push("Form submitted (+15)"); }
    if (hasLinkedin) { score += 10; factors.push("LinkedIn connected (+10)"); }

  } else if (segment === "investor") {
    if (!engaged) return { score: 0, factors: ["No engagement"], segment, gatesPassed: 0, gates: [] };
    if (lead.opens > 0) { score += 5; factors.push("Opened (+5)"); }
    if (hasClicked) { score += 10; factors.push("Clicked (+10)"); }
    if (/partner|managing|principal|general partner|venture/i.test(lead.title || "")) { score += 15; factors.push("Investment decision-maker (+15)"); }
    if (hasReplied) { score += 20; factors.push("Active dialogue (+20)"); }
    if (hasCalendar) { score += 20; factors.push("Calendar click (+20)"); }
    if (hasForm) { score += 15; factors.push("Form submitted (+15)"); }
    if (hasLinkedin) { score += 10; factors.push("LinkedIn connected (+10)"); }

  } else if (segment === "partner") {
    if (!engaged) return { score: 0, factors: ["No engagement"], segment, gatesPassed: 0, gates: [] };
    if (lead.opens > 0) { score += 3; factors.push("Opened (+3)"); }
    if (hasClicked) { score += 10; factors.push("Clicked (+10)"); }
    if (hasReplied) { score += 20; factors.push("Replied (+20)"); }
    if (/partner|alliance|channel|integration|business dev/i.test(lead.title || "")) { score += 15; factors.push("Partnership-relevant title (+15)"); }
    const emp = parseInt(cp.employeeCount) || 0;
    if (emp > 500) { score += 10; factors.push("Large partner org (+10)"); }
    if (hasForm) { score += 15; factors.push("Form submitted (+15)"); }
    if (hasLinkedin) { score += 10; factors.push("LinkedIn connected (+10)"); }
  }

  // Buyer fit bonus (all segments)
  const bfScore = lead.buyerFit || 0;
  if (bfScore > 20) { score += 10; factors.push("Strong ICP buyer fit (+10)"); }
  else if (bfScore > 10) { score += 5; factors.push("Moderate buyer fit (+5)"); }

  // Gate check (corporate only)
  let gatesPassed = 0;
  const gateResults = [];
  if (segment === "corporate" && !/mastermind/i.test(pipeType)) {
    for (const gate of ICP_GATES) {
      const passed = gate.check(lead, sd, intel);
      gateResults.push({ id: gate.id, label: gate.label, passed });
      if (passed) gatesPassed++;
    }
    score += gatesPassed * 3;
    if (gatesPassed > 0) factors.push(gatesPassed + "/7 ICP gates cleared (+" + (gatesPassed * 3) + ")");
  }

  return { score: Math.min(100, score), factors, segment, gatesPassed, gates: gateResults };
}

function detectSegment(pipeType, lead) {
  if (/ngo|npo|veteran/i.test(pipeType)) return "veterans";
  if (/ambassador|coach|ceo masterminds/i.test(pipeType)) return "coaches";
  if (/investor/i.test(pipeType)) return "investor";
  if (/partner/i.test(pipeType)) return "partner";
  if (/corporate/i.test(pipeType)) return "corporate";
  if (/institutional/i.test(pipeType)) return "corporate";
  if (/payroll partner/i.test(pipeType)) return "partner";
  if (lead) {
    const track = (lead.track || "").toLowerCase();
    const company = (lead.company || "").toLowerCase();
    const title = (lead.title || "").toLowerCase();
    if (track === "mission" || /veteran|vso|vfw|american legion|dav|wounded warrior|team rubicon|hire heroes|military|salvation army|goodwill|united way|ymca|ywca|red cross|habitat for humanity|boys.girls club|big brothers|ngo|npo|nonprofit|non.profit|foundation|human.?services|social.?services|community.?action|rescue mission|hope for the warriors|suicide prevention/i.test(company)) return "veterans";
    if (/coach|advisor|consultant|facilitator|trainer|mentor|speaker/i.test(title) && !/corporate|inc|llc|ltd|group|enterprise/i.test(company)) return "coaches";
    if (track === "partner") return "partner";
  }
  return "corporate";
}

function detectCorporateSignals(lead) {
  const sd = S.store[lead.id] || {};
  const intel = lead._intel || {};
  const cp = intel.companyProfile || {};
  const jobs = intel.jobPostings || [];
  const signals = [];
  const textBlob = [cp.description || "", cp.industry || "", (cp.keywords || []).join(" "), lead.title || "", lead.company || "", jobs.map(j => j.title).join(" ")].join(" ").toLowerCase();
  for (const sig of CORPORATE_SIGNALS) {
    if (sig.pattern.test(textBlob)) signals.push(sig.id);
  }
  sd._abmSignals = signals;
  return signals;
}

function runAbmScoring() {
  const candidates = S.leads.filter(l => {
    const sd = S.store[l.id] || {};
    return sd.salesColumn || l.priority === "High Priority" || l.inPriorityQueue;
  });
  let scored = 0;
  for (const lead of candidates) {
    if (lead._intel) detectCorporateSignals(lead);
    const result = computeAbmScore(lead);
    const sd = S.store[lead.id] || {};
    S.store[lead.id] = sd;
    sd._abmScore = result.score;
    sd._abmFactors = result.factors;
    sd._abmSegment = result.segment;
    sd._abmGatesPassed = result.gatesPassed;
    sd._abmGates = result.gates;
    scored++;
  }
  saveStore();
  return scored;
}

async function batchRunIntel() {
  const btn = document.getElementById("abmRunIntelBtn");
  const status = document.getElementById("abmIntelStatus");
  if (btn) btn.disabled = true;

  const candidates = S.leads.filter(l => {
    const sd = S.store[l.id] || {};
    return (sd.salesColumn || l.priority === "High Priority" || l.inPriorityQueue) && !l._intel;
  });

  if (candidates.length === 0) {
    toast("All eligible leads already have intelligence data", "info");
    if (btn) btn.disabled = false;
    return;
  }

  let processed = 0, failed = 0;
  if (status) status.textContent = `Processing 0/${candidates.length}...`;

  for (const lead of candidates) {
    try {
      const res = await fetch("/api/lead-intel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: lead.fullName, email: lead.email, company: lead.company, domain: lead.domain, title: lead.title, track: lead.track, industry: lead.industry })
      });
      if (res.ok) {
        lead._intel = await res.json();
        detectCorporateSignals(lead);
        processed++;
      } else { failed++; }
    } catch { failed++; }
    if (status) status.textContent = `Processing ${processed + failed}/${candidates.length}... (${processed} ok, ${failed} failed)`;
    await new Promise(r => setTimeout(r, 300));
  }

  const scored = runAbmScoring();
  toast(`Intelligence complete: ${processed} enriched, ${failed} failed, ${scored} ABM-scored`, "success");
  if (btn) btn.disabled = false;
  if (status) status.textContent = `Done: ${processed} enriched, ${scored} scored`;
  renderPage();
}

function showLeadDetail(id) { openContactDrawer(id); }

function pgAbm(v) {
  runAbmScoring();

  const allCandidates = S.leads.filter(l => {
    const sd = S.store[l.id] || {};
    return sd._abmScore > 0;
  }).sort((a, b) => (S.store[b.id]._abmScore || 0) - (S.store[a.id]._abmScore || 0));

  const topCut = Math.max(5, Math.ceil(allCandidates.length * 0.25));
  const topLeads = allCandidates.slice(0, topCut);
  const remaining = allCandidates.slice(topCut);

  const needsIntel = S.leads.filter(l => {
    const sd = S.store[l.id] || {};
    return (sd.salesColumn || l.priority === "High Priority") && !l._intel;
  }).length;

  const segCounts = {};
  for (const l of allCandidates) {
    const seg = S.store[l.id]._abmSegment || "other";
    segCounts[seg] = (segCounts[seg] || 0) + 1;
  }

  function abmRow(l, rank) {
    const sd = S.store[l.id] || {};
    const score = sd._abmScore || 0;
    const seg = sd._abmSegment || "";
    const factors = (sd._abmFactors || []).slice(0, 3).join("; ");
    const gates = sd._abmGatesPassed || 0;
    const segBadge = { veterans: "🎖️", coaches: "🏅", corporate: "🏢", investor: "💰", partner: "🤝" }[seg] || "📋";
    const scoreBg = score >= 60 ? "#27ae60" : score >= 40 ? "#f39c12" : score >= 20 ? "#3498db" : "#95a5a6";

    // Build intel signals summary from lead intelligence
    const intel = l._intel || {};
    const cp = intel.companyProfile || {};
    const lp = intel.leadProfile || {};
    const bs = intel.buyingSignals || [];
    const pf = intel.icpFit || {};
    let intelHTML = "";
    if (bs.length || cp.industry || pf.wellbeingRelevance) {
      const chips = [];
      // Buying signals (high/medium only)
      bs.filter(s => s.strength === "high" || s.strength === "medium").slice(0, 3).forEach(s => {
        const bg = s.strength === "high" ? "#e74c3c" : "#f39c12";
        chips.push('<span style="display:inline-block;background:' + bg + ';color:#fff;font-size:9px;padding:1px 5px;border-radius:8px;margin:1px">' + (s.strength === "high" ? "🔥 " : "⚡ ") + esc(s.label) + '</span>');
      });
      // Company info
      if (cp.employeeCount) chips.push('<span style="display:inline-block;background:var(--hover-bg);font-size:9px;padding:1px 5px;border-radius:8px;margin:1px">👥 ' + esc(String(cp.employeeCount)) + ' employees</span>');
      if (cp.industry) chips.push('<span style="display:inline-block;background:var(--hover-bg);font-size:9px;padding:1px 5px;border-radius:8px;margin:1px">🏭 ' + esc(cp.industry) + '</span>');
      if (cp.totalFunding) chips.push('<span style="display:inline-block;background:var(--hover-bg);font-size:9px;padding:1px 5px;border-radius:8px;margin:1px">💵 ' + esc(String(cp.totalFunding)) + '</span>');
      // ICP fit
      if (pf.wellbeingRelevance && pf.wellbeingRelevance.length) {
        chips.push('<span style="display:inline-block;background:#27ae60;color:#fff;font-size:9px;padding:1px 5px;border-radius:8px;margin:1px">✓ ICP Fit (' + pf.wellbeingRelevance.length + ')</span>');
      }
      // Seniority
      if (lp.seniority) chips.push('<span style="display:inline-block;background:var(--hover-bg);font-size:9px;padding:1px 5px;border-radius:8px;margin:1px">📊 ' + esc(lp.seniority) + '</span>');
      intelHTML = chips.join(" ");
    } else {
      intelHTML = '<span style="color:var(--text-muted);font-size:10px">No intel — run intelligence</span>';
    }

    return `<tr class="lead-row" data-id="${l.id}" style="cursor:pointer">
      <td style="width:30px;text-align:center;font-weight:600;color:var(--text-muted)">${rank}</td>
      <td><strong>${esc(l.fullName)}</strong><br><small style="color:var(--text-muted)">${esc(l.email || "")}</small></td>
      <td>${esc(l.company || "—")}</td>
      <td style="font-size:11px">${esc(l.title || "—")}</td>
      <td>${segBadge} ${esc(seg)}</td>
      <td><span style="display:inline-block;padding:2px 10px;border-radius:12px;background:${scoreBg};color:#fff;font-weight:600;font-size:12px">${score}</span>${l.replies > 0 ? ' <span class="badge" style="background:#27ae60;color:#fff;font-size:9px;padding:1px 4px">💬</span>' : ""}${l.clicks > 0 ? ' <span class="badge" style="background:#2980b9;color:#fff;font-size:9px;padding:1px 4px">🔗</span>' : ""}${l.linkedinAccepted ? ' <span class="badge" style="background:#0077B5;color:#fff;font-size:9px;padding:1px 4px">🤝</span>' : ""}${l.calendar ? ' <span class="badge" style="background:#e67e22;color:#fff;font-size:9px;padding:1px 4px">📅</span>' : ""}${(sd._formSubmissions || []).length ? ' <span class="badge" style="background:#8e44ad;color:#fff;font-size:9px;padding:1px 4px">📋</span>' : ""}</td>
      <td style="font-size:10px;max-width:300px">${intelHTML}</td>
      <td style="font-size:10px;max-width:200px;overflow:hidden;text-overflow:ellipsis">${esc(factors)}</td>
      <td>${seg === "corporate" ? gates + "/7" : "—"}</td>
      <td>${sd.salesColumn ? '<span style="font-size:10px;background:var(--hover-bg);padding:2px 6px;border-radius:4px">' + esc(sd.salesColumn) + '</span>' : "—"}</td>
    </tr>`;
  }

  v.innerHTML = `
    <div style="padding:0 4px">
    <div class="card" style="margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
        <div>
          <h3>🎯 ABM Target List — Top 25%</h3>
          <small>${fmt(topLeads.length)} top targets from ${fmt(allCandidates.length)} scored leads</small>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <button class="btn btn-sm" id="abmRunScoreBtn" style="background:var(--accent);color:#fff" onclick="runAbmScoring();renderPage()">🔄 Re-score</button>
          <button class="btn btn-sm" id="backfillFormsBtn" style="background:#2c3e50;color:#fff" onclick="backfillFormSubmissions()">📋 Backfill Forms</button>
          <button class="btn btn-sm" id="abmRunIntelBtn" style="background:#8e44ad;color:#fff" onclick="batchRunIntel()">🧠 Run Intelligence${needsIntel > 0 ? " (" + needsIntel + " pending)" : ""}</button>
          <button class="btn btn-sm" style="background:#2c3e50;color:#fff" onclick="downloadAbmLeads()">📥 Download ABM List</button>
          <span id="abmIntelStatus" style="font-size:11px;color:var(--text-muted)"></span>
        </div>
      </div>
    </div>

    <div style="display:flex;gap:12px;margin-bottom:16px;flex-wrap:wrap">
      ${Object.entries(segCounts).map(([seg, count]) => {
        const icon = { veterans: "🎖️", coaches: "🏅", corporate: "🏢", investor: "💰", partner: "🤝" }[seg] || "📋";
        return `<div class="card" style="flex:1;min-width:120px;text-align:center;padding:12px"><div style="font-size:20px">${icon}</div><div style="font-size:20px;font-weight:700">${count}</div><div style="font-size:11px;color:var(--text-muted);text-transform:capitalize">${seg}</div></div>`;
      }).join("")}
    </div>

    ${topLeads.length === 0 ? '<div class="card" style="text-align:center;padding:40px"><h3>No ABM targets yet</h3><p>Click <strong>Run Intelligence</strong> to enrich priority leads and pipeline deals, then ABM scoring will identify your top 10%.</p></div>' : `
    <div class="card" style="margin-bottom:16px">
      <h4 style="margin-bottom:8px;color:#27ae60">🏆 Top ${topCut} ABM Targets (Top 25%)</h4>
      <div style="overflow-x:auto">
      <table class="detail-table" style="width:100%;font-size:12px">
        <thead><tr style="background:var(--hover-bg)">
          <th>#</th><th>Name</th><th>Company</th><th>Title</th><th>Segment</th><th>ABM Score</th><th>Intel / Signals</th><th>Score Factors</th><th>Gates</th><th>Pipeline</th>
        </tr></thead>
        <tbody>${topLeads.map((l, i) => abmRow(l, i + 1)).join("")}</tbody>
      </table>
      </div>
    </div>

    <div class="card">
      <h4 style="margin-bottom:8px;color:var(--text-muted)">Other Scored Leads (${remaining.length})</h4>
      <div style="overflow-x:auto;max-height:400px;overflow-y:auto">
      <table class="detail-table" style="width:100%;font-size:12px">
        <thead><tr style="background:var(--hover-bg)">
          <th>#</th><th>Name</th><th>Company</th><th>Title</th><th>Segment</th><th>ABM Score</th><th>Intel / Signals</th><th>Score Factors</th><th>Gates</th><th>Pipeline</th>
        </tr></thead>
        <tbody>${remaining.map((l, i) => abmRow(l, topCut + i + 1)).join("")}</tbody>
      </table>
      </div>
    </div>
    `}
    </div>`;

  // Wire up lead click to open detail
  v.querySelectorAll(".lead-row").forEach(row => {
    row.addEventListener("click", () => {
      const id = row.dataset.id;
      if (id) showLeadDetail(id);
    });
  });
}

function downloadAbmLeads() {
  runAbmScoring();
  const candidates = S.leads.filter(l => (S.store[l.id] || {})._abmScore > 0)
    .sort((a, b) => (S.store[b.id]._abmScore || 0) - (S.store[a.id]._abmScore || 0));
  if (!candidates.length) { toast("No ABM leads to download", "warning"); return; }

  const headers = ["Rank","Name","Email","Company","Title","Segment","ABM Score","Key Factors",
    "Phone","LinkedIn","Location","Industry","Employee Count","Revenue","Founded",
    "Seniority","Career History","Technologies","Buying Signals","ICP Fit",
    "Opens","Clicks","Replies","Calendar","LinkedIn Connected","Form Submitted",
    "Pipeline Stage","Pipeline Type","Notes","Zoho Pushed"];

  const rows = candidates.map((l, i) => {
    const sd = S.store[l.id] || {};
    const intel = l._intel || {};
    const cp = intel.companyProfile || {};
    const lp = intel.leadProfile || {};
    const bs = (intel.buyingSignals || []).map(s => s.label + " (" + s.strength + "): " + s.detail).join(" | ");
    const pf = intel.icpFit;
    const fitText = pf ? (pf.wellbeingRelevance || []).join("; ") : "";
    const career = (lp.employmentHistory || []).map(e => e.title + " at " + e.company + (e.current ? " (Current)" : "")).join(" → ");
    const techs = (cp.technologies || []).join(", ");
    const forms = (sd._formSubmissions || []).map(f => f.formName).join(", ");

    return [
      i + 1, l.fullName, l.email, l.company || "", l.title || "",
      sd._abmSegment || "", sd._abmScore || 0,
      (sd._abmFactors || []).join("; "),
      l.phone || "", l.linkedin || "", l.location || lp.city || "",
      cp.industry || l.industry || "", cp.employeeCount || "", cp.revenue || "", cp.founded || "",
      lp.seniority || "", career, techs, bs, fitText,
      l.opens, l.clicks, l.replies, l.calendar ? "Yes" : "No",
      l.linkedinAccepted ? "Yes" : "No", forms || "No",
      sd.salesColumn || "", sd.pipelineType || "", sd.notes || sd.pipeNote || "",
      sd._pushedToZoho ? "Yes" : "No"
    ];
  });

  const csvContent = [headers, ...rows].map(row =>
    row.map(cell => '"' + String(cell).replace(/"/g, '""') + '"').join(",")
  ).join("\n");

  const blob = new Blob(["﻿" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ABM_Target_List_" + new Date().toISOString().slice(0, 10) + ".csv";
  a.click();
  URL.revokeObjectURL(url);
  toast("Downloaded " + candidates.length + " ABM leads", "success");
}

// ── Zoho CRM Two-Way Sync ──

const ZOHO_STAGE_TO_SALES = {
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
  "Rejected/Not Interested Now": "Deal lost - Archive",
  "Qualification": "Appointment Booked",
  "Needs Analysis": "Follow up 1 pending",
  "Value Proposition": "Follow up 2 pending",
  "Identify Decision Makers": "Follow up 3 pending",
  "Proposal/Price Quote": "In legal negotiation",
  "Negotiation/Review": "In legal negotiation",
  "Closed Won": "Deal Won",
  "Closed Lost": "Deal lost - Archive",
  "Closed-Lost to Competition": "Deal lost - Archive"
};

const SALES_TO_ZOHO_STAGE = {
  "Appointment Booked": "Positive Response",
  "Follow up 1 pending": "Followup 1 Pending",
  "Follow up 2 pending": "Followup 2 pending",
  "Follow up 3 pending": "Followup 3 pending",
  "In legal negotiation": "Legal Negotiation",
  "Deal Won": "Deal Won",
  "Deal lost - Archive": "Archive",
  "Free Pilot": "Free Pilot"
};

async function zohoSyncPull() {
  const btn = document.getElementById("zohoSyncBtn");
  btn.disabled = true;
  btn.textContent = "⏳ Syncing...";
  try {
    const res = await fetch("/api/zoho/sync");
    const data = await res.json();
    if (data.error) { toast(data.error, "error"); return; }

    let imported = 0, updated = 0, pipelineMapped = 0;
    const emailMap = {};
    S.leads.forEach(l => { if (l.email) emailMap[l.email.toLowerCase()] = l; });

    const contactDealMap = data.contactDealMap || {};

    // Step 1: Process Zoho Contacts — match to existing Pie leads by email, import if new
    const zohoContactById = {};
    for (const zc of (data.contacts || [])) {
      zohoContactById[zc.id] = zc;
      const email = (zc.Email || "").toLowerCase();
      const zohoContactId = "zoho_contact_" + zc.id;

      let existing = email ? emailMap[email] : null;
      if (!existing) existing = S.leads.find(l => l.id === zohoContactId);

      if (existing) {
        if (!S.store[existing.id]) S.store[existing.id] = {};
        S.store[existing.id].zohoContactId = zc.id;
        S.store[existing.id].zohoModule = "Contacts";

        // Check if this contact has deals — map to pipeline stage
        const deals = contactDealMap[zc.id] || [];
        if (deals.length > 0) {
          const bestDeal = deals.sort((a, b) => new Date(b.Modified_Time || 0) - new Date(a.Modified_Time || 0))[0];
          const salesCol = ZOHO_STAGE_TO_SALES[bestDeal.Stage] || "Appointment Booked";
          S.store[existing.id].salesColumn = salesCol;
          S.store[existing.id].pipelineType = bestDeal.Pipeline || "";
          S.store[existing.id].zohoStage = bestDeal.Stage;
          S.store[existing.id].zohoAmount = bestDeal.Amount;
          S.store[existing.id].zohoClosingDate = bestDeal.Closing_Date;
          S.store[existing.id].zohoDealId = bestDeal.id;
          S.store[existing.id].zohoDealName = bestDeal.Deal_Name;
          pipelineMapped++;
        }
        updated++;
      } else {
        const lead = {
          id: zohoContactId, email: email || "",
          fullName: ((zc.First_Name || "") + " " + (zc.Last_Name || "")).trim(),
          firstName: zc.First_Name || "", lastName: zc.Last_Name || "",
          company: zc.Account_Name?.name || "", title: zc.Title || "",
          phone: zc.Phone || "",
          opens: 0, clicks: 0, replies: 0, botClicks: 0, score: 0, totalScore: 0,
          priority: "Low", stage: "New", events: [], bounced: false, calendar: false,
          owner: zc.Owner?.email || S.user?.email || "", createdAt: new Date().toISOString(),
          latest: "Zoho Contact", latestActivityDate: new Date().toISOString(),
          next: "Review", _manual: true
        };
        S.leads.push(lead);
        if (email) emailMap[email] = lead;

        const storeEntry = { zohoContactId: zc.id, zohoModule: "Contacts" };
        const deals = contactDealMap[zc.id] || [];
        if (deals.length > 0) {
          const bestDeal = deals.sort((a, b) => new Date(b.Modified_Time || 0) - new Date(a.Modified_Time || 0))[0];
          storeEntry.salesColumn = ZOHO_STAGE_TO_SALES[bestDeal.Stage] || "Appointment Booked";
          storeEntry.pipelineType = bestDeal.Pipeline || "";
          storeEntry.zohoStage = bestDeal.Stage;
          storeEntry.zohoAmount = bestDeal.Amount;
          storeEntry.zohoClosingDate = bestDeal.Closing_Date;
          storeEntry.zohoDealId = bestDeal.id;
          storeEntry.zohoDealName = bestDeal.Deal_Name;
          pipelineMapped++;
        }
        S.store[zohoContactId] = storeEntry;

        const mc = JSON.parse(localStorage.getItem("pie_manual_contacts") || "[]");
        mc.push(lead);
        localStorage.setItem("pie_manual_contacts", JSON.stringify(mc));
        imported++;
      }
    }

    // Step 2: Process Zoho Leads — import or link (no pipeline stage, just lead status)
    for (const zl of (data.leads || [])) {
      const email = (zl.Email || "").toLowerCase();
      const zohoLeadId = "zoho_lead_" + zl.id;

      let existing = email ? emailMap[email] : null;
      if (!existing) existing = S.leads.find(l => l.id === zohoLeadId);

      if (existing) {
        if (!S.store[existing.id]) S.store[existing.id] = {};
        S.store[existing.id].zohoLeadId = zl.id;
        if (!S.store[existing.id].zohoModule) S.store[existing.id].zohoModule = "Leads";
        S.store[existing.id].zohoStatus = zl.Lead_Status;
        S.store[existing.id].zohoSource = zl.Lead_Source;
        updated++;
      } else {
        const lead = {
          id: zohoLeadId, email: email || "",
          fullName: ((zl.First_Name || "") + " " + (zl.Last_Name || "")).trim(),
          firstName: zl.First_Name || "", lastName: zl.Last_Name || "",
          company: zl.Company || "", title: zl.Designation || "",
          phone: zl.Phone || "",
          opens: 0, clicks: 0, replies: 0, botClicks: 0, score: 0, totalScore: 0,
          priority: "Low", stage: "New", events: [], bounced: false, calendar: false,
          owner: zl.Owner?.email || S.user?.email || "", createdAt: new Date().toISOString(),
          latest: "Zoho Lead", latestActivityDate: new Date().toISOString(),
          next: "Review", _manual: true
        };
        S.leads.push(lead);
        if (email) emailMap[email] = lead;
        S.store[zohoLeadId] = { zohoLeadId: zl.id, zohoModule: "Leads", zohoStatus: zl.Lead_Status, zohoSource: zl.Lead_Source };
        const mc = JSON.parse(localStorage.getItem("pie_manual_contacts") || "[]");
        mc.push(lead);
        localStorage.setItem("pie_manual_contacts", JSON.stringify(mc));
        imported++;
      }
    }

    // Step 3: Process orphan Deals (deals without a contact match yet)
    for (const zd of (data.deals || [])) {
      const contactId = zd.Contact_Name?.id;
      if (contactId && zohoContactById[contactId]) continue; // already handled via contact

      const contactName = zd.Contact_Name?.name || zd.Deal_Name || "";
      const dealId = "zoho_deal_" + zd.id;
      const salesCol = ZOHO_STAGE_TO_SALES[zd.Stage] || "Appointment Booked";

      let matchedLead = S.leads.find(l => S.store[l.id]?.zohoDealId === zd.id);
      if (!matchedLead) matchedLead = S.leads.find(l => l.id === dealId);
      if (!matchedLead) {
        const lead = {
          id: dealId,
          fullName: contactName, firstName: contactName.split(" ")[0], lastName: contactName.split(" ").slice(1).join(" "),
          email: "", company: zd.Account_Name?.name || "", title: "",
          phone: "", opens: 0, clicks: 0, replies: 0, botClicks: 0, score: 0, totalScore: 0,
          priority: "Medium", stage: "Qualified", events: [], bounced: false, calendar: false,
          owner: zd.Owner?.email || S.user?.email || "", createdAt: new Date().toISOString(),
          latest: "Zoho Deal", latestActivityDate: new Date().toISOString(),
          next: "Follow up", _manual: true
        };
        S.leads.push(lead);
        const mc = JSON.parse(localStorage.getItem("pie_manual_contacts") || "[]");
        mc.push(lead);
        localStorage.setItem("pie_manual_contacts", JSON.stringify(mc));
        matchedLead = lead;
        imported++;
      }

      if (!S.store[matchedLead.id]) S.store[matchedLead.id] = {};
      S.store[matchedLead.id].salesColumn = salesCol;
      S.store[matchedLead.id].pipelineType = zd.Pipeline || "";
      S.store[matchedLead.id].zohoDealId = zd.id;
      S.store[matchedLead.id].zohoModule = "Deals";
      S.store[matchedLead.id].zohoAmount = zd.Amount;
      S.store[matchedLead.id].zohoStage = zd.Stage;
      S.store[matchedLead.id].zohoClosingDate = zd.Closing_Date;
      S.store[matchedLead.id].zohoDealName = zd.Deal_Name;
      pipelineMapped++;
    }

    saveStore();
    const zc = data.counts || {};
    toast(`Zoho sync: ${zc.deals || 0} deals, ${zc.contacts || 0} contacts fetched · ${imported} new, ${updated} linked, ${pipelineMapped} in pipeline`, "success");
    renderPage();
  } catch (err) {
    toast("Zoho sync failed: " + err.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "🔄 Sync Zoho CRM";
  }
}

async function zohoOutboxPush(leadId, action, details) {
  const lead = S.leads.find(l => l.id === leadId);
  const storeData = S.store[leadId] || {};
  try {
    await fetch("/api/zoho/outbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        leadId,
        zohoId: storeData.zohoId || null,
        zohoModule: storeData.zohoModule || null,
        email: lead?.email || "",
        fullName: lead?.fullName || "",
        company: lead?.company || "",
        salesColumn: storeData.salesColumn || "",
        pipelineType: storeData.pipelineType || "",
        zohoStage: SALES_TO_ZOHO_STAGE[details?.to] || details?.to || "",
        details
      })
    });
  } catch (e) { /* silently queue */ }
}

// ═══════════════════════════════════════════════════════════
// PAGE: Website Analytics
// ═══════════════════════════════════════════════════════════
function pgWebsite(v) {
  v.innerHTML = `
    <div style="display:flex;gap:8px;margin-bottom:16px;align-items:center;flex-wrap:wrap">
      <div style="display:flex;gap:4px;background:var(--bg-card);border-radius:8px;padding:3px;border:1px solid var(--border)">
        ${[{l:"7D",d:7},{l:"14D",d:14},{l:"28D",d:28},{l:"90D",d:90}].map(r =>
          `<button class="btn btn-sm wa-range-btn${r.d===28?" btn-primary":""}" data-days="${r.d}" style="border-radius:6px;min-width:42px">${r.l}</button>`
        ).join("")}
      </div>
      <button class="btn btn-sm" id="waRefresh" style="gap:4px">↻ Refresh</button>
      <span id="waStatus" style="margin-left:auto;font-size:12px;color:var(--text-muted)"></span>
    </div>
    <div id="waConnect" style="display:none">
      <div class="card" style="padding:40px;text-align:center;max-width:500px;margin:60px auto">
        <div style="font-size:48px;margin-bottom:16px">🔗</div>
        <h3 style="margin-bottom:8px">Connect Google Analytics & Search Console</h3>
        <p style="color:var(--text-secondary);margin:0 0 20px;font-size:14px">Link your Google account to unlock website performance metrics, search rankings, traffic sources, UTM campaign tracking, and AI visibility analysis.</p>
        <button class="btn btn-primary" id="waConnectBtn" style="padding:10px 28px;font-size:15px">Connect Google Account</button>
      </div>
    </div>
    <div id="waContent" style="display:none">
      <div style="display:flex;gap:0;margin-bottom:16px;border-bottom:2px solid var(--border)">
        <button class="wa-tab active" data-tab="overview" style="padding:10px 20px;border:none;background:none;font-weight:600;cursor:pointer;border-bottom:2px solid var(--primary);margin-bottom:-2px;color:var(--primary)">Overview</button>
        <button class="wa-tab" data-tab="search" style="padding:10px 20px;border:none;background:none;font-weight:600;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-2px;color:var(--text-secondary)">Search Console</button>
        <button class="wa-tab" data-tab="behavior" style="padding:10px 20px;border:none;background:none;font-weight:600;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-2px;color:var(--text-secondary)">User Behavior</button>
        <button class="wa-tab" data-tab="ai" style="padding:10px 20px;border:none;background:none;font-weight:600;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-2px;color:var(--text-secondary)">AI Visibility</button>
      </div>

      <!-- Overview tab -->
      <div class="wa-panel" id="waOverview">
        <div class="kpi-row" id="waKpis"></div>
        <div class="kpi-row" id="waKpis2" style="margin-top:8px"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px">
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">🔍</span> Top Search Queries</h3><div class="table-wrap" id="waQueriesOv" style="max-height:300px;overflow-y:auto"></div></div>
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">📡</span> Traffic Channels</h3><div class="table-wrap" id="waChannelsOv" style="max-height:300px;overflow-y:auto"></div></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px">
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">📄</span> Top Pages</h3><div class="table-wrap" id="waPagesOv" style="max-height:300px;overflow-y:auto"></div></div>
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">🏷️</span> UTM Campaigns</h3><div class="table-wrap" id="waUtmOv" style="max-height:300px;overflow-y:auto"></div></div>
        </div>
      </div>

      <!-- Search Console tab -->
      <div class="wa-panel" id="waSearch" style="display:none">
        <div class="kpi-row" id="waScKpis"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px">
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">🔑</span> Top Queries</h3><div class="table-wrap" id="waQueries" style="max-height:400px;overflow-y:auto"></div></div>
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">📄</span> Top Pages</h3><div class="table-wrap" id="waPages" style="max-height:400px;overflow-y:auto"></div></div>
        </div>
      </div>

      <!-- User Behavior tab (Clarity + GA4) -->
      <div class="wa-panel" id="waBehavior" style="display:none">
        <div class="kpi-row" id="waBhKpis"></div>
        <div class="kpi-row" id="waBhKpis2" style="margin-top:8px"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px">
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">📄</span> Pages by Engagement</h3><div class="table-wrap" id="waBhPages" style="max-height:350px;overflow-y:auto"></div></div>
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">📡</span> Traffic Channels</h3><div class="table-wrap" id="waBhChannels" style="max-height:350px;overflow-y:auto"></div></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-top:12px">
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">📱</span> Devices</h3><div class="table-wrap" id="waBhDevices"></div></div>
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">🌍</span> Top Countries</h3><div class="table-wrap" id="waBhCountries" style="max-height:260px;overflow-y:auto"></div></div>
          <div class="card"><h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">👆</span> Dead Clicks</h3><p style="padding:0 16px;font-size:11px;color:var(--text-muted);margin:0 0 6px">Non-interactive element clicks — UX issues</p><div class="table-wrap" id="waBhDeadClicks" style="max-height:220px;overflow-y:auto"></div></div>
        </div>
      </div>

      <!-- AI Visibility tab -->
      <div class="wa-panel" id="waAI" style="display:none">
        <div id="waAiContent"><div style="text-align:center;padding:40px;color:var(--text-muted)">Loading AI visibility analysis...</div></div>
      </div>
    </div>
    <div id="waLoading" style="display:none;text-align:center;padding:40px;color:var(--text-muted)">
      <div style="display:inline-block;width:32px;height:32px;border:3px solid var(--border);border-top-color:var(--primary);border-radius:50%;animation:spin 0.8s linear infinite"></div>
      <p style="margin-top:12px">Loading website analytics...</p>
    </div>
    <style>@keyframes spin{to{transform:rotate(360deg)}}</style>`;

  const statusEl = document.getElementById("waStatus");
  const connectEl = document.getElementById("waConnect");
  const contentEl = document.getElementById("waContent");
  const loadingEl = document.getElementById("waLoading");
  let waDays = 28;
  let cachedSc = null, cachedGa = null, cachedAi = null, cachedClarity = null, behaviorLoaded = false;

  // Tab switching
  v.querySelectorAll(".wa-tab").forEach(tab => tab.addEventListener("click", () => {
    v.querySelectorAll(".wa-tab").forEach(t => { t.style.borderBottomColor = "transparent"; t.style.color = "var(--text-secondary)"; t.classList.remove("active"); });
    tab.style.borderBottomColor = "var(--primary)"; tab.style.color = "var(--primary)"; tab.classList.add("active");
    v.querySelectorAll(".wa-panel").forEach(p => p.style.display = "none");
    const panelMap = { overview: "waOverview", search: "waSearch", behavior: "waBehavior", ai: "waAI" };
    document.getElementById(panelMap[tab.dataset.tab]).style.display = "block";
    if (tab.dataset.tab === "ai" && !cachedAi) loadAIVisibility();
    if (tab.dataset.tab === "behavior" && !behaviorLoaded) loadBehavior();
  }));

  // Period buttons
  v.querySelectorAll(".wa-range-btn").forEach(btn => btn.addEventListener("click", () => {
    v.querySelectorAll(".wa-range-btn").forEach(b => b.classList.remove("btn-primary"));
    btn.classList.add("btn-primary");
    waDays = +btn.dataset.days;
    cachedAi = null;
    cachedClarity = null;
    behaviorLoaded = false;
    checkAndLoad();
  }));

  function renderOverview(sc, analytics, clarity) {
    let kpi1 = "", kpi2 = "";
    if (sc && sc.daily) {
      const totClicks = sc.daily.reduce((s, d) => s + d.clicks, 0);
      const totImpr = sc.daily.reduce((s, d) => s + d.impressions, 0);
      const avgCtr = totImpr ? (totClicks / totImpr * 100).toFixed(1) : "0";
      const avgPos = sc.daily.length ? (sc.daily.reduce((s, d) => s + d.position, 0) / sc.daily.length).toFixed(1) : "—";
      kpi1 += kpiCard("Search Clicks", fmt(totClicks), waDays + " days", "blue");
      kpi1 += kpiCard("Impressions", fmt(totImpr), "Search appearances", "green");
      kpi1 += kpiCard("Avg CTR", avgCtr + "%", "Click-through rate", "yellow");
      kpi1 += kpiCard("Avg Position", avgPos, "Search ranking", "red");
    }
    const cl = clarity && clarity.overview;
    if (cl) {
      const engMin = Math.floor((cl.avgEngagementTime || 0) / 60);
      const engSec = Math.round((cl.avgEngagementTime || 0) % 60);
      kpi2 += kpiCard("Sessions", fmt(cl.totalSessions || 0), fmt(cl.uniqueUsers || 0) + " users", "blue");
      kpi2 += kpiCard("Engagement", engMin + "m " + engSec + "s", "Active time", "green");
      kpi2 += kpiCard("Scroll Depth", (cl.avgScrollDepth || 0).toFixed(0) + "%", "Avg scroll", "yellow");
      kpi2 += kpiCard("Bounce Rate", (cl.bounceRate || 0).toFixed(1) + "%", fmt(cl.totalDeadClicks || 0) + " dead clicks", "red");
    } else if (analytics && analytics.overview) {
      const o = analytics.overview;
      kpi2 += kpiCard("Sessions", fmt(o.sessions || 0), waDays + " days", "blue");
      kpi2 += kpiCard("Users", fmt(o.totalUsers || 0), fmt(o.newUsers || 0) + " new", "green");
      kpi2 += kpiCard("Page Views", fmt(o.screenPageViews || 0), "", "yellow");
      kpi2 += kpiCard("Bounce Rate", ((o.bounceRate || 0) * 100).toFixed(1) + "%", "", "red");
    }
    document.getElementById("waKpis").innerHTML = kpi1 || '<p style="color:var(--text-muted)">Search Console data unavailable</p>';
    document.getElementById("waKpis2").innerHTML = kpi2 || '<p style="color:var(--text-muted)">Site analytics data unavailable</p>';

    if (sc && !sc.error) {
      document.getElementById("waQueriesOv").innerHTML = waTable(["Query", "Clicks", "Pos"],
        (sc.topQueries || []).slice(0, 8).map(q => [esc(q.query), fmt(q.clicks), q.position.toFixed(1)]));
    }
    if (clarity && clarity.channels) {
      document.getElementById("waChannelsOv").innerHTML = waTable(["Channel", "Sessions", "Bounce %"],
        (clarity.channels || []).map(c => [esc(c.channel), fmt(c.sessions), c.bounceRate.toFixed(1) + "%"]));
    } else if (analytics && !analytics.error) {
      document.getElementById("waChannelsOv").innerHTML = waTable(["Source", "Sessions", "Users"],
        (analytics.sources || []).slice(0, 8).map(s => [esc(s.source || s.sessionSourceMedium), fmt(s.sessions), fmt(s.totalUsers)]));
    }
    if (clarity && clarity.topPages) {
      document.getElementById("waPagesOv").innerHTML = waTable(["Page", "Sessions", "Scroll %"],
        (clarity.topPages || []).slice(0, 8).map(p => [esc(p.url.replace(/https?:\/\/[^/]+/, "") || "/"), fmt(p.sessions), p.scrollDepth.toFixed(0) + "%"]));
    }
    if (analytics && !analytics.error) {
      document.getElementById("waUtmOv").innerHTML = waTable(["Campaign", "Sessions", "Bounce %"],
        (analytics.utmCampaigns || []).filter(c => c.campaign && c.campaign !== "(not set)").slice(0, 8).map(c => [esc(c.campaign), fmt(c.sessions), ((c.bounceRate || 0) * 100).toFixed(1) + "%"]));
    } else {
      document.getElementById("waUtmOv").innerHTML = '<p style="padding:16px;color:var(--text-muted)">Connect Google Analytics to see UTM campaigns</p>';
    }
  }

  function renderSearchConsole(sc) {
    if (!sc || sc.error) {
      const msg = sc && sc.error ? esc(sc.error) : "Search Console not available";
      document.getElementById("waScKpis").innerHTML = "";
      document.getElementById("waQueries").innerHTML = '<p style="padding:16px;color:var(--text-muted)">' + msg + '</p>';
      document.getElementById("waPages").innerHTML = '<p style="padding:16px;color:var(--text-muted)">' + msg + '</p>';
      return;
    }
    const totClicks = sc.daily.reduce((s, d) => s + d.clicks, 0);
    const totImpr = sc.daily.reduce((s, d) => s + d.impressions, 0);
    const avgCtr = totImpr ? (totClicks / totImpr * 100).toFixed(1) : "0";
    const avgPos = sc.daily.length ? (sc.daily.reduce((s, d) => s + d.position, 0) / sc.daily.length).toFixed(1) : "—";
    document.getElementById("waScKpis").innerHTML = kpiCard("Clicks", fmt(totClicks), "", "blue") + kpiCard("Impressions", fmt(totImpr), "", "green") + kpiCard("CTR", avgCtr + "%", "", "yellow") + kpiCard("Avg Position", avgPos, "", "red");
    document.getElementById("waQueries").innerHTML = waTable(["Query", "Clicks", "Impressions", "CTR", "Position"],
      (sc.topQueries || []).map(q => [esc(q.query), fmt(q.clicks), fmt(q.impressions), (q.ctr * 100).toFixed(1) + "%", q.position.toFixed(1)]));
    document.getElementById("waPages").innerHTML = waTable(["Page", "Clicks", "Impressions", "CTR", "Position"],
      (sc.topPages || []).map(p => [esc(p.page.replace(/https?:\/\/[^/]+/, "")), fmt(p.clicks), fmt(p.impressions), (p.ctr * 100).toFixed(1) + "%", p.position.toFixed(1)]));
  }

  async function loadBehavior() {
    const kpis1 = document.getElementById("waBhKpis");
    const kpis2 = document.getElementById("waBhKpis2");
    kpis1.innerHTML = '<p style="color:var(--text-muted)">Loading behavior data...</p>';
    kpis2.innerHTML = "";
    try {
      const [clRes, gaRes] = await Promise.allSettled([
        fetch("/api/clarity/dashboard").then(r => r.json()),
        fetch("/api/google/analytics?days=" + waDays).then(r => r.json())
      ]);
      const cl = clRes.status === "fulfilled" && !clRes.value.error ? clRes.value : null;
      const ga = gaRes.status === "fulfilled" && !gaRes.value.error ? gaRes.value : null;
      cachedClarity = cl;
      behaviorLoaded = true;

      if (cl) {
        const ov = cl.overview || {};
        const engMin = Math.floor((ov.avgEngagementTime || 0) / 60);
        const engSec = Math.round((ov.avgEngagementTime || 0) % 60);
        kpis1.innerHTML = kpiCard("Sessions", fmt(ov.totalSessions || 0), fmt(ov.uniqueUsers || 0) + " unique users", "blue")
          + kpiCard("Engagement", engMin + "m " + engSec + "s", "Active time per session", "green")
          + kpiCard("Pages / Session", (ov.pagesPerSession || 0).toFixed(1), "", "yellow")
          + kpiCard("Bounce Rate", (ov.bounceRate || 0).toFixed(1) + "%", "", "red");
        kpis2.innerHTML = kpiCard("Scroll Depth", (ov.avgScrollDepth || 0).toFixed(0) + "%", "Avg scroll", "blue")
          + kpiCard("Dead Clicks", fmt(ov.totalDeadClicks || 0), "Frustration signals", "yellow")
          + kpiCard("Rage Clicks", fmt(ov.totalRageClicks || 0), "Repeated rapid clicks", "red");
        if (ga && ga.overview) {
          kpis2.innerHTML += kpiCard("Page Views", fmt(ga.overview.screenPageViews || 0), "GA4", "green");
        }

        document.getElementById("waBhPages").innerHTML = waTable(["Page", "Sessions", "Scroll %", "Engagement"],
          (cl.topPages || []).map(p => [esc(p.url.replace(/https?:\/\/[^/]+/, "") || "/"), fmt(p.sessions), p.scrollDepth.toFixed(0) + "%", Math.round(p.engagementTime) + "s"]));
        document.getElementById("waBhChannels").innerHTML = waTable(["Channel", "Sessions", "Bounce %", "Engagement"],
          (cl.channels || []).map(c => [esc(c.channel), fmt(c.sessions), c.bounceRate.toFixed(1) + "%", Math.round(c.engagementTime) + "s"]));
        document.getElementById("waBhDevices").innerHTML = waTable(["Device", "Sessions", "Bounce %"],
          (cl.devices || []).map(d => [esc(d.device), fmt(d.sessions), d.bounceRate.toFixed(1) + "%"]));
        document.getElementById("waBhCountries").innerHTML = waTable(["Country", "Sessions"],
          (cl.countries || []).map(c => [esc(c.country), fmt(c.sessions)]));
        document.getElementById("waBhDeadClicks").innerHTML = waTable(["Page", "Clicks"],
          (cl.deadClicks || []).map(d => [esc(d.url.replace(/https?:\/\/[^/]+/, "") || "/"), fmt(d.count)]));
      } else {
        kpis1.innerHTML = '<p style="color:var(--text-muted)">Clarity data not available. Refresh from Claude Code to sync.</p>';
        if (ga) {
          const o = ga.overview || {};
          kpis2.innerHTML = kpiCard("Sessions", fmt(o.sessions || 0), "", "blue") + kpiCard("Users", fmt(o.totalUsers || 0), "", "green") + kpiCard("Page Views", fmt(o.screenPageViews || 0), "", "yellow") + kpiCard("Bounce Rate", ((o.bounceRate || 0) * 100).toFixed(1) + "%", "", "red");
          document.getElementById("waBhPages").innerHTML = waTable(["Page", "Views", "Users", "Duration"],
            (ga.topPages || []).map(p => [esc(p.page || p.pagePath), fmt(p.screenPageViews), fmt(p.totalUsers), Math.round(p.averageSessionDuration || 0) + "s"]));
          document.getElementById("waBhChannels").innerHTML = waTable(["Source", "Sessions", "Users"],
            (ga.sources || []).map(s => [esc(s.source || s.sessionSourceMedium), fmt(s.sessions), fmt(s.totalUsers)]));
        }
      }
    } catch (err) {
      kpis1.innerHTML = '<p style="color:var(--text-muted)">Error: ' + esc(err.message) + '</p>';
    }
  }

  async function loadAIVisibility() {
    const el = document.getElementById("waAiContent");
    el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted)"><div style="display:inline-block;width:24px;height:24px;border:3px solid var(--border);border-top-color:var(--primary);border-radius:50%;animation:spin 0.8s linear infinite"></div><p style="margin-top:8px">Analyzing AI visibility...</p></div>';
    try {
      const data = await fetch("/api/google/ai-visibility?days=" + waDays).then(r => r.json());
      if (data.error) { el.innerHTML = '<p style="padding:16px;color:var(--text-muted)">' + esc(data.error) + '</p>'; return; }
      cachedAi = data;
      const score = data.aiReadinessScore || 0;
      const scoreColor = score >= 70 ? "#34C38F" : score >= 40 ? "#F5A623" : "#E53E3E";
      const branded = data.branded || {};
      const nonBranded = data.nonBranded || {};
      const totalImpr = (branded.impressions || 0) + (nonBranded.impressions || 0);

      el.innerHTML = `
        <div style="display:grid;grid-template-columns:280px 1fr;gap:16px">
          <div class="card" style="padding:24px;text-align:center">
            <h3 style="margin-bottom:16px;font-size:14px;text-transform:uppercase;letter-spacing:1px;color:var(--text-secondary)">AI Readiness Score</h3>
            <div style="position:relative;width:140px;height:140px;margin:0 auto 16px">
              <svg viewBox="0 0 140 140" style="transform:rotate(-90deg)">
                <circle cx="70" cy="70" r="60" fill="none" stroke="var(--border)" stroke-width="10"/>
                <circle cx="70" cy="70" r="60" fill="none" stroke="${scoreColor}" stroke-width="10" stroke-dasharray="${score * 3.77} 377" stroke-linecap="round"/>
              </svg>
              <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column">
                <span style="font-size:36px;font-weight:800;color:${scoreColor}">${score}</span>
                <span style="font-size:11px;color:var(--text-muted)">out of 100</span>
              </div>
            </div>
            <p style="font-size:13px;color:var(--text-secondary);margin:0">${score >= 70 ? "Strong AI presence" : score >= 40 ? "Moderate — room to grow" : "Low — action needed"}</p>
          </div>
          <div>
            <div class="kpi-row">
              ${kpiCard("Page 1 Rankings", fmt(data.page1Count || 0), "of " + fmt(data.totalIndexedPages || 0) + " pages", "green")}
              ${kpiCard("Featured Snippet Zone", fmt(data.featuredSnippetCandidates || 0), "Top 3 positions", "blue")}
              ${kpiCard("Question Queries", fmt((data.questionQueries || []).length), "AI-citeable queries", "yellow")}
              ${kpiCard("Low Visibility Pages", fmt((data.lowVisibilityPages || []).length), "Position > 20", "red")}
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px">
              <div class="card" style="padding:16px">
                <h4 style="margin:0 0 8px;font-size:13px;color:var(--text-secondary)">Branded Search</h4>
                <div style="font-size:24px;font-weight:700">${fmt(branded.clicks || 0)} <span style="font-size:13px;font-weight:400;color:var(--text-muted)">clicks</span></div>
                <div style="font-size:12px;color:var(--text-muted);margin-top:4px">${fmt(branded.impressions || 0)} impressions · ${branded.queries || 0} queries</div>
                <div style="margin-top:8px;height:4px;background:var(--border);border-radius:2px;overflow:hidden">
                  <div style="height:100%;width:${totalImpr ? ((branded.impressions || 0) / totalImpr * 100) : 0}%;background:#34C38F;border-radius:2px"></div>
                </div>
              </div>
              <div class="card" style="padding:16px">
                <h4 style="margin:0 0 8px;font-size:13px;color:var(--text-secondary)">Non-Branded Search</h4>
                <div style="font-size:24px;font-weight:700">${fmt(nonBranded.clicks || 0)} <span style="font-size:13px;font-weight:400;color:var(--text-muted)">clicks</span></div>
                <div style="font-size:12px;color:var(--text-muted);margin-top:4px">${fmt(nonBranded.impressions || 0)} impressions · ${nonBranded.queries || 0} queries</div>
                <div style="margin-top:8px;height:4px;background:var(--border);border-radius:2px;overflow:hidden">
                  <div style="height:100%;width:${totalImpr ? ((nonBranded.impressions || 0) / totalImpr * 100) : 0}%;background:#2196F3;border-radius:2px"></div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px">
          <div class="card">
            <h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">🤖</span> AI-Citeable Queries</h3>
            <p style="padding:0 16px;font-size:12px;color:var(--text-muted);margin:0 0 8px">Question-based queries that AI engines like ChatGPT, Perplexity, and Google AI Overviews may cite</p>
            <div class="table-wrap" style="max-height:300px;overflow-y:auto">
              ${waTable(["Query", "Impressions", "Clicks", "Position"], (data.questionQueries || []).map(q => [esc(q.query), fmt(q.impressions), fmt(q.clicks), q.position.toFixed(1)]))}
            </div>
          </div>
          <div class="card">
            <h3 style="padding:16px 16px 8px;display:flex;align-items:center;gap:8px"><span style="font-size:18px">⚠️</span> Low Visibility Pages</h3>
            <p style="padding:0 16px;font-size:12px;color:var(--text-muted);margin:0 0 8px">Pages with impressions but ranked beyond page 2 — optimization opportunities</p>
            <div class="table-wrap" style="max-height:300px;overflow-y:auto">
              ${waTable(["Page", "Position", "Impressions"], (data.lowVisibilityPages || []).map(p => [esc((p.page || "").replace(/https?:\/\/[^/]+/, "")), p.position, fmt(p.impressions)]))}
            </div>
          </div>
        </div>`;
    } catch (err) {
      el.innerHTML = '<p style="padding:16px;color:var(--text-muted)">Error loading AI visibility: ' + esc(err.message) + '</p>';
    }
  }

  async function checkAndLoad() {
    statusEl.textContent = "Checking connection...";
    try {
      const [stRes, clRes] = await Promise.allSettled([
        fetch("/api/google/status").then(r => r.json()),
        fetch("/api/clarity/dashboard").then(r => r.json())
      ]);
      const st = stRes.status === "fulfilled" ? stRes.value : { connected: false };
      cachedClarity = clRes.status === "fulfilled" && !clRes.value.error ? clRes.value : null;

      if (!st.connected && !cachedClarity) {
        connectEl.style.display = "block";
        contentEl.style.display = "none";
        statusEl.textContent = st.configured ? "Not connected" : "Google OAuth not configured";
        return;
      }
      connectEl.style.display = "none";
      contentEl.style.display = "block";
      loadingEl.style.display = "block";
      statusEl.textContent = "Fetching data...";

      let gscData = null, gaData = null;
      if (st.connected) {
        const [gsc, ga] = await Promise.allSettled([
          fetch("/api/google/search-console?days=" + waDays).then(r => r.json()),
          fetch("/api/google/analytics?days=" + waDays).then(r => r.json())
        ]);
        gscData = gsc.status === "fulfilled" ? gsc.value : null;
        gaData = ga.status === "fulfilled" ? ga.value : null;
        cachedSc = gscData;
        cachedGa = gaData;
      }

      loadingEl.style.display = "none";
      renderOverview(gscData, gaData, cachedClarity);
      renderSearchConsole(gscData);
      statusEl.textContent = "Last updated: " + new Date().toLocaleTimeString();
    } catch (err) {
      statusEl.textContent = "Error: " + err.message;
      loadingEl.style.display = "none";
    }
  }

  document.getElementById("waConnectBtn").addEventListener("click", async () => {
    const r = await fetch("/api/google/auth").then(r => r.json());
    if (r.authUrl) window.location.href = r.authUrl;
    else toast(r.error || "Failed to start Google auth", "danger");
  });
  document.getElementById("waRefresh").addEventListener("click", () => { cachedAi = null; cachedClarity = null; checkAndLoad(); });
  checkAndLoad();
}

function waTable(headers, rows) {
  if (!rows.length) return '<p style="padding:16px;color:var(--text-muted)">No data</p>';
  return '<table class="data-table"><thead><tr>' + headers.map(h => '<th>' + h + '</th>').join("") + '</tr></thead><tbody>' +
    rows.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join("") + '</tr>').join("") + '</tbody></table>';
}

// ═══════════════════════════════════════════════════════════
// PAGE: LinkedIn Analytics
// ═══════════════════════════════════════════════════════════
async function pgLinkedin(v) {
  v.innerHTML = `
    <div style="display:flex;gap:8px;margin-bottom:16px;align-items:center;flex-wrap:wrap">
      <h2 style="margin:0;font-size:20px">LinkedIn Analytics</h2>
      <small style="color:var(--text-muted)">via Buffer</small>
      <span style="margin-left:auto;font-size:12px;color:var(--text-muted)" id="liStatus">Loading...</span>
    </div>
    <div id="liMetrics"></div>
    <div id="liPosts"><div class="card" style="padding:40px;text-align:center"><div class="spinner"></div> Loading Buffer data...</div></div>`;

  try {
    const chRes = await fetch("/api/buffer/channels", { headers: { Authorization: "Bearer " + S.token } });
    const chData = await chRes.json();
    if (chData.error) { document.getElementById("liPosts").innerHTML = `<div class="card" style="padding:30px;text-align:center"><p style="color:#e74c3c">${esc(chData.error)}</p><p style="font-size:12px;color:var(--text-muted)">Add BUFFER_API_KEY to environment variables</p></div>`; return; }

    const linkedinChannels = (chData.channels || []).filter(c => c.service === "linkedin");
    const orgId = chData.orgs?.[0]?.id;
    if (!linkedinChannels.length) { document.getElementById("liPosts").innerHTML = `<div class="card" style="padding:30px;text-align:center"><p>No LinkedIn channels found in Buffer.</p><p style="font-size:12px;color:var(--text-muted)">Connect your LinkedIn page in Buffer first.</p></div>`; return; }

    const ch = linkedinChannels[0];
    document.getElementById("liStatus").textContent = `Channel: ${ch.name} (${ch.service})`;

    const [metRes, postRes] = await Promise.all([
      fetch(`/api/buffer/metrics?organizationId=${orgId}&channelId=${ch.id}`, { headers: { Authorization: "Bearer " + S.token } }),
      fetch(`/api/buffer/posts?organizationId=${orgId}&channelId=${ch.id}&first=30`, { headers: { Authorization: "Bearer " + S.token } })
    ]);
    const metData = await metRes.json();
    const postData = await postRes.json();

    const m30 = {};
    for (const m of (metData.last30?.metrics || [])) m30[m.type] = m.value;
    const m90 = {};
    for (const m of (metData.last90?.metrics || [])) m90[m.type] = m.value;

    document.getElementById("liMetrics").innerHTML = `
      <div class="card" style="margin-bottom:16px">
        <h4 style="margin:0 0 12px">Performance Overview</h4>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <div class="kpi-row" style="margin:0;gap:8px;flex:1">
            ${kpiCard("Posts (30d)", fmt(m30.postCount || 0), "", "blue")}
            ${kpiCard("Reactions", fmt(m30.reactions || 0), "30 days", "green")}
            ${kpiCard("Comments", fmt(m30.comments || 0), "30 days", "yellow")}
            ${kpiCard("Reposts", fmt(m30.reposts || 0), "30 days", "purple")}
            ${kpiCard("Impressions", fmt(m30.impressions || 0), "30 days", "blue")}
          </div>
        </div>
        <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border)">
          <small style="color:var(--text-muted)">90-day totals: ${fmt(m90.postCount || 0)} posts · ${fmt(m90.reactions || 0)} reactions · ${fmt(m90.comments || 0)} comments · ${fmt(m90.impressions || 0)} impressions</small>
        </div>
      </div>`;

    const posts = postData.posts || [];
    if (!posts.length) {
      document.getElementById("liPosts").innerHTML = `<div class="card" style="padding:20px;text-align:center;color:var(--text-muted)">No published posts found.</div>`;
      return;
    }

    const postRows = posts.map(p => {
      const pm = {};
      for (const m of (p.metrics || [])) pm[m.type || m.name] = m.value;
      const date = p.publishedAt ? new Date(p.publishedAt).toLocaleDateString() : "—";
      const text = (p.text || "").substring(0, 120) + ((p.text || "").length > 120 ? "..." : "");
      const engagement = (pm.reactions || 0) + (pm.comments || 0) + (pm.reposts || 0);
      return `<tr>
        <td style="font-size:11px;white-space:nowrap">${date}</td>
        <td style="font-size:11px;max-width:300px;overflow:hidden;text-overflow:ellipsis">${esc(text)}</td>
        <td style="text-align:center">${fmt(pm.impressions || pm.reach || 0)}</td>
        <td style="text-align:center">${fmt(pm.reactions || 0)}</td>
        <td style="text-align:center">${fmt(pm.comments || 0)}</td>
        <td style="text-align:center">${fmt(pm.reposts || 0)}</td>
        <td style="text-align:center"><strong>${fmt(engagement)}</strong></td>
      </tr>`;
    }).join("");

    document.getElementById("liPosts").innerHTML = `
      <div class="card">
        <h4 style="margin:0 0 12px">Recent Posts (${posts.length})</h4>
        <div style="overflow-x:auto">
          <table class="data-table" style="width:100%">
            <thead><tr><th>Date</th><th>Post</th><th style="text-align:center">Impressions</th><th style="text-align:center">Reactions</th><th style="text-align:center">Comments</th><th style="text-align:center">Reposts</th><th style="text-align:center">Total Eng.</th></tr></thead>
            <tbody>${postRows}</tbody>
          </table>
        </div>
      </div>`;
  } catch (err) {
    document.getElementById("liPosts").innerHTML = `<div class="card" style="padding:20px;text-align:center;color:#e74c3c">Error: ${esc(err.message)}</div>`;
  }
}

// ═══════════════════════════════════════════════════════════
// PAGE: Insights
// ═══════════════════════════════════════════════════════════
function pgInsights(v) {
  const leads = S.leads;

  // Content signals: all clicked URLs, grouped by base URL (strip UTM params)
  const urlCounts = {};
  for (const l of leads) for (const ev of (l.events || [])) {
    if (ev.url && /click/i.test(ev.type || "")) {
      try { const u = new URL(ev.url); u.search = ""; let base = u.href.replace(/%20/g, "").replace(/\s+/g, "").replace(/\/+$/, ""); if(/calendar\.google|calendly|appointments/i.test(base)) base = "https://calendar.google.com/booking"; if(/linkedin\.com.*newsletter/i.test(base)) base = "https://linkedin.com/newsletter"; urlCounts[base] = (urlCounts[base] || 0) + 1; } catch(e) { urlCounts[ev.url] = (urlCounts[ev.url] || 0) + 1; }
    }
  }
  const topContent = Object.entries(urlCounts).filter(([u]) => !/from-email-sig|unsubscribe|lemlist|tracking/i.test(u) && !/^https?:\/\/(www\.)?example\.com\/?$/i.test(u)).sort((a, b) => b[1] - a[1]);

  // Title distribution
  const titleCounts = {};
  for (const l of leads) {
    const t = (l.title || "").toLowerCase();
    const bucket = /chief|ceo|cfo|founder|president/i.test(t) ? "C-Suite" : /vp|vice president|svp|evp|head of/i.test(t) ? "VP/Head" : /director|dean/i.test(t) ? "Director" : /manager|lead/i.test(t) ? "Manager" : t ? "Other" : "Unknown";
    titleCounts[bucket] = (titleCounts[bucket] || 0) + 1;
  }

  // Company distribution (top 10)
  const companyCounts = {};
  for (const l of leads) if (l.company) companyCounts[l.company] = (companyCounts[l.company] || 0) + 1;
  const topCompanies = Object.entries(companyCounts).sort((a, b) => b[1] - a[1]).slice(0, 10);

  v.innerHTML = `
    <div style="display:flex;justify-content:flex-end;margin-bottom:8px"><button class="btn btn-secondary btn-sm" onclick="exportInsights()">⬇ Export Insights</button></div>
    <div class="card-grid">
      <div class="card">
        <h3>Buyer Fit Distribution</h3>
        <div style="padding:16px">${donutChart(Object.entries(titleCounts).map(([k, v]) => ({ label: k, value: v })))}</div>
      </div>
      <div class="card">
        <h3>Top Companies by Contacts</h3>
        <div style="padding:16px">${barChart(topCompanies.map(([k, v]) => ({ label: k.slice(0, 12), value: v })))}</div>
      </div>
    </div>

    <div class="card" style="margin-top:16px">
      <h3 style="margin-bottom:12px">Content Signals — Most Clicked URLs</h3>
      ${topContent.length ? `<table class="data-table"><thead><tr><th>URL</th><th>Clicks</th></tr></thead><tbody>
        ${topContent.map(([url, count]) => { let label = url; try { const u = new URL(url); if(/calendar\.google|calendly|appointments/i.test(url)) label = "Calendar Booking Link"; else if(/linkedin\.com.*newsletter/i.test(url)) label = "LinkedIn Newsletter"; else if(/linkedin\.com/i.test(url)) label = "LinkedIn Profile"; else { label = decodeURIComponent(u.pathname).replace(/^\/|\/$/g, "").replace(/-/g, " ").trim(); if(!label) label = u.hostname; } } catch(e) {} return `<tr><td><a href="${esc(url)}" target="_blank" title="${esc(url)}">${esc(label)}</a></td><td>${count}</td></tr>`; }).join("")}
      </tbody></table>` : `<div class="empty-state"><p>No qualified clicks yet</p></div>`}
    </div>

    <div class="card" style="margin-top:16px">
      <h3 style="margin-bottom:12px">Engagement Heatmap by Campaign × Priority</h3>
      <table class="data-table"><thead><tr><th>Campaign</th>${PRIORITIES.slice(0, 4).map(p => `<th>${p}</th>`).join("")}<th>Total</th></tr></thead><tbody>
        ${S.campaigns.slice(0, 15).map(c => {
          const cl = S.leads.filter(l => l.campaignId === c.id);
          return `<tr><td>${esc(c.name).slice(0, 30)}</td>${PRIORITIES.slice(0, 4).map(p => `<td>${cl.filter(l => (l.priority || "").includes(p)).length}</td>`).join("")}<td><strong>${cl.length}</strong></td></tr>`;
        }).join("")}
      </tbody></table>
    </div>`;
}

// ═══════════════════════════════════════════════════════════
// PAGE: Reports — with date filtering & performance over time
// ═══════════════════════════════════════════════════════════
function pgReports(v) {
  const camps = S.campaigns;
  const today = new Date();
  const defaults = { start: isoDate(daysAgo(30)), end: isoDate(today) };
  if (!S.reportRange) S.reportRange = { ...defaults };

  v.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:12px">
        <h3>Performance Report</h3>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <button class="btn btn-ghost btn-sm rpt-preset" data-days="7">7 days</button>
          <button class="btn btn-ghost btn-sm rpt-preset" data-days="14">14 days</button>
          <button class="btn btn-ghost btn-sm rpt-preset" data-days="30">30 days</button>
          <button class="btn btn-ghost btn-sm rpt-preset" data-days="90">90 days</button>
          <button class="btn btn-ghost btn-sm rpt-preset" data-days="0">All time</button>
          <input type="date" class="form-input" id="rptStart" value="${S.reportRange.start}" style="width:140px" />
          <span style="color:var(--text-muted)">to</span>
          <input type="date" class="form-input" id="rptEnd" value="${S.reportRange.end}" style="width:140px" />
          <button class="btn btn-secondary btn-sm" id="rptExport">Export CSV</button>
        </div>
      </div>
      <div id="rptContent"></div>
    </div>`;

  function renderReport() {
    const startDate = S.reportRange.start ? new Date(S.reportRange.start + "T00:00:00") : null;
    const endDate = S.reportRange.end ? new Date(S.reportRange.end + "T23:59:59") : null;

    const allEvents = [];
    for (const l of S.leads) for (const ev of (l.events || [])) {
      if (ev.date) allEvents.push({ ...ev, leadId: l.id, lead: l });
    }

    const filtered = allEvents.filter(ev => {
      if (!ev.date) return false;
      const d = new Date(ev.date);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    });

    const leadsInRange = new Set(filtered.map(ev => ev.leadId));
    const rangeLeads = S.leads.filter(l => leadsInRange.has(l.id));
    const rangeOpens = filtered.filter(ev => (ev.type || "").toLowerCase().includes("open")).length;
    const rangeClicks = filtered.filter(ev => (ev.type || "").toLowerCase().includes("click") && ev.qualifiedClick).length;
    const rangeReplies = filtered.filter(ev => (ev.type || "").toLowerCase().includes("reply") || (ev.type || "").toLowerCase().includes("interested")).length;
    const rangeCalendar = filtered.filter(ev => ev.clickCategory === "Calendar link click").length;

    // Weekly buckets for performance over time
    const weekBuckets = buildTimeBuckets(filtered, startDate, endDate);

    const container = document.getElementById("rptContent");
    container.innerHTML = `
      <p style="color:var(--text-secondary);margin-bottom:16px">
        ${startDate ? shortDate(startDate) : "All time"} ${endDate ? "– " + shortDate(endDate) : ""} ·
        ${fmt(filtered.length)} events from ${fmt(leadsInRange.size)} contacts
      </p>

      <div class="kpi-row">
        ${kpiCard("Active Contacts", fmt(leadsInRange.size), `of ${fmt(S.leads.length)} total`, "blue")}
        ${kpiCard("Opens", fmt(rangeOpens), `in period`, "green")}
        ${kpiCard("Clicks", fmt(rangeClicks), "Qualified only", "yellow")}
        ${kpiCard("Replies", fmt(rangeReplies), rangeCalendar ? `+ ${rangeCalendar} calendar` : "", "red")}
      </div>

      <div class="card-grid" style="margin-top:16px">
        <div class="card">
          <h3>Performance Over Time</h3>
          <div style="padding:16px" id="rptTimeline"></div>
        </div>
        <div class="card">
          <h3>Period Comparison</h3>
          <div style="padding:16px" id="rptComparison"></div>
        </div>
      </div>

      <div class="card-grid" style="margin-top:16px">
        <div class="card">
          <h3>Priority Breakdown (Period)</h3>
          <table class="data-table" style="margin-top:12px"><thead><tr><th>Priority</th><th>Count</th><th>%</th><th>Avg Score</th></tr></thead><tbody>
            ${PRIORITIES.map(p => {
              const group = rangeLeads.filter(l => (l.priority || "").includes(p));
              return `<tr><td>${priorityBadge(p)}</td><td>${group.length}</td><td>${pct(group.length, rangeLeads.length)}</td><td>${avg(group, "score")}</td></tr>`;
            }).join("")}
          </tbody></table>
        </div>
        <div class="card">
          <h3>Track Performance (Period)</h3>
          <table class="data-table" style="margin-top:12px"><thead><tr><th>Track</th><th>Contacts</th><th>Events</th></tr></thead><tbody>
            ${TRACKS.map(t => {
              const tLeads = rangeLeads.filter(l => (l.track || "").includes(t));
              const tEvents = filtered.filter(ev => (ev.lead?.track || "").includes(t));
              return `<tr><td>${t}</td><td>${tLeads.length}</td><td>${tEvents.length}</td></tr>`;
            }).join("")}
          </tbody></table>
        </div>
      </div>

      ${(() => {
        const os = getCallOutcomeStats();
        if (!os._total) return "";
        return `<div class="card" style="margin-top:16px">
          <h3>Call Outcome Summary</h3>
          <div class="kpi-row" style="margin-top:12px">
            ${kpiCard("Total Calls", fmt(os._total), "", "blue")}
            ${kpiCard("Interested", fmt((os["Interested"]||0) + (os["Contact in Future"]||0)), "", "green")}
            ${kpiCard("Not Interested", fmt(os["Not Interested"]||0), "", "red")}
            ${kpiCard("VM Sent", fmt(os["VM Sent"]||0), "", "yellow")}
          </div>
          <table class="data-table" style="margin-top:12px"><thead><tr><th>Outcome</th><th>Count</th><th>%</th></tr></thead><tbody>
            ${getCallOutcomes().map(o => "<tr><td>" + esc(o) + "</td><td>" + fmt(os[o]||0) + "</td><td>" + pct(os[o]||0, os._total) + "</td></tr>").join("")}
          </tbody></table>
        </div>`;
      })()}

      <div class="card" style="margin-top:16px">
        <h3>Campaign Leaderboard</h3>
        <table class="data-table" style="margin-top:12px"><thead><tr><th>Campaign</th><th>Leads</th><th>Score</th><th>Replies</th><th>Calendar</th><th>Status</th></tr></thead><tbody>
          ${[...camps].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 15).map(c =>
            `<tr><td>${esc(c.name)}</td><td>${fmt(c.leads)}</td><td>${scorePill(c.score || 0)}</td><td>${fmt(c.replies)}</td><td>${fmt(c.calendarClicks)}</td><td><span class="badge ${c.status === "Sales Ready" ? "badge-green" : "badge-gray"}">${esc(c.status || "—")}</span></td></tr>`
          ).join("")}
        </tbody></table>
      </div>

      <div class="card" style="margin-top:16px">
        <h3>Title Engagement Analysis</h3>
        <p style="color:var(--text-secondary);margin:8px 0 12px;font-size:12px">Which titles are most engaged across all campaigns in the selected period</p>
        <div id="rptTitleEngagement"></div>
      </div>`;

    // Render title engagement table
    const te = titleEngagement(rangeLeads);
    document.getElementById("rptTitleEngagement").innerHTML = `<table class="data-table"><thead><tr><th>Title Category</th><th>Contacts</th><th>Opens</th><th>Clicks</th><th>Replies</th><th>Calendar</th><th>Avg Score</th><th>Eng. Rate</th></tr></thead><tbody>
      ${te.map(r => {
        const engRate = r.count ? Math.round(((r.clicks + r.replies + r.calendar) / r.count) * 100) : 0;
        return "<tr><td><strong>" + esc(r.label) + "</strong></td><td>" + r.count + "</td><td>" + r.opens + "</td><td>" + r.clicks + "</td><td>" + r.replies + "</td><td>" + r.calendar + "</td><td>" + scorePill(r.avgScore) + "</td><td>" + engRate + "%</td></tr>";
      }).join("")}
    </tbody></table>`;

    // Render performance over time chart
    document.getElementById("rptTimeline").innerHTML = barChart(
      weekBuckets.map(b => ({ label: b.label, value: b.events })), 180
    );

    // Render comparison: current period vs previous period of same length
    const periodDays = startDate && endDate ? Math.round((endDate - startDate) / 86400000) : 0;
    if (periodDays > 0) {
      const prevStart = new Date(startDate.getTime() - periodDays * 86400000);
      const prevEnd = new Date(startDate.getTime() - 1);
      const prevEvents = allEvents.filter(ev => {
        const d = new Date(ev.date);
        return d >= prevStart && d <= prevEnd;
      });
      const prevOpens = prevEvents.filter(ev => (ev.type || "").toLowerCase().includes("open")).length;
      const prevClicks = prevEvents.filter(ev => (ev.type || "").toLowerCase().includes("click") && ev.qualifiedClick).length;
      const prevReplies = prevEvents.filter(ev => (ev.type || "").toLowerCase().includes("reply")).length;
      const prevContacts = new Set(prevEvents.map(ev => ev.leadId)).size;

      document.getElementById("rptComparison").innerHTML = `
        <table class="data-table"><thead><tr><th>Metric</th><th>Current</th><th>Previous</th><th>Change</th></tr></thead><tbody>
          ${compRow("Active Contacts", leadsInRange.size, prevContacts)}
          ${compRow("Opens", rangeOpens, prevOpens)}
          ${compRow("Clicks", rangeClicks, prevClicks)}
          ${compRow("Replies", rangeReplies, prevReplies)}
          ${compRow("Total Events", filtered.length, prevEvents.length)}
        </tbody></table>
        <small style="color:var(--text-muted);display:block;margin-top:8px">Comparing ${shortDate(startDate)}–${shortDate(endDate)} vs ${shortDate(prevStart)}–${shortDate(prevEnd)}</small>`;
    } else {
      document.getElementById("rptComparison").innerHTML = `<div class="empty-state"><p>Select a date range to compare periods</p></div>`;
    }
  }

  renderReport();

  document.getElementById("rptStart").addEventListener("change", e => { S.reportRange.start = e.target.value; renderReport(); });
  document.getElementById("rptEnd").addEventListener("change", e => { S.reportRange.end = e.target.value; renderReport(); });
  v.querySelectorAll(".rpt-preset").forEach(btn => btn.addEventListener("click", () => {
    const days = Number(btn.dataset.days);
    if (days === 0) { S.reportRange = { start: "", end: "" }; }
    else { S.reportRange = { start: isoDate(daysAgo(days)), end: isoDate(today) }; }
    document.getElementById("rptStart").value = S.reportRange.start;
    document.getElementById("rptEnd").value = S.reportRange.end;
    renderReport();
  }));
  document.getElementById("rptExport").addEventListener("click", exportCSV);
}

function compRow(label, current, previous) {
  const diff = current - previous;
  const pctChange = previous > 0 ? Math.round((diff / previous) * 100) : (current > 0 ? 100 : 0);
  const arrow = diff > 0 ? "↑" : diff < 0 ? "↓" : "—";
  const color = diff > 0 ? "var(--success)" : diff < 0 ? "var(--danger)" : "var(--text-muted)";
  return `<tr><td>${label}</td><td>${fmt(current)}</td><td>${fmt(previous)}</td><td style="color:${color};font-weight:600">${arrow} ${Math.abs(pctChange)}%</td></tr>`;
}

function buildTimeBuckets(events, startDate, endDate) {
  if (!events.length) return [];
  const start = startDate || new Date(Math.min(...events.map(e => new Date(e.date))));
  const end = endDate || new Date();
  const totalDays = Math.max(1, Math.round((end - start) / 86400000));
  const bucketSize = totalDays <= 14 ? 1 : totalDays <= 60 ? 7 : 30;
  const buckets = [];
  for (let d = new Date(start); d <= end;) {
    const bEnd = new Date(d.getTime() + bucketSize * 86400000 - 1);
    const bEvents = events.filter(ev => { const ed = new Date(ev.date); return ed >= d && ed <= bEnd; });
    const label = bucketSize === 1 ? shortDate(d) : `${shortDate(d)}`;
    buckets.push({ label, start: new Date(d), end: bEnd, events: bEvents.length, opens: bEvents.filter(e => (e.type || "").toLowerCase().includes("open")).length, clicks: bEvents.filter(e => (e.type || "").toLowerCase().includes("click") && e.qualifiedClick).length });
    d = new Date(d.getTime() + bucketSize * 86400000);
  }
  return buckets;
}

function daysAgo(n) { const d = new Date(); d.setDate(d.getDate() - n); return d; }
function isoDate(d) { return d.toISOString().slice(0, 10); }

function downloadCSV(headers, rows, filename) {
  const csv = [headers, ...rows].map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = filename + "-" + new Date().toISOString().slice(0, 10) + ".csv"; a.click();
  toast("Downloaded " + filename, "success");
}

function fullLeadRow(l) {
  const events = (l.events || []);
  const clickedUrls = [...new Set(events.filter(e => e.url && /click/i.test(e.type || "")).map(e => e.url))].join(" | ");
  const replyDates = events.filter(e => /repl/i.test(e.type || "")).map(e => e.date || "").join(", ");
  const lastActivity = events.length ? (events[events.length - 1].label || events[events.length - 1].type || "") : "";
  const lastDate = events.length ? (events[events.length - 1].date || "") : "";
  return [l.fullName, l.email, l.title, l.company, l.industry || "", l.track || "Commercial",
    l.score, l.buyerFit || 0, l.totalScore || l.score, l.priority, l.stage,
    l.opens || 0, l.clicks || 0, l.botClicks || 0, l.replies || 0, l.calendar ? "Yes" : "No",
    l.bounced ? "Yes" : "No", l.campaign, l.phone || "", l.linkedin || "",
    l.next || "", l.owner || "", clickedUrls, replyDates, lastActivity, lastDate];
}
const FULL_LEAD_HEADERS = ["Name", "Email", "Title", "Company", "Industry", "Track",
  "Engagement Score", "Buyer Fit Score", "Total Score", "Priority", "Stage",
  "Opens", "Clicks", "Bot Clicks", "Replies", "Calendar Click",
  "Bounced", "Campaign", "Phone", "LinkedIn",
  "Next Step", "Owner", "Clicked URLs", "Reply Dates", "Last Activity", "Last Activity Date"];

function exportCSV() {
  downloadCSV(FULL_LEAD_HEADERS, S.leads.map(fullLeadRow), "pie-all-leads");
}

function exportDashboard() {
  const tbt = titleBreakdownByTrack(S.leads);
  const rows = [];
  for (const [track, data] of Object.entries(tbt)) {
    for (const [title, count] of Object.entries(data.titles || {})) {
      rows.push([track, title, count, data.total, ((count / Math.max(data.total, 1)) * 100).toFixed(1) + "%"]);
    }
  }
  downloadCSV(["Track", "Title", "Count", "Track Total", "Percentage"], rows, "pie-dashboard-titles");
}

function exportCampaigns() {
  const headers = ["Campaign", "Track", "Status", "Leads", "Opens", "Clicks", "Replies", "Calendar Clicks", "Score"];
  const rows = S.campaigns.map(c => [c.name, c.track || "", c.status || c.campaignStatus || "", c.leads, c.opens, c.clicks, c.replies, c.calendarClicks || 0, c.score]);
  downloadCSV(headers, rows, "pie-campaigns");
}

function exportContacts() {
  const filtered = filteredLeads();
  downloadCSV(FULL_LEAD_HEADERS, filtered.map(fullLeadRow), "pie-contacts");
}

function exportPipeline() {
  const pipeLeads = S.leads.filter(l => l.score > 0 || l.replies > 0 || l.clicks > 0 || l.calendar || (l.priority || "").includes("High") || (l.priority || "").includes("Medium"));
  downloadCSV(FULL_LEAD_HEADERS, pipeLeads.map(fullLeadRow), "pie-pipeline");
}

function exportSalesFull() {
  const cols = getSalesColumns();
  const salesLeads = S.leads.filter(l => { const sd = S.store[l.id]; return sd && sd.salesColumn; });
  const headers = [...FULL_LEAD_HEADERS, "Sales Column", "Pipeline Type", "Pipeline Note", "Tags"];
  const rows = salesLeads.map(l => {
    const sd = S.store[l.id] || {};
    const tags = getSalesTags();
    const tagLabels = (sd.salesTags || []).map(tid => { const t = tags.find(x => x.id === tid); return t ? t.label : tid; }).join(", ");
    return [...fullLeadRow(l), sd.salesColumn || "", sd.pipelineType || "", sd.pipeNote || "", tagLabels];
  });
  downloadCSV(headers, rows, "pie-sales-full");
}

function exportSalesSnapshot() {
  const cols = getSalesColumns();
  const tags = getSalesTags();
  const salesLeads = S.leads.filter(l => { const sd = S.store[l.id]; return sd && sd.salesColumn; });
  const headers = ["Name", "Company", "Sales Column", "Pipeline Type", "Tags", "Note", "Score", "Priority", "Owner"];
  const rows = salesLeads.map(l => {
    const sd = S.store[l.id] || {};
    const tagLabels = (sd.salesTags || []).map(tid => { const t = tags.find(x => x.id === tid); return t ? t.label : tid; }).join(", ");
    return [l.fullName, l.company, sd.salesColumn || "", sd.pipelineType || "", tagLabels, sd.pipeNote || "", l.totalScore || l.score, l.priority, (l.owner || "").split("@")[0]];
  });
  downloadCSV(headers, rows, "pie-sales-snapshot");
}

function exportInsights() {
  const urlCounts = {};
  for (const l of S.leads) for (const ev of (l.events || [])) {
    if (ev.url && /click/i.test(ev.type || "")) {
      try { const u = new URL(ev.url); u.search = ""; let base = u.href.replace(/%20/g, "").replace(/\s+/g, "").replace(/\/+$/, ""); if (/calendar\.google|calendly|appointments/i.test(base)) base = "https://calendar.google.com/booking"; if (/linkedin\.com.*newsletter/i.test(base)) base = "https://linkedin.com/newsletter"; urlCounts[base] = (urlCounts[base] || 0) + 1; } catch(e) { urlCounts[ev.url] = (urlCounts[ev.url] || 0) + 1; }
    }
  }
  const urls = Object.entries(urlCounts).filter(([u]) => !/from-email-sig|unsubscribe|lemlist|tracking/i.test(u) && !/^https?:\/\/(www\.)?example\.com\/?$/i.test(u)).sort((a, b) => b[1] - a[1]);
  const companyCounts = {};
  for (const l of S.leads) if (l.company) companyCounts[l.company] = (companyCounts[l.company] || 0) + 1;
  const companies = Object.entries(companyCounts).sort((a, b) => b[1] - a[1]);
  const rows = [];
  const maxLen = Math.max(urls.length, companies.length);
  for (let i = 0; i < maxLen; i++) {
    rows.push([urls[i]?.[0] || "", urls[i]?.[1] || "", "", companies[i]?.[0] || "", companies[i]?.[1] || ""]);
  }
  downloadCSV(["Clicked URL", "Clicks", "", "Company", "Contacts"], rows, "pie-insights");
}

// ═══════════════════════════════════════════════════════════
// Campaign Deep Dive (on-demand analysis)
// ═══════════════════════════════════════════════════════════
function openCampaignDeepDive(camp) {
  const cl = S.leads.filter(l => l.campaignId === camp.id);
  const total = cl.length;
  const opened = cl.filter(l => l.opens > 0).length;
  const clicked = cl.filter(l => l.clicks > 0).length;
  const replied = cl.filter(l => l.replies > 0).length;
  const calendar = cl.filter(l => l.calendar).length;
  const bounced = cl.filter(l => l.bounced).length;
  const highP = cl.filter(l => (l.priority || "").includes("High")).length;
  const medP = cl.filter(l => (l.priority || "").includes("Medium")).length;
  const openRate = total ? Math.round(opened / total * 100) : 0;
  const clickRate = total ? Math.round(clicked / total * 100) : 0;
  const replyRate = total ? Math.round(replied / total * 100) : 0;
  const bounceRate = total ? Math.round(bounced / total * 100) : 0;
  const clickToOpen = opened ? Math.round(clicked / opened * 100) : 0;

  const competitors = [
    { name: "MeQuilibrium", focus: "Resilience & mental fitness platform, enterprise-focused, data-driven ROI dashboards" },
    { name: "Wellable", focus: "Holistic wellness platform with challenges, rewards, health content library" },
    { name: "Visier", focus: "People analytics & workforce intelligence, data visualization, HR metrics" },
    { name: "Navigate Wellbeing", focus: "Comprehensive wellbeing solution, biometric screenings, health coaching" },
    { name: "Wellics", focus: "AI-powered wellbeing analytics, real-time dashboards, predictive insights" }
  ];

  const benchmarks = {
    openRate: { b2b: 25, hrTech: 28, topPerformer: 40 },
    clickRate: { b2b: 4, hrTech: 5, topPerformer: 10 },
    replyRate: { b2b: 2, hrTech: 3, topPerformer: 8 },
    bounceRate: { healthy: 5, warning: 10 },
    clickToOpen: { b2b: 15, good: 25 }
  };

  const grade = (val, bench) => val >= bench.topPerformer ? "A" : val >= bench.hrTech ? "B" : val >= bench.b2b ? "C" : "D";
  const gradeColor = g => g === "A" ? "#34C38F" : g === "B" ? "#4C8DFF" : g === "C" ? "#F2C94C" : "#E74C3C";
  const openGrade = grade(openRate, benchmarks.openRate);
  const clickGrade = grade(clickRate, benchmarks.clickRate);
  const replyGrade = grade(replyRate, benchmarks.replyRate);

  // Lead quality analysis
  const icpCount = cl.filter(l => { const cat = classifyTitle(l.title || "", camp.track); return cat !== "Other" && cat !== "No Title"; }).length;
  const icpRate = total ? Math.round(icpCount / total * 100) : 0;
  const noTitle = cl.filter(l => !l.title).length;
  const titleCounts = {};
  for (const l of cl) titleCounts[l.title || "(No Title)"] = (titleCounts[l.title || "(No Title)"] || 0) + 1;
  const topTitles = Object.entries(titleCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);

  // Engagement by title tier
  const tiers = {};
  for (const l of cl) {
    const cat = classifyTitle(l.title || "", camp.track);
    if (!tiers[cat]) tiers[cat] = { count: 0, replies: 0, clicks: 0, cal: 0 };
    tiers[cat].count++;
    tiers[cat].replies += l.replies || 0;
    tiers[cat].clicks += l.clicks || 0;
    tiers[cat].cal += l.calendar ? 1 : 0;
  }
  const tierRows = Object.entries(tiers).sort((a, b) => b[1].count - a[1].count);

  // Content signals — what links are getting clicked
  const urlCounts = {};
  for (const l of cl) for (const ev of (l.events || [])) {
    if (ev.url && /click/i.test(ev.type || "")) {
      try { const u = new URL(ev.url); u.search = ""; let base = u.href.replace(/\/+$/, ""); if (/calendar|calendly|appointments/i.test(base)) base = "📅 Calendar link"; if (/linkedin.*newsletter/i.test(base)) base = "🔗 LinkedIn newsletter"; urlCounts[base] = (urlCounts[base] || 0) + 1; } catch(e) {}
    }
  }
  const topUrls = Object.entries(urlCounts).filter(([u]) => !/unsubscribe|lemlist|tracking|from-email-sig/i.test(u)).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // Response patterns
  const replyLeads = cl.filter(l => l.replies > 0);
  const calLeads = cl.filter(l => l.calendar);

  const drawer = document.getElementById("leadDrawer");
  drawer.innerHTML = `
    <div style="padding:20px;max-height:100vh;overflow-y:auto">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
        <h2 style="margin:0;font-size:18px">🔍 Campaign Deep Dive</h2>
        <button class="btn btn-ghost" onclick="document.getElementById('leadDrawer').classList.remove('open')">✕</button>
      </div>
      <h3 style="margin:0">${esc(camp.name)}</h3>
      <p style="color:var(--text-secondary);font-size:13px;margin-top:4px">${esc(camp.track || "Commercial")} track · ${fmt(total)} leads · Created ${camp.createdAt ? new Date(camp.createdAt).toLocaleDateString() : "—"}</p>

      <div style="display:flex;gap:8px;margin:16px 0;flex-wrap:wrap">
        <div style="flex:1;min-width:60px;text-align:center;padding:12px 8px;background:var(--bg-secondary);border-radius:8px;border-left:3px solid ${gradeColor(openGrade)}">
          <div style="font-size:24px;font-weight:800;color:${gradeColor(openGrade)}">${openGrade}</div>
          <div style="font-size:11px;color:var(--text-secondary)">Opens ${openRate}%</div>
        </div>
        <div style="flex:1;min-width:60px;text-align:center;padding:12px 8px;background:var(--bg-secondary);border-radius:8px;border-left:3px solid ${gradeColor(clickGrade)}">
          <div style="font-size:24px;font-weight:800;color:${gradeColor(clickGrade)}">${clickGrade}</div>
          <div style="font-size:11px;color:var(--text-secondary)">Clicks ${clickRate}%</div>
        </div>
        <div style="flex:1;min-width:60px;text-align:center;padding:12px 8px;background:var(--bg-secondary);border-radius:8px;border-left:3px solid ${gradeColor(replyGrade)}">
          <div style="font-size:24px;font-weight:800;color:${gradeColor(replyGrade)}">${replyGrade}</div>
          <div style="font-size:11px;color:var(--text-secondary)">Replies ${replyRate}%</div>
        </div>
        <div style="flex:1;min-width:60px;text-align:center;padding:12px 8px;background:var(--bg-secondary);border-radius:8px;border-left:3px solid ${bounceRate <= 5 ? '#34C38F' : '#E74C3C'}">
          <div style="font-size:24px;font-weight:800">${bounceRate}%</div>
          <div style="font-size:11px;color:var(--text-secondary)">Bounce</div>
        </div>
      </div>

      <h4 style="border-bottom:1px solid var(--border);padding-bottom:6px">📊 Performance vs B2B SaaS Benchmarks</h4>
      <table class="detail-table" style="font-size:12px">
        <tr><td>Open Rate</td><td><strong>${openRate}%</strong></td><td>B2B avg: ${benchmarks.openRate.b2b}% · HR Tech: ${benchmarks.openRate.hrTech}% · Top: ${benchmarks.openRate.topPerformer}%</td></tr>
        <tr><td>Click Rate</td><td><strong>${clickRate}%</strong></td><td>B2B avg: ${benchmarks.clickRate.b2b}% · HR Tech: ${benchmarks.clickRate.hrTech}% · Top: ${benchmarks.clickRate.topPerformer}%</td></tr>
        <tr><td>Reply Rate</td><td><strong>${replyRate}%</strong></td><td>B2B avg: ${benchmarks.replyRate.b2b}% · HR Tech: ${benchmarks.replyRate.hrTech}% · Top: ${benchmarks.replyRate.topPerformer}%</td></tr>
        <tr><td>Click-to-Open</td><td><strong>${clickToOpen}%</strong></td><td>B2B avg: ${benchmarks.clickToOpen.b2b}% · Good: ≥${benchmarks.clickToOpen.good}%</td></tr>
        <tr><td>Bounce Rate</td><td><strong>${bounceRate}%</strong></td><td>${bounceRate <= benchmarks.bounceRate.healthy ? "✅ Healthy" : bounceRate <= benchmarks.bounceRate.warning ? "⚠️ Monitor" : "🔴 Clean list"}</td></tr>
      </table>

      <h4 style="border-bottom:1px solid var(--border);padding-bottom:6px;margin-top:20px">👥 Lead Quality Analysis</h4>
      <div style="display:flex;gap:12px;margin-bottom:10px;flex-wrap:wrap">
        <div style="font-size:12px"><strong>ICP Match:</strong> ${icpRate}% (${icpCount}/${total})</div>
        <div style="font-size:12px"><strong>High Priority:</strong> ${highP}</div>
        <div style="font-size:12px"><strong>Medium:</strong> ${medP}</div>
        <div style="font-size:12px"><strong>No Title:</strong> ${noTitle} (${pct(noTitle, total)})</div>
      </div>
      <table class="data-table" style="font-size:11px">
        <thead><tr><th>Title Tier</th><th>#</th><th>Replies</th><th>Clicks</th><th>Calendar</th><th>Eng Rate</th></tr></thead>
        <tbody>${tierRows.map(([tier, d]) => {
          const eng = d.count ? Math.round((d.replies + d.clicks + d.cal) / d.count * 100) : 0;
          return `<tr><td><strong>${esc(tier)}</strong></td><td>${d.count}</td><td>${d.replies}</td><td>${d.clicks}</td><td>${d.cal}</td><td>${eng}%</td></tr>`;
        }).join("")}</tbody>
      </table>

      ${topUrls.length ? `
      <h4 style="border-bottom:1px solid var(--border);padding-bottom:6px;margin-top:20px">🔗 Content That's Working</h4>
      <p style="font-size:11px;color:var(--text-secondary)">Most-clicked links in this campaign:</p>
      <table class="data-table" style="font-size:11px">
        <thead><tr><th>URL / Content</th><th>Clicks</th></tr></thead>
        <tbody>${topUrls.map(([u, c]) => `<tr><td style="max-width:250px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(u.length > 60 ? u.slice(0, 60) + "…" : u)}</td><td>${c}</td></tr>`).join("")}</tbody>
      </table>` : ""}

      ${replyLeads.length ? `
      <h4 style="border-bottom:1px solid var(--border);padding-bottom:6px;margin-top:20px">💬 Who Responded</h4>
      <table class="data-table" style="font-size:11px">
        <thead><tr><th>Name</th><th>Company</th><th>Title</th><th>Score</th></tr></thead>
        <tbody>${replyLeads.sort((a,b) => (b.totalScore||0)-(a.totalScore||0)).slice(0,8).map(l => `<tr class="lead-row" data-id="${l.id}" style="cursor:pointer"><td>${esc(l.fullName)}</td><td>${esc(l.company)}</td><td style="font-size:10px">${esc(l.title || "—")}</td><td>${scorePill(l.totalScore||l.score)}</td></tr>`).join("")}</tbody>
      </table>` : ""}

      <h4 style="border-bottom:1px solid var(--border);padding-bottom:6px;margin-top:20px">🏢 Competitive Positioning</h4>
      <p style="font-size:11px;color:var(--text-secondary)">How our outreach should differentiate against competitors in the wellbeing intelligence space:</p>
      <table class="data-table" style="font-size:11px">
        <thead><tr><th>Competitor</th><th>Their Focus</th><th>Our Differentiator</th></tr></thead>
        <tbody>
          ${competitors.map(c => `<tr><td><strong>${c.name}</strong></td><td style="font-size:10px">${c.focus}</td><td style="font-size:10px">${
            c.name === "MeQuilibrium" ? "Broader wellbeing scope beyond resilience; real-time organizational intelligence, not just individual" :
            c.name === "Wellable" ? "Data-driven insights vs gamification; ROI measurement at organizational level" :
            c.name === "Visier" ? "Wellbeing-specific vs generic HR analytics; proactive intervention vs reporting" :
            c.name === "Navigate Wellbeing" ? "AI-powered intelligence vs traditional wellness; predictive vs reactive" :
            "Deeper organizational context; human-centered approach vs pure analytics"
          }</td></tr>`).join("")}
        </tbody>
      </table>

      <h4 style="border-bottom:1px solid var(--border);padding-bottom:6px;margin-top:20px">📋 B2B SaaS Best Practices — What to Do Next</h4>
      <div style="font-size:12px;line-height:1.8">
        ${openRate < benchmarks.openRate.b2b ? `<div style="padding:8px;background:#fff3f3;border-radius:6px;margin-bottom:6px">
          <strong>🔴 Subject Lines Need Work</strong><br>
          <span style="color:var(--text-secondary)">• Use first name + company in subject (e.g., "{{firstName}}, how {{company}} handles burnout")<br>
          • Keep under 50 chars — mobile preview shows ~35 chars<br>
          • Test curiosity vs value-based: "The metric your CHRO is missing" vs "Reduce turnover 23% with wellbeing data"<br>
          • Avoid spam triggers: "free", "guaranteed", ALL CAPS, excessive punctuation<br>
          • Send Tue-Thu 8-10am recipient local time — best B2B SaaS window</span>
        </div>` : `<div style="padding:8px;background:#f0fff0;border-radius:6px;margin-bottom:6px">
          <strong>🟢 Subject lines are performing well</strong> — keep the current formula. Test minor variations to find the ceiling.
        </div>`}

        ${clickRate < benchmarks.clickRate.b2b ? `<div style="padding:8px;background:#fff3f3;border-radius:6px;margin-bottom:6px">
          <strong>🔴 Email Body / CTA Needs Improvement</strong><br>
          <span style="color:var(--text-secondary)">• One clear CTA per email — don't split attention<br>
          • Lead with the prospect's pain point, not your product features<br>
          • Use case studies or data points: "Company X reduced absenteeism 31%"<br>
          • CTA should be a question or micro-commitment: "Worth a 15-min call?" not "Schedule a demo"<br>
          • Test linking to: case study PDF vs webinar vs 2-min video vs ROI calculator</span>
        </div>` : `<div style="padding:8px;background:#f0fff0;border-radius:6px;margin-bottom:6px">
          <strong>🟢 Content resonance is strong</strong> — the CTA and linked content are driving clicks. Double down on this content type.
        </div>`}

        ${replyRate < benchmarks.replyRate.b2b ? `<div style="padding:8px;background:#fff3f3;border-radius:6px;margin-bottom:6px">
          <strong>🔴 Reply Rate Below Benchmark</strong><br>
          <span style="color:var(--text-secondary)">• End emails with a specific, easy-to-answer question<br>
          • Try the "2-sentence email" approach — brevity signals respect for their time<br>
          • Add social proof: "We're working with [similar company] on this"<br>
          • Sequence timing: wait 3-4 days between touches, not 7+<br>
          • Follow-up emails should add new value, not just "checking in"</span>
        </div>` : `<div style="padding:8px;background:#f0fff0;border-radius:6px;margin-bottom:6px">
          <strong>🟢 Reply engagement is above average</strong> — messaging resonates. Consider expanding to similar audiences.
        </div>`}

        ${icpRate < 30 ? `<div style="padding:8px;background:#fffbf0;border-radius:6px;margin-bottom:6px">
          <strong>⚠️ Low ICP Match (${icpRate}%)</strong><br>
          <span style="color:var(--text-secondary)">• ${noTitle > total * 0.3 ? `${pct(noTitle, total)} of contacts have no title — enrich via Apollo or LinkedIn` : "Refine targeting to include more decision-maker titles"}<br>
          • Focus list building on: C-Suite, VPs of HR/People, CHROs, CPOs for enterprise wellbeing pitch<br>
          • Consider separate sequences for different buyer personas</span>
        </div>` : ""}

        <div style="padding:8px;background:#f0f4ff;border-radius:6px;margin-bottom:6px">
          <strong>💡 Competitive Edge Tips</strong><br>
          <span style="color:var(--text-secondary)">• Reference competitor shortcomings indirectly: "Most wellness tools measure activity, not impact"<br>
          • Position the product as intelligence platform, not another wellness app<br>
          • Use ROI language CHROs care about: retention, absenteeism costs, productivity metrics<br>
          • Leverage a flagship case study as a unique differentiator vs competitors</span>
        </div>
      </div>
    </div>`;
  drawer.classList.add("open");
  drawer.querySelectorAll(".lead-row").forEach(r => r.addEventListener("click", () => openContactDrawer(r.dataset.id)));
}

// ═══════════════════════════════════════════════════════════
// PAGE: Settings
// ═══════════════════════════════════════════════════════════
function getScoreConfig() {
  const defaults = {
    engagement: { opens: 2, opensCap: 1, clicks: 5, clicksCap: 1, calendarClick: 20, replies: 50, bounced: -25, unsubs: -50 },
    serverScore: { opens: 5, clicks: 10, replies: 40, calendar: 30, bounced: -20, maxScore: 200 },
    buyerFit: [
      { label: "C-Suite / Founder", pattern: "chief|ceo|cfo|chro|cpo|coo|founder|president", points: 30 },
      { label: "VP / Senior Leadership", pattern: "svp|evp|vice president|vp |head of|people analytics|total rewards", points: 25 },
      { label: "Director Level", pattern: "director|dean|partner", points: 18 },
      { label: "Manager Level", pattern: "manager|lead", points: 10 },
      { label: "Assistant / EA", pattern: "assistant|ea to", points: 3 },
      { label: "Other / Unknown", pattern: "", points: 5 }
    ],
    priority: [
      { label: "High Priority", condition: "calendar OR score ≥ 70 OR replies > 0", threshold: 70 },
      { label: "Medium Priority", condition: "clicks > 0 OR score ≥ 35", threshold: 35 },
      { label: "Nurture Candidate", condition: "opens > 0 only", threshold: 0 },
      { label: "Low Priority", condition: "no engagement", threshold: -1 }
    ],
    pipelineStages: ["Qualified", "Appointment", "Engaged", "Aware", "Won", "Lost", "DNC"],
    salesColumns: [...SALES_COLUMNS],
    pipelineTypes: [...PIPELINE_TYPES],
    callOutcomes: [...CALL_OUTCOMES],
    customFields: []
  };
  return { ...defaults, ...(S.store._scoreConfig || {}) };
}

function saveScoreConfig(cfg) {
  S.store._scoreConfig = cfg;
  saveStore();
}

function getSalesColumns() { return getScoreConfig().salesColumns || SALES_COLUMNS; }
function getPipeTypes() { return getScoreConfig().pipelineTypes || PIPELINE_TYPES; }
function getCallOutcomes() { return getScoreConfig().callOutcomes || CALL_OUTCOMES; }

function pgSettings(v) {
  const cfg = getScoreConfig();
  const groups = [
    { label: "General", items: [
      { id: "general", icon: "⚙️", label: "Connection & Data" }
    ]},
    { label: "Sales Pipeline", items: [
      { id: "pipeline", icon: "📋", label: "Sales Columns" },
      { id: "pipetypes", icon: "🏷️", label: "Pipeline Types" },
      { id: "tags", icon: "🎨", label: "Tags" },
      { id: "outcomes", icon: "📞", label: "Call Outcomes" }
    ]},
    { label: "Scoring & ICP", items: [
      { id: "icp", icon: "🎯", label: "ICP & Buyer Fit" },
      { id: "scoring", icon: "📊", label: "Scoring Weights" }
    ]},
    { label: "Advanced", items: [
      { id: "fields", icon: "📝", label: "Custom Fields" }
    ]}
  ];

  v.innerHTML = `
    <div style="display:grid;grid-template-columns:200px 1fr;gap:20px;min-height:500px">
      <div style="border-right:1px solid var(--border);padding-right:16px">
        ${groups.map(g => `
          <div style="margin-bottom:16px">
            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:var(--text-muted);margin-bottom:6px;padding:0 8px">${g.label}</div>
            ${g.items.map(item => `
              <button class="settings-nav-btn${item.id === "general" ? " active" : ""}" data-tab="${item.id}" style="display:flex;align-items:center;gap:8px;width:100%;padding:8px;border:none;background:none;text-align:left;font-size:13px;color:var(--text-primary);cursor:pointer;border-radius:6px;transition:background .15s">
                <span>${item.icon}</span><span>${item.label}</span>
              </button>
            `).join("")}
          </div>
        `).join("")}
      </div>
      <div id="settingsContent" style="min-width:0"></div>
    </div>`;

  const btns = v.querySelectorAll(".settings-nav-btn");
  btns.forEach(t => t.addEventListener("click", () => {
    btns.forEach(x => { x.classList.remove("active"); x.style.background = ""; });
    t.classList.add("active");
    t.style.background = "var(--bg-secondary)";
    renderSettingsTab(t.dataset.tab);
  }));
  btns[0].style.background = "var(--bg-secondary)";
  renderSettingsTab("general");
}

function renderSettingsTab(tab) {
  const el = document.getElementById("settingsContent");
  if (!el) return;
  const cfg = getScoreConfig();

  if (tab === "general") {
    el.innerHTML = `
      <div class="card"><h3>Connection Status</h3><div id="settingsStatus" style="padding:16px">Loading…</div></div>
      <div class="card" style="margin-top:16px"><h3>Data Management</h3>
        <div style="padding:16px;display:flex;gap:12px;flex-wrap:wrap">
          <button class="btn btn-primary" id="settingsSync">Sync from Lemlist</button>
          <button class="btn btn-secondary" id="settingsExport">Export All Data (CSV)</button>
          <button class="btn btn-ghost" id="settingsClearStore">Clear Local Overrides</button>
        </div>
      </div>
      <div class="card" style="margin-top:16px"><h3>About</h3>
        <div style="padding:16px;color:var(--text-secondary)">
          <p><strong>GTM Intelligence Hub</strong></p>
          <p>Data source: Lemlist · Enrichment: Apollo</p>
          <p>Last sync: ${S.lastSync ? S.lastSync.toLocaleString() : "Never"}</p>
          <p>Leads: ${fmt(S.leads.length)} · Campaigns: ${fmt(S.campaigns.length)}</p>
        </div>
      </div>`;
    fetch("/api/status").then(r => r.json()).then(data => {
      const el2 = document.getElementById("settingsStatus");
      if (el2) el2.innerHTML = `<table class="detail-table">
        <tr><td>Mode</td><td>${data.mode || "—"}</td></tr>
        <tr><td>Lemlist API</td><td>${data.lemlist?.configured ? "✓ Connected (" + data.lemlist.masked + ")" : "✗ Not configured"}</td></tr>
        <tr><td>Apollo API</td><td>${data.apollo?.configured ? "✓ Connected (" + data.apollo.masked + ")" : "✗ Not configured"}</td></tr>
        <tr><td>Google Analytics</td><td>${data.google?.connected ? "✓ Connected" : data.google?.configured ? '<button class="btn btn-primary btn-sm" onclick="fetch(\'/api/google/auth\').then(r=>r.json()).then(d=>{if(d.authUrl)window.location.href=d.authUrl})">Connect Google</button>' : "✗ Not configured"}</td></tr>
        <tr><td>Zoho CRM</td><td>${data.zoho?.connected ? '✓ Connected (Live Sync) <button class="btn btn-sm" style="margin-left:8px;background:#e74c3c;color:#fff;font-size:11px;padding:2px 10px" onclick="fetch(\'/api/zoho/auth\').then(r=>r.json()).then(d=>{if(d.authUrl)window.location.href=d.authUrl;else toast(d.error,\'error\')})">Reconnect</button>' : data.zoho?.configured ? '<button class="btn btn-primary btn-sm" onclick="fetch(\'/api/zoho/auth\').then(r=>r.json()).then(d=>{if(d.authUrl)window.location.href=d.authUrl;else toast(d.error,\'error\')})">Connect Zoho</button>' : "✗ Not configured — set ZOHO_CLIENT_ID & ZOHO_CLIENT_SECRET"}</td></tr>
        <tr><td>Buffer (LinkedIn)</td><td>${data.buffer?.configured ? "✓ Connected (" + data.buffer.masked + ")" : "✗ Not configured — set BUFFER_API_KEY"}</td></tr>
      </table>`;
    }).catch(() => {
      const el2 = document.getElementById("settingsStatus");
      if (el2) el2.innerHTML = '<p style="color:var(--danger)">Cannot reach server</p>';
    });
    document.getElementById("settingsSync")?.addEventListener("click", sync);
    document.getElementById("settingsExport")?.addEventListener("click", exportCSV);
    document.getElementById("settingsClearStore")?.addEventListener("click", () => {
      if (confirm("Clear all local overrides? This cannot be undone.")) { S.store = {}; saveStore(); toast("Overrides cleared", "success"); }
    });

  } else if (tab === "icp") {
    const icpCfg = getIcpConfig();
    const tracks = [
      { key: "commercial", label: "Commercial Track", desc: "Enterprise buyers for a workforce wellbeing intelligence platform" },
      { key: "mission", label: "Mission Track", desc: "NGOs, nonprofits, veteran organizations, social enterprises" },
      { key: "partner", label: "Partner Track", desc: "Channel partners, brokers, EAPs, consultants, HR tech integrators" }
    ];
    el.innerHTML = `
      <div class="card"><h3>ICP Buyer Fit Scoring</h3>
        <p style="padding:0 16px;color:var(--text-secondary);font-size:13px">Each track has its own title rules and industry bonuses. A lead's buyer fit = title points + industry bonus (max 40). Titles not matching any rule score 0.</p>
      </div>
      <div style="margin-top:12px">
        <div class="settings-tabs" style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:16px">
          ${tracks.map((t, i) => `<button class="icp-track-tab${i === 0 ? " active" : ""}" data-track="${t.key}">${t.label}</button>`).join("")}
        </div>
        <div id="icpTrackContent"></div>
      </div>
      <div style="margin-top:16px;display:flex;gap:12px">
        <button class="btn btn-primary" id="saveIcp">Save ICP Config</button>
        <button class="btn btn-ghost" id="resetIcp">Reset to Defaults</button>
      </div>`;

    let activeTrack = "commercial";

    function renderIcpTrack(trackKey) {
      activeTrack = trackKey;
      const tc = icpCfg[trackKey];
      const track = tracks.find(t => t.key === trackKey);
      document.querySelectorAll(".icp-track-tab").forEach(t => t.classList.toggle("active", t.dataset.track === trackKey));
      const container = document.getElementById("icpTrackContent");
      container.innerHTML = `
        <div class="card"><h3>${esc(track.label)} — Title Rules</h3>
          <p style="padding:0 16px;color:var(--text-secondary);font-size:13px">${esc(track.desc)}. Only matching titles get points. Default for unmatched: ${tc.defaultTitlePoints} pts.</p>
          <div id="icpTitleRows" style="padding:16px"></div>
          <div style="padding:0 16px 16px;display:flex;gap:8px">
            <button class="btn btn-ghost" id="addTitleRule">+ Add Title Rule</button>
            <label style="font-size:13px;display:flex;align-items:center;gap:6px;margin-left:auto">Default pts for unmatched<input type="number" class="input" id="icpDefault" value="${tc.defaultTitlePoints}" style="width:60px"></label>
          </div>
        </div>
        <div class="card" style="margin-top:12px"><h3>${esc(track.label)} — Industry Bonus (High Burnout / Fit)</h3>
          <p style="padding:0 16px;color:var(--text-secondary);font-size:13px">Extra points added when lead's industry matches. Stacks on top of title score.</p>
          <div id="icpIndustryRows" style="padding:16px"></div>
          <div style="padding:0 16px 16px"><button class="btn btn-ghost" id="addIndustryRule">+ Add Industry Rule</button></div>
        </div>`;

      function renderTitleRows() {
        const el2 = document.getElementById("icpTitleRows");
        el2.innerHTML = tc.titles.map((r, i) => `
          <div style="display:grid;grid-template-columns:140px 1fr 70px 30px;gap:8px;align-items:end;margin-bottom:6px">
            <label style="font-size:12px">Label<input class="input icp-t-label" data-i="${i}" value="${esc(r.label)}"></label>
            <label style="font-size:12px">Regex pattern (case-insensitive)<input class="input icp-t-pat" data-i="${i}" value="${esc(r.pattern)}"></label>
            <label style="font-size:12px">Pts<input type="number" class="input icp-t-pts" data-i="${i}" value="${r.points}" style="width:60px"></label>
            <button class="btn btn-ghost" data-delt="${i}" style="color:var(--danger);padding:4px">✕</button>
          </div>`).join("");
        el2.querySelectorAll("[data-delt]").forEach(b => b.addEventListener("click", () => { tc.titles.splice(+b.dataset.delt, 1); renderTitleRows(); }));
      }

      function renderIndustryRows() {
        const el2 = document.getElementById("icpIndustryRows");
        el2.innerHTML = (tc.industries || []).map((r, i) => `
          <div style="display:grid;grid-template-columns:140px 1fr 70px 30px;gap:8px;align-items:end;margin-bottom:6px">
            <label style="font-size:12px">Label<input class="input icp-i-label" data-i="${i}" value="${esc(r.label)}"></label>
            <label style="font-size:12px">Regex pattern<input class="input icp-i-pat" data-i="${i}" value="${esc(r.pattern)}"></label>
            <label style="font-size:12px">Pts<input type="number" class="input icp-i-pts" data-i="${i}" value="${r.points}" style="width:60px"></label>
            <button class="btn btn-ghost" data-deli="${i}" style="color:var(--danger);padding:4px">✕</button>
          </div>`).join("") || '<p style="color:var(--text-secondary)">No industry rules.</p>';
        el2.querySelectorAll("[data-deli]").forEach(b => b.addEventListener("click", () => { tc.industries.splice(+b.dataset.deli, 1); renderIndustryRows(); }));
      }

      renderTitleRows();
      renderIndustryRows();
      document.getElementById("addTitleRule").addEventListener("click", () => { tc.titles.push({ label: "New Title", pattern: "", points: 10 }); renderTitleRows(); });
      document.getElementById("addIndustryRule").addEventListener("click", () => { if (!tc.industries) tc.industries = []; tc.industries.push({ label: "New Industry", pattern: "", points: 5 }); renderIndustryRows(); });
    }

    renderIcpTrack("commercial");
    document.querySelectorAll(".icp-track-tab").forEach(t => t.addEventListener("click", () => {
      // save current track edits before switching
      collectIcpEdits(activeTrack);
      renderIcpTrack(t.dataset.track);
    }));

    function collectIcpEdits(trackKey) {
      const tc = icpCfg[trackKey];
      document.querySelectorAll(".icp-t-label").forEach(el2 => { if (tc.titles[+el2.dataset.i]) tc.titles[+el2.dataset.i].label = el2.value; });
      document.querySelectorAll(".icp-t-pat").forEach(el2 => { if (tc.titles[+el2.dataset.i]) tc.titles[+el2.dataset.i].pattern = el2.value; });
      document.querySelectorAll(".icp-t-pts").forEach(el2 => { if (tc.titles[+el2.dataset.i]) tc.titles[+el2.dataset.i].points = +el2.value; });
      document.querySelectorAll(".icp-i-label").forEach(el2 => { if (tc.industries && tc.industries[+el2.dataset.i]) tc.industries[+el2.dataset.i].label = el2.value; });
      document.querySelectorAll(".icp-i-pat").forEach(el2 => { if (tc.industries && tc.industries[+el2.dataset.i]) tc.industries[+el2.dataset.i].pattern = el2.value; });
      document.querySelectorAll(".icp-i-pts").forEach(el2 => { if (tc.industries && tc.industries[+el2.dataset.i]) tc.industries[+el2.dataset.i].points = +el2.value; });
      const defEl = document.getElementById("icpDefault");
      if (defEl) tc.defaultTitlePoints = +defEl.value;
    }

    document.getElementById("saveIcp").addEventListener("click", () => {
      collectIcpEdits(activeTrack);
      saveIcpConfig(icpCfg);
      toast("ICP config saved — re-sync to recalculate scores", "success");
    });
    document.getElementById("resetIcp").addEventListener("click", () => {
      if (confirm("Reset ICP config to defaults for all tracks?")) {
        delete S.store._icpConfig;
        saveStore();
        renderSettingsTab("icp");
        toast("ICP reset to defaults", "success");
      }
    });

  } else if (tab === "scoring") {
    const e = cfg.engagement, ss = cfg.serverScore;
    el.innerHTML = `
      <div class="card"><h3>Frontend Engagement Score</h3>
        <p style="padding:0 16px;color:var(--text-secondary);font-size:13px">Replies weighted highest. Opens & clicks capped (treated as binary signals). Calendar clicks get bonus weight.</p>
        <div class="form-stack" style="padding:16px">
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
            <label>Opens weight<input type="number" class="input" id="sc_e_opens" value="${e.opens}"></label>
            <label>Opens cap<input type="number" class="input" id="sc_e_opensCap" value="${e.opensCap}"></label>
            <label>Clicks weight<input type="number" class="input" id="sc_e_clicks" value="${e.clicks}"></label>
            <label>Clicks cap<input type="number" class="input" id="sc_e_clicksCap" value="${e.clicksCap || 1}"></label>
            <label>Calendar click bonus<input type="number" class="input" id="sc_e_calendarClick" value="${e.calendarClick || 20}"></label>
            <label>Replies weight<input type="number" class="input" id="sc_e_replies" value="${e.replies}"></label>
            <label>Bounced penalty<input type="number" class="input" id="sc_e_bounced" value="${e.bounced}"></label>
            <label>Unsub penalty<input type="number" class="input" id="sc_e_unsubs" value="${e.unsubs}"></label>
          </div>
        </div>
      </div>
      <div class="card" style="margin-top:16px"><h3>Server-Side Lead Score (determines priority)</h3>
        <p style="padding:0 16px;color:var(--text-secondary);font-size:13px">Formula: min(maxScore, opens×w + clicks×w + replies×w + calendar(flat) − bounced(flat))</p>
        <div class="form-stack" style="padding:16px">
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
            <label>Opens weight<input type="number" class="input" id="sc_s_opens" value="${ss.opens}"></label>
            <label>Clicks weight<input type="number" class="input" id="sc_s_clicks" value="${ss.clicks}"></label>
            <label>Replies weight<input type="number" class="input" id="sc_s_replies" value="${ss.replies}"></label>
            <label>Calendar bonus<input type="number" class="input" id="sc_s_calendar" value="${ss.calendar}"></label>
            <label>Bounced penalty<input type="number" class="input" id="sc_s_bounced" value="${ss.bounced}"></label>
            <label>Max score<input type="number" class="input" id="sc_s_max" value="${ss.maxScore}"></label>
          </div>
        </div>
      </div>
      <div class="card" style="margin-top:16px"><h3>Buyer Fit Score (by Job Title)</h3>
        <div id="buyerFitRows" style="padding:16px"></div>
        <div style="padding:0 16px 16px"><button class="btn btn-ghost" id="addBuyerFit">+ Add Title Rule</button></div>
      </div>
      <div class="card" style="margin-top:16px"><h3>Priority Thresholds</h3>
        <div style="padding:16px">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <label>High Priority threshold<input type="number" class="input" id="sc_p_high" value="${cfg.priority[0].threshold}"></label>
            <label>Medium Priority threshold<input type="number" class="input" id="sc_p_med" value="${cfg.priority[1].threshold}"></label>
          </div>
          <p style="color:var(--text-secondary);font-size:13px;margin-top:8px">High = calendar OR score ≥ threshold OR replies. Medium = clicks OR score ≥ threshold.</p>
        </div>
      </div>
      <div style="margin-top:16px;display:flex;gap:12px">
        <button class="btn btn-primary" id="saveScoring">Save Scoring Config</button>
        <button class="btn btn-ghost" id="resetScoring">Reset to Defaults</button>
      </div>`;

    const bfContainer = document.getElementById("buyerFitRows");
    function renderBuyerFit() {
      bfContainer.innerHTML = cfg.buyerFit.map((bf, i) => `
        <div style="display:grid;grid-template-columns:1fr 2fr auto auto;gap:8px;align-items:end;margin-bottom:8px">
          <label style="font-size:13px">Label<input class="input bf-label" data-i="${i}" value="${esc(bf.label)}"></label>
          <label style="font-size:13px">Pattern (regex, pipe-separated)<input class="input bf-pattern" data-i="${i}" value="${esc(bf.pattern)}"></label>
          <label style="font-size:13px">Points<input type="number" class="input bf-points" data-i="${i}" value="${bf.points}" style="width:70px"></label>
          <button class="btn btn-ghost" data-del="${i}" style="color:var(--danger);padding:6px">✕</button>
        </div>`).join("");
      bfContainer.querySelectorAll("[data-del]").forEach(btn => btn.addEventListener("click", () => {
        cfg.buyerFit.splice(+btn.dataset.del, 1);
        renderBuyerFit();
      }));
    }
    renderBuyerFit();
    document.getElementById("addBuyerFit").addEventListener("click", () => {
      cfg.buyerFit.push({ label: "New Rule", pattern: "", points: 5 });
      renderBuyerFit();
    });

    document.getElementById("saveScoring").addEventListener("click", () => {
      cfg.engagement = { opens: +document.getElementById("sc_e_opens").value, opensCap: +document.getElementById("sc_e_opensCap").value, clicks: +document.getElementById("sc_e_clicks").value, clicksCap: +document.getElementById("sc_e_clicksCap").value, calendarClick: +document.getElementById("sc_e_calendarClick").value, replies: +document.getElementById("sc_e_replies").value, bounced: +document.getElementById("sc_e_bounced").value, unsubs: +document.getElementById("sc_e_unsubs").value };
      cfg.serverScore = { opens: +document.getElementById("sc_s_opens").value, clicks: +document.getElementById("sc_s_clicks").value, replies: +document.getElementById("sc_s_replies").value, calendar: +document.getElementById("sc_s_calendar").value, bounced: +document.getElementById("sc_s_bounced").value, maxScore: +document.getElementById("sc_s_max").value };
      cfg.priority[0].threshold = +document.getElementById("sc_p_high").value;
      cfg.priority[1].threshold = +document.getElementById("sc_p_med").value;
      document.querySelectorAll(".bf-label").forEach(el2 => { cfg.buyerFit[+el2.dataset.i].label = el2.value; });
      document.querySelectorAll(".bf-pattern").forEach(el2 => { cfg.buyerFit[+el2.dataset.i].pattern = el2.value; });
      document.querySelectorAll(".bf-points").forEach(el2 => { cfg.buyerFit[+el2.dataset.i].points = +el2.value; });
      saveScoreConfig(cfg);
      toast("Scoring config saved", "success");
    });
    document.getElementById("resetScoring").addEventListener("click", () => {
      if (confirm("Reset all scoring weights to defaults?")) {
        delete S.store._scoreConfig;
        saveStore();
        renderSettingsTab("scoring");
        toast("Scoring reset to defaults", "success");
      }
    });

  } else if (tab === "fields") {
    const fields = cfg.customFields || [];
    el.innerHTML = `
      <div class="card"><h3>Custom Fields</h3>
        <p style="padding:0 16px;color:var(--text-secondary);font-size:13px">Add custom fields that appear on lead/contact detail drawers. Values are stored per-lead in local overrides.</p>
        <div id="customFieldsList" style="padding:16px"></div>
        <div style="padding:0 16px 16px;display:flex;gap:8px">
          <button class="btn btn-primary" id="addCustomField">+ Add Field</button>
          <button class="btn btn-primary" id="saveFields">Save Fields</button>
        </div>
      </div>
      <div class="card" style="margin-top:16px"><h3>Default Lead Fields (read-only)</h3>
        <div style="padding:16px">
          <table class="data-table"><thead><tr><th>Field</th><th>Source</th><th>Editable?</th></tr></thead><tbody>
            <tr><td>Full Name</td><td>Lemlist</td><td>No</td></tr>
            <tr><td>Email</td><td>Lemlist</td><td>No</td></tr>
            <tr><td>Company</td><td>Lemlist</td><td>No</td></tr>
            <tr><td>Title</td><td>Lemlist</td><td>No</td></tr>
            <tr><td>Phone</td><td>Apollo enrichment</td><td>No</td></tr>
            <tr><td>Score</td><td>Calculated</td><td>No (change weights above)</td></tr>
            <tr><td>Priority</td><td>Calculated from score</td><td>No (change thresholds above)</td></tr>
            <tr><td>Stage</td><td>Pipeline drag-drop</td><td>Yes (via pipeline)</td></tr>
            <tr><td>Owner</td><td>Manual override</td><td>Yes</td></tr>
            <tr><td>Notes</td><td>Manual</td><td>Yes</td></tr>
            <tr><td>Tags</td><td>Manual override</td><td>Yes</td></tr>
          </tbody></table>
        </div>
      </div>`;

    const listEl = document.getElementById("customFieldsList");
    function renderFields() {
      listEl.innerHTML = fields.length === 0 ? '<p style="color:var(--text-secondary)">No custom fields defined yet.</p>' : fields.map((f, i) => `
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr auto;gap:8px;align-items:end;margin-bottom:8px">
          <label style="font-size:13px">Field Name<input class="input cf-name" data-i="${i}" value="${esc(f.name)}"></label>
          <label style="font-size:13px">Type
            <select class="input cf-type" data-i="${i}">
              <option value="text" ${f.type === "text" ? "selected" : ""}>Text</option>
              <option value="number" ${f.type === "number" ? "selected" : ""}>Number</option>
              <option value="select" ${f.type === "select" ? "selected" : ""}>Dropdown</option>
              <option value="date" ${f.type === "date" ? "selected" : ""}>Date</option>
              <option value="checkbox" ${f.type === "checkbox" ? "selected" : ""}>Checkbox</option>
            </select>
          </label>
          <label style="font-size:13px">Options (comma-sep, for dropdown)<input class="input cf-opts" data-i="${i}" value="${esc(f.options || "")}" ${f.type !== "select" ? "disabled" : ""}></label>
          <button class="btn btn-ghost" data-delf="${i}" style="color:var(--danger);padding:6px">✕</button>
        </div>`).join("");
      listEl.querySelectorAll(".cf-type").forEach(sel => sel.addEventListener("change", () => {
        const opts = listEl.querySelector(`.cf-opts[data-i="${sel.dataset.i}"]`);
        if (opts) opts.disabled = sel.value !== "select";
      }));
      listEl.querySelectorAll("[data-delf]").forEach(btn => btn.addEventListener("click", () => {
        fields.splice(+btn.dataset.delf, 1);
        renderFields();
      }));
    }
    renderFields();

    document.getElementById("addCustomField").addEventListener("click", () => {
      fields.push({ name: "New Field", type: "text", options: "" });
      renderFields();
    });
    document.getElementById("saveFields").addEventListener("click", () => {
      listEl.querySelectorAll(".cf-name").forEach(el2 => { fields[+el2.dataset.i].name = el2.value; });
      listEl.querySelectorAll(".cf-type").forEach(el2 => { fields[+el2.dataset.i].type = el2.value; });
      listEl.querySelectorAll(".cf-opts").forEach(el2 => { fields[+el2.dataset.i].options = el2.value; });
      cfg.customFields = fields;
      saveScoreConfig(cfg);
      toast("Custom fields saved", "success");
    });

  } else if (tab === "pipeline" || tab === "pipetypes" || tab === "outcomes") {
    const configKey = tab === "pipeline" ? "salesColumns" : tab === "pipetypes" ? "pipelineTypes" : "callOutcomes";
    const label = tab === "pipeline" ? "Sales Columns" : tab === "pipetypes" ? "Pipeline Types" : "Call Outcomes";
    const defaults = tab === "pipeline" ? [...SALES_COLUMNS] : tab === "pipetypes" ? [...PIPELINE_TYPES] : [...CALL_OUTCOMES];
    const items = [...(cfg[configKey] || defaults)];

    el.innerHTML = `
      <div class="card"><h3>${label}</h3>
        <p style="padding:0 16px;color:var(--text-secondary);font-size:13px">${tab === "pipeline" ? "Define the Kanban columns on the Sales Dashboard page." : tab === "pipetypes" ? "Define pipeline types for categorizing leads (Corporate, Partnership, etc.)." : "Define the call outcome options available when logging calls."} Reorder, add, or remove items.</p>
        <div id="stagesList" style="padding:16px"></div>
        <div style="padding:0 16px 16px;display:flex;gap:8px">
          <button class="btn btn-ghost" id="addStage">+ Add</button>
          <button class="btn btn-primary" id="saveStages">Save</button>
          <button class="btn btn-ghost" id="resetStages">Reset to Defaults</button>
        </div>
      </div>`;

    const stList = document.getElementById("stagesList");
    function renderStages() {
      stList.innerHTML = items.map((s, i) => `
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;padding:8px 12px;background:var(--bg-secondary);border-radius:6px">
          <span style="cursor:grab;color:var(--text-secondary)">☰</span>
          <input class="input st-name" data-i="${i}" value="${esc(s)}" style="flex:1">
          <button class="btn btn-ghost st-up" data-i="${i}" style="padding:4px 8px" ${i === 0 ? "disabled" : ""}>↑</button>
          <button class="btn btn-ghost st-down" data-i="${i}" style="padding:4px 8px" ${i === items.length - 1 ? "disabled" : ""}>↓</button>
          <button class="btn btn-ghost" data-dels="${i}" style="color:var(--danger);padding:4px 8px">✕</button>
        </div>`).join("");
      stList.querySelectorAll(".st-up").forEach(btn => btn.addEventListener("click", () => {
        const i = +btn.dataset.i;
        if (i > 0) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; renderStages(); }
      }));
      stList.querySelectorAll(".st-down").forEach(btn => btn.addEventListener("click", () => {
        const i = +btn.dataset.i;
        if (i < items.length - 1) { [items[i], items[i + 1]] = [items[i + 1], items[i]]; renderStages(); }
      }));
      stList.querySelectorAll("[data-dels]").forEach(btn => btn.addEventListener("click", () => {
        items.splice(+btn.dataset.dels, 1);
        renderStages();
      }));
    }
    renderStages();

    document.getElementById("addStage").addEventListener("click", () => { items.push("New Item"); renderStages(); });
    document.getElementById("saveStages").addEventListener("click", () => {
      stList.querySelectorAll(".st-name").forEach(el2 => { items[+el2.dataset.i] = el2.value; });
      cfg[configKey] = items.filter(s => s.trim());
      saveScoreConfig(cfg);
      toast(`${label} saved`, "success");
    });
    document.getElementById("resetStages").addEventListener("click", () => {
      if (confirm(`Reset ${label.toLowerCase()} to defaults?`)) {
        cfg[configKey] = [...defaults];
        saveScoreConfig(cfg);
        renderSettingsTab(tab);
        toast(`${label} reset`, "success");
      }
    });

  } else if (tab === "tags") {
    const tagItems = (cfg.salesTags || [...SALES_TAGS]).map(t => ({...t}));
    el.innerHTML = `
      <div class="card"><h3>Sales Dashboard Tags</h3>
        <p style="padding:0 16px;color:var(--text-secondary);font-size:13px">Add, remove, or edit tags used on Sales Dashboard cards. Each tag has a label and color.</p>
        <div id="tagsList" style="padding:16px"></div>
        <div style="padding:0 16px 16px;display:flex;gap:8px">
          <button class="btn btn-ghost" id="addTag">+ Add Tag</button>
          <button class="btn btn-primary" id="saveTags">Save</button>
          <button class="btn btn-ghost" id="resetTags">Reset to Defaults</button>
        </div>
      </div>`;

    const tagList = document.getElementById("tagsList");
    function renderTags() {
      tagList.innerHTML = tagItems.map((t, i) => `
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;padding:8px 12px;background:var(--bg-secondary);border-radius:6px">
          <input type="color" class="tag-color" data-i="${i}" value="${t.color}" style="width:32px;height:32px;border:none;cursor:pointer">
          <input class="input tag-label" data-i="${i}" value="${esc(t.label)}" style="flex:1" placeholder="Tag label">
          <input class="input tag-id" data-i="${i}" value="${esc(t.id)}" style="width:120px;font-size:11px;color:var(--text-secondary)" placeholder="tag-id">
          <button class="btn btn-ghost" data-delt="${i}" style="color:var(--danger);padding:4px 8px">✕</button>
        </div>`).join("");
      tagList.querySelectorAll("[data-delt]").forEach(btn => btn.addEventListener("click", () => { tagItems.splice(+btn.dataset.delt, 1); renderTags(); }));
    }
    renderTags();

    document.getElementById("addTag").addEventListener("click", () => {
      const id = "tag-" + Date.now();
      tagItems.push({ id, label: "New Tag", color: "#4C8DFF" });
      renderTags();
    });
    document.getElementById("saveTags").addEventListener("click", () => {
      tagList.querySelectorAll(".tag-label").forEach(el2 => { tagItems[+el2.dataset.i].label = el2.value; });
      tagList.querySelectorAll(".tag-id").forEach(el2 => { tagItems[+el2.dataset.i].id = el2.value; });
      tagList.querySelectorAll(".tag-color").forEach(el2 => { tagItems[+el2.dataset.i].color = el2.value; });
      cfg.salesTags = tagItems.filter(t => t.label.trim() && t.id.trim());
      saveScoreConfig(cfg);
      toast("Tags saved", "success");
    });
    document.getElementById("resetTags").addEventListener("click", () => {
      if (confirm("Reset tags to defaults?")) {
        cfg.salesTags = [...SALES_TAGS];
        saveScoreConfig(cfg);
        renderSettingsTab("tags");
        toast("Tags reset", "success");
      }
    });
  }
}

// ── One-time seed: populate Sales Dashboard from spreadsheet data ──
function seedSalesPipeline() {
  // Demo seeding: spreads the hottest fictional leads across the sales board.
  const cols = SALES_COLUMNS, types = PIPELINE_TYPES, owners = ["alex@example.com", "sam@example.com", "priya@example.com", "jordan@example.com"];
  const notes = ["Intro call booked after calendar click", "Asked for pricing deck, follow up Thursday", "Case study shared, waiting on reply",
    "Referred us to their Head of Benefits", "Pilot scope agreed, legal reviewing MSA", "Went quiet after demo, re-engage next quarter",
    "Positive reply to LinkedIn note", "Requested a call after the webinar"];
  const tagSets = [["assigned"], ["followed-up"], ["follow-up-pending"], ["linkedin"], ["call-pending"], ["event-invite"], ["case-study-shared"], ["positive"], ["cold"]];
  const hot = S.leads.filter(l => l.priority === "High Priority" || l.clicks > 0).slice(0, 28);
  hot.forEach((lead, n) => {
    if (!S.store[lead.id]) S.store[lead.id] = {};
    const sd = S.store[lead.id];
    sd.salesColumn = cols[n % cols.length];
    sd.pipelineType = types[n % 5];
    sd.pipeNote = notes[n % notes.length];
    sd.salesTags = tagSets[n % tagSets.length];
    sd.owner = owners[n % owners.length];
  });
  saveStore();
}

// ── XSS prevention ──
function esc(s) {
  if (s == null) return "";
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
