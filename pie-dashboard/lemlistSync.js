const DEFAULT_LIMIT = 100;
const contactCache = new Map();

function createLemlistSync({ apiKey, baseUrl = "https://api.lemlist.com" }) {
  if (!apiKey) throw new Error("LEMLIST_API_KEY is not configured");

  async function apiGet(apiPath, params = {}, retries = 3) {
    const url = new URL(apiPath, baseUrl);
    url.searchParams.set("access_token", apiKey);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    }

    for (let attempt = 0; attempt <= retries; attempt++) {
      const response = await fetch(url, { headers: { Accept: "application/json" } });
      if (response.status === 429) {
        const wait = Math.min(2000 * Math.pow(2, attempt), 30000);
        console.log(`Rate limited on ${apiPath}, waiting ${wait}ms (attempt ${attempt + 1}/${retries + 1})`);
        await new Promise(r => setTimeout(r, wait));
        continue;
      }
      const text = await response.text();
      const body = parseJson(text);
      if (!response.ok) {
        const detail = typeof body === "string" ? body : body?.message || body?.error || text;
        throw new Error(`Lemlist ${apiPath} failed with HTTP ${response.status}: ${detail}`);
      }
      return body;
    }
    throw new Error(`Lemlist ${apiPath} failed: rate limited after ${retries + 1} attempts`);
  }

  async function fetchCampaigns({ includeArchived = false } = {}) {
    const allCampaigns = [];
    const seen = new Set();
    const limit = 100;
    for (let offset = 0; ; offset += limit) {
      const body = await apiGet("/api/campaigns", { limit, offset });
      const page = extractItems(body, "campaigns");
      for (const raw of page) {
        const c = normalizeCampaign(raw);
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        allCampaigns.push(c);
      }
      if (page.length < limit) break;
    }
    return includeArchived ? allCampaigns : allCampaigns.filter(campaign => !campaign.archived);
  }

  async function fetchPaged(apiPath, { limit = DEFAULT_LIMIT, max = 5000, params = {} } = {}) {
    const items = [];
    const seen = new Set();
    let pages = 0;

    for (let offset = 0; items.length < max; offset += limit) {
      pages += 1;
      const body = await apiGet(apiPath, { ...params, limit, offset });
      const pageItems = extractItems(body);
      for (const item of pageItems) {
        const key = itemKey(item) || `${offset}:${items.length}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(item);
        if (items.length >= max) break;
      }
      if (pageItems.length < limit) {
        return { items, pageInfo: { pages, returned: items.length, limit, max, truncated: false } };
      }
    }

    return { items, pageInfo: { pages, returned: items.length, limit, max, truncated: true } };
  }

  async function fetchCampaignLeads(campaigns, { maxPerCampaign = 5000 } = {}) {
    const all = [];
    const campaignSummaries = [];

    for (const campaign of campaigns) {
      const { items, pageInfo } = await fetchPaged(`/api/campaigns/${encodeURIComponent(campaign.id)}/leads`, {
        limit: 100,
        max: maxPerCampaign
      });
      const leads = items.map(lead => ({ ...lead, campaignId: campaign.id, campaignName: campaign.name }));
      all.push(...leads);
      campaignSummaries.push({ campaignId: campaign.id, name: campaign.name, returned: leads.length, pageInfo });
      await new Promise(r => setTimeout(r, 500));
    }

    return { items: all, pageInfo: { campaigns: campaignSummaries, returned: all.length } };
  }

  async function fetchActivitiesForCampaigns(campaigns, { max = 10000 } = {}) {
    const campaignIds = new Set(campaigns.flatMap(campaign => [campaign.id, campaign.sequenceId]).filter(Boolean));
    const { items, pageInfo } = await fetchPaged("/api/activities", {
      limit: 100,
      max,
      params: { version: "v2" }
    });
    const filtered = items.filter(activity => activityCampaignKeys(activity).some(key => campaignIds.has(key)));
    return { items: filtered, pageInfo: { ...pageInfo, scanned: items.length, returned: filtered.length } };
  }

  async function fetchContactsById(contactIds, { max = 2500, concurrency = 6 } = {}) {
    const ids = [...new Set(contactIds.filter(Boolean))].slice(0, max);
    const items = [];
    let errors = 0;
    const missingIds = [];
    let cachedCount = 0;

    for (const id of ids) {
      if (contactCache.has(id)) {
        items.push(contactCache.get(id));
        cachedCount += 1;
      }
      else missingIds.push(id);
    }

    for (let index = 0; index < missingIds.length; index += concurrency) {
      const batch = missingIds.slice(index, index + concurrency);
      const results = await Promise.all(batch.map(async id => {
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          try {
            const contact = await apiGet(`/api/contacts/${encodeURIComponent(id)}`);
            if (contact && (contact._id || contact.id)) contactCache.set(id, contact);
            return contact;
          } catch {
            if (attempt === 2) {
              errors += 1;
              return null;
            }
            await delay(250 * attempt);
          }
        }
      }));
      for (const contact of results) {
        if (contact && (contact._id || contact.id)) items.push(contact);
      }
    }

    return {
      items,
      pageInfo: {
        requested: contactIds.length,
        attempted: ids.length,
        fromCache: cachedCount,
        returned: items.length,
        errors,
        truncated: contactIds.length > ids.length,
        max
      }
    };
  }

  async function buildLeadDatabase({
    campaignIds = [],
    campaignNames = [],
    includeArchived = false,
    activityMax = 10000,
    contactMax = 2500,
    maxPerCampaign = 5000
  } = {}) {
    const allCampaigns = await fetchCampaigns({ includeArchived: true });
    const selectedIdSet = new Set(campaignIds.filter(Boolean));
    const selectedNameSet = new Set(campaignNames.filter(Boolean));
    let campaigns = includeArchived ? allCampaigns : allCampaigns.filter(campaign => !campaign.archived);

    if (selectedIdSet.size || selectedNameSet.size) {
      campaigns = campaigns.filter(campaign => selectedIdSet.has(campaign.id) || selectedNameSet.has(campaign.name));
    }

    const campaignLeadResult = await fetchCampaignLeads(campaigns, { maxPerCampaign });
    const activityResult = await fetchActivitiesForCampaigns(campaigns, { max: activityMax });

    const contactIds = campaignLeadResult.items.map(lead => lead.contactId).filter(Boolean);
    const activityContactIds = activityResult.items.map(activity => activity.contactId).filter(Boolean);
    const contactResult = await fetchContactsById([...contactIds, ...activityContactIds], { max: contactMax });

    const campaignById = new Map();
    for (const campaign of campaigns) {
      for (const key of [campaign.id, campaign.sequenceId].filter(Boolean)) campaignById.set(key, campaign);
    }

    const contactById = new Map(contactResult.items.map(contact => [contact._id || contact.id || contact.contactId, contact]));
    const leadByKey = new Map();

    for (const campaignLead of campaignLeadResult.items) {
      const campaign = campaignById.get(campaignLead.campaignId) || normalizeCampaign({ _id: campaignLead.campaignId, name: campaignLead.campaignName });
      const contact = contactById.get(campaignLead.contactId) || {};
      const lead = createLeadRecord({ campaignLead, contact, campaign });
      leadByKey.set(lead.recordKey, lead);
    }

    for (const activity of activityResult.items) {
      const campaign = activityCampaignKeys(activity).map(key => campaignById.get(key)).find(Boolean) || normalizeCampaign({ name: activity.campaignName || activity.name });
      const recordKey = makeRecordKey(campaign.id, activity.leadId, activity.contactId, activity.leadEmail);
      const contact = contactById.get(activity.contactId) || {};
      const lead = leadByKey.get(recordKey) || createLeadRecord({
        campaignLead: {
          _id: activity.leadId,
          contactId: activity.contactId,
          state: activity.lead?.state || "",
          campaignId: campaign.id,
          campaignName: campaign.name
        },
        contact,
        campaign,
        activity
      });
      mergeActivity(lead, activity, campaign);
      leadByKey.set(lead.recordKey, lead);
    }

    const leads = [...leadByKey.values()].map(finalizeLead).sort((a, b) => {
      const activityDelta = new Date(b.latestActivityDate || 0) - new Date(a.latestActivityDate || 0);
      return activityDelta || String(a.fullName).localeCompare(String(b.fullName));
    });

    const campaignMetrics = summarizeCampaigns(campaigns, leads);

    return {
      source: "lemlist",
      campaigns: campaignMetrics,
      leads,
      counts: {
        allCampaigns: allCampaigns.length,
        campaigns: campaigns.length,
        campaignLeads: campaignLeadResult.items.length,
        activities: activityResult.items.length,
        contacts: contactResult.items.length,
        leads: leads.length
      },
      pageInfo: {
        archivedCampaignsExcluded: !includeArchived,
        campaignLeads: campaignLeadResult.pageInfo,
        activities: activityResult.pageInfo,
        contacts: contactResult.pageInfo
      }
    };
  }

  async function apiPost(apiPath, body = {}, retries = 3) {
    const url = new URL(apiPath, baseUrl);
    url.searchParams.set("access_token", apiKey);
    for (let attempt = 0; attempt <= retries; attempt++) {
      const response = await fetch(url, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (response.status === 429) {
        const wait = Math.min(2000 * Math.pow(2, attempt), 30000);
        await new Promise(r => setTimeout(r, wait));
        continue;
      }
      const text = await response.text();
      const result = parseJson(text);
      if (!response.ok) {
        const detail = typeof result === "string" ? result : result?.message || result?.error || text;
        throw new Error(`Lemlist POST ${apiPath} HTTP ${response.status}: ${detail}`);
      }
      return result;
    }
    throw new Error(`Lemlist POST ${apiPath}: rate limited after ${retries + 1} attempts`);
  }

  async function addLeadToCampaign(campaignId, lead) {
    const email = (lead.email || "").trim().toLowerCase();
    if (!email) throw new Error("Email is required");
    const body = {};
    if (lead.firstName) body.firstName = lead.firstName;
    if (lead.lastName) body.lastName = lead.lastName;
    if (lead.company || lead.companyName) body.companyName = lead.company || lead.companyName;
    if (lead.title) body.title = lead.title;
    if (lead.phone) body.phone = lead.phone;
    if (lead.linkedinUrl) body.linkedinUrl = lead.linkedinUrl;
    return apiPost(`/api/campaigns/${campaignId}/leads/${encodeURIComponent(email)}`, body);
  }

  return {
    fetchCampaigns,
    buildLeadDatabase,
    addLeadToCampaign
  };
}

function normalizeCampaign(raw = {}) {
  const name = raw.name || raw.campaignName || raw.title || "Unnamed campaign";
  const status = raw.archived ? "Archived" : titleCase(raw.status || raw.state || "Unknown");
  return {
    id: raw._id || raw.id || raw.campaignId || raw.sequenceId || name,
    sequenceId: raw.sequenceId || "",
    name,
    campaignStatus: status,
    status,
    archived: Boolean(raw.archived),
    createdAt: raw.createdAt || "",
    track: inferTrack(name),
    raw
  };
}

function createLeadRecord({ campaignLead = {}, contact = {}, campaign = {}, activity = {} }) {
  const fields = { ...(activity.lead?.variables || {}), ...(contact.fields || {}), ...(contact.customFields || {}) };
  const firstName = contact.firstName || activity.leadFirstName || fields.firstName || fields["First Name"] || "";
  const lastName = contact.lastName || activity.leadLastName || fields.lastName || fields["Last Name"] || "";
  const fullName = contact.fullName || joinName(firstName, lastName) || activity.leadEmail || contact.email || "Unknown lead";
  const email = contact.email || activity.leadEmail || fields.email || fields.Email || "";
  const campaignId = campaign.id || campaignLead.campaignId || activity.campaignId || "";
  const leadId = campaignLead._id || campaignLead.id || campaignLead.leadId || activity.leadId || "";
  const contactId = campaignLead.contactId || activity.contactId || contact._id || contact.id || "";

  return {
    recordKey: makeRecordKey(campaignId, leadId, contactId, email),
    id: makeRecordKey(campaignId, leadId, contactId, email),
    leadId,
    contactId,
    fullName,
    firstName,
    lastName,
    title: contact.jobTitle || fields.jobTitle || fields.title || fields["Job Title"] || activity.leadJobTitle || "",
    company: activity.leadCompanyName || contact.companyName || contact.company || fields.companyName || fields.company || fields["Company Name"] || fields["Company Name for Emails"] || "",
    domain: activity.leadCompanyDomain || contact.companyDomain || fields.companyDomain || fields.domain || fields["Company Domain"] || extractDomain(email),
    email,
    linkedin: activity.linkedinUrl || contact.linkedinUrl || contact.linkedinUrlSalesNav || fields.linkedinUrl || fields["LinkedIn URL"] || "",
    location: contact.location || fields.location || fields.Location || "",
    industry: contact.industry || fields.industry || fields.Industry || "",
    campaignId,
    campaign: campaign.name || campaignLead.campaignName || activity.campaignName || "Unassigned campaign",
    campaignStatus: campaign.campaignStatus || campaign.status || "Unknown",
    track: campaign.track || inferTrack(campaign.name || campaignLead.campaignName || activity.campaignName || ""),
    lemlistState: campaignLead.state || activity.lead?.state || "",
    latest: "No activity yet",
    latestActivityDate: "",
    content: "",
    score: 0,
    priority: "Low Priority",
    stage: "New Signal",
    next: "Review manually",
    calendar: false,
    reply: false,
    opens: 0,
    clicks: 0,
    replies: 0,
    sent: 0,
    bounced: 0,
    botClicks: 0,
    events: [],
    notes: [],
    actions: [],
    tags: [],
    owner: activity.sendUserName || "",
    source: "Lemlist",
    status: "Active",
    apollo: "Not requested",
    phone: "",
    ai: ""
  };
}

function mergeActivity(lead, activity, campaign) {
  const type = String(activity.type || "activity");
  const lower = type.toLowerCase();
  const url = extractUrl(activity);
  const click = classifyClick(url, activity);
  const date = activity.createdAt || "";
  const detail = activity.subject || activity.messagePreview || url || readableActivity(type, activity);
  const activityFields = activity.lead?.variables || {};
  const activityName = joinName(activity.leadFirstName || activityFields.firstName, activity.leadLastName || activityFields.lastName);

  if ((!lead.fullName || lead.fullName === "Unknown lead") && activityName) lead.fullName = activityName;
  if (!lead.email && activity.leadEmail) lead.email = activity.leadEmail;
  if (!lead.title) lead.title = activity.leadJobTitle || activityFields.jobTitle || activityFields.title || activityFields["Job Title"] || "";
  if (!lead.company) lead.company = activity.leadCompanyName || activityFields.companyName || activityFields.company || activityFields["Company Name"] || activityFields["Company Name for Emails"] || "";
  if (!lead.domain) lead.domain = activity.leadCompanyDomain || activityFields.companyDomain || activityFields.domain || activityFields["Company Domain"] || extractDomain(lead.email);
  if (!lead.linkedin) lead.linkedin = activity.linkedinUrl || activityFields.linkedinUrl || activityFields["LinkedIn URL"] || "";

  lead.events.push({
    id: activity._id || `${lead.recordKey}:${lead.events.length}`,
    type,
    date,
    subject: detail,
    url,
    location: url,
    clickCategory: click.category,
    qualifiedClick: click.qualified,
    bot: Boolean(activity.bot),
    campaign: campaign.name || lead.campaign
  });

  if (!lead.latestActivityDate || new Date(date || 0) > new Date(lead.latestActivityDate || 0)) {
    lead.latestActivityDate = date;
    lead.latest = readableActivity(type, activity);
    lead.content = url || detail;
  }

  if (lower.includes("sent")) lead.sent += 1;
  if (lower.includes("open")) lead.opens += 1;
  if (lower.includes("bounce")) lead.bounced += 1;
  if (lower.includes("reply") || lower.includes("interested")) {
    lead.replies += 1;
    lead.reply = true;
  }
  if (lower.includes("click")) {
    if (activity.bot || !click.qualified) lead.botClicks += 1;
    else lead.clicks += 1;
    if (click.category === "Calendar link click") lead.calendar = true;
  }
  if (lower.includes("linkedinconnectionaccepted") || lower.includes("linkedin_connection_accepted") || lower.includes("connection_accepted")) lead.linkedinAccepted = true;
  if (activity.sendUserName) lead.owner = activity.sendUserName;
}

function finalizeLead(lead) {
  const score = Math.min(100, Math.round((lead.opens * 2) + (lead.clicks * 14) + (lead.replies * 24) + (lead.calendar ? 35 : 0) - (lead.bounced ? 20 : 0)));
  lead.score = Math.max(0, score);
  if (lead.calendar || lead.score >= 70 || lead.replies > 0) {
    lead.priority = "High Priority";
    lead.stage = "Good for Call";
    lead.next = lead.calendar ? "Call after calendar-click review" : lead.replies ? "Review reply and follow up" : "Send personalized follow-up";
    lead.inPriorityQueue = true;
  } else if (lead.clicks > 0 || lead.score >= 35) {
    lead.priority = "Medium Priority";
    lead.stage = "Review Needed";
    lead.next = "Use clicked content in follow-up";
    lead.inPriorityQueue = false;
  } else if (lead.opens > 0) {
    lead.priority = "Nurture Candidate";
    lead.stage = "Move to Nurture";
    lead.next = "Monitor or nurture";
    lead.inPriorityQueue = false;
  } else {
    lead.inPriorityQueue = false;
  }
  lead.notes = lead.events.slice(0, 10).map(event => `${event.type}: ${event.url || event.subject || "No detail"}`);
  return lead;
}

function summarizeCampaigns(campaigns, leads) {
  const stats = new Map(campaigns.map(campaign => [campaign.id, {
    ...campaign,
    leads: 0,
    sent: 0,
    opens: 0,
    clicks: 0,
    uniqueClicks: 0,
    replies: 0,
    calendarClicks: 0,
    botClicks: 0,
    high: 0,
    medium: 0,
    nurture: 0,
    appointments: 0,
    topContent: "",
    score: 0,
    action: "Sync activity events for scoring"
  }]));

  const contentCounts = new Map();

  for (const lead of leads) {
    const stat = stats.get(lead.campaignId);
    if (!stat) continue;
    stat.leads += 1;
    stat.sent += lead.sent || 0;
    stat.opens += lead.opens || 0;
    stat.clicks += lead.clicks || 0;
    stat.replies += lead.replies || 0;
    stat.calendarClicks += lead.calendar ? 1 : 0;
    stat.botClicks += lead.botClicks || 0;
    if (lead.clicks > 0) stat.uniqueClicks += 1;
    if (lead.priority === "High Priority") stat.high += 1;
    if (lead.priority === "Medium Priority") stat.medium += 1;
    if (lead.priority === "Nurture Candidate") stat.nurture += 1;
    const firstContent = (lead.events || []).find(event => event.qualifiedClick && event.url)?.url;
    if (firstContent) {
      const key = `${lead.campaignId}|${firstContent}`;
      contentCounts.set(key, (contentCounts.get(key) || 0) + 1);
    }
  }

  for (const stat of stats.values()) {
    stat.score = Math.min(100, Math.round((stat.opens * 0.03) + (stat.clicks * 0.45) + (stat.replies * 2) + (stat.calendarClicks * 4)));
    stat.status = campaignPerformanceStatus(stat);
    stat.action = campaignAction(stat);
    stat.topContent = [...contentCounts.entries()]
      .filter(([key]) => key.startsWith(`${stat.id}|`))
      .sort((a, b) => b[1] - a[1])[0]?.[0].split("|").slice(1).join("|") || "";
  }

  return [...stats.values()];
}

function extractItems(body, preferredKey = "") {
  if (Array.isArray(body)) return body;
  if (!body || typeof body !== "object") return [];
  return body[preferredKey] || body.data || body.items || body.results || body.leads || body.activities || body.contacts || body.campaigns || [];
}

function parseJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}

function itemKey(item) {
  return item?._id || item?.id || item?.leadId || item?.contactId || item?.email || "";
}

function activityCampaignKeys(activity = {}) {
  return [
    activity.campaignId,
    activity.sequenceId,
    activity.campaign?._id,
    activity.campaign?.id,
    activity.metaData?.campaignId,
    activity.metaData?.sequenceId,
    activity.metadata?.campaignId,
    activity.metadata?.sequenceId
  ].filter(Boolean);
}

function makeRecordKey(campaignId = "", leadId = "", contactId = "", email = "") {
  return [campaignId || "campaign", leadId || contactId || email || "lead"].join("::");
}

function extractUrl(activity = {}) {
  const candidates = [
    activity.location,
    activity.url,
    activity.link,
    activity.clickedUrl,
    activity.targetUrl,
    activity.redirectUrl,
    activity.href,
    activity.extra?.location,
    activity.extra?.url,
    activity.data?.location,
    activity.data?.url,
    activity.details?.location,
    activity.details?.url,
    activity.metaData?.location,
    activity.metaData?.url,
    activity.metadata?.location,
    activity.metadata?.url,
    activity.payload?.location,
    activity.payload?.url
  ];
  for (const candidate of candidates) {
    const url = normalizeUrl(candidate);
    if (url) return url;
  }
  return "";
}

function normalizeUrl(value) {
  if (!value) return "";
  if (typeof value === "object") return normalizeUrl(value.url || value.href || value.link);
  const text = String(value).trim().replace(/&amp;/g, "&");
  return /^https?:\/\//i.test(text) ? text : "";
}

function classifyClick(url, activity = {}) {
  if (!url) return { category: "", qualified: false };
  const text = url.toLowerCase();
  if (activity.bot) return { category: "Bot click", qualified: false };
  if (text.includes("from-email-sig") || /^https?:\/\/(www\.)?example\.com\/?(\?[^/]*)?$/i.test(url)) {
    return { category: "Ignored signature / generic homepage click", qualified: false };
  }
  if (text.includes("unsubscribe") || text.includes("lemlist") || text.includes("tracking")) {
    return { category: "Excluded from scoring", qualified: false };
  }
  if (text.includes("calendar.google.com") || text.includes("calendly") || text.includes("appointments")) return { category: "Calendar link click", qualified: true };
  if (text.includes("linkedin.com")) return { category: "LinkedIn click", qualified: true };
  return { category: "Content click", qualified: true };
}

function readableActivity(type, activity = {}) {
  const label = String(type || "activity").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
  return activity.bot ? `${label} (bot flagged)` : label;
}

function campaignPerformanceStatus(stat) {
  if (stat.calendarClicks || stat.replies > 0 || stat.score >= 70) return "Sales Ready";
  if (stat.clicks > 0 || stat.score >= 35) return "Warm Engagement";
  if (stat.opens > 0) return "Nurture Opportunity";
  return "Needs Review";
}

function campaignAction(stat) {
  if (stat.calendarClicks) return "Prioritize calendar-click follow-up";
  if (stat.replies) return "Route replies to sales review";
  if (stat.clicks) return "Use clicked content in personalized follow-up";
  if (stat.opens) return "Monitor open-only leads";
  return "No live engagement yet";
}

function inferTrack(name = "") {
  const text = name.toLowerCase();
  if (text.includes("partner") || text.includes("channel")) return "Partner Track";
  if (text.includes("ngo") || text.includes("nonprofit") || text.includes("veteran") || text.includes("mission")) return "Mission Track";
  return "Commercial Track";
}

function extractDomain(email = "") {
  return String(email).includes("@") ? String(email).split("@").pop() : "";
}

function joinName(first, last) {
  return [first, last].filter(Boolean).join(" ").trim();
}

function titleCase(value = "") {
  return String(value).trim().replace(/^./, character => character.toUpperCase());
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { createLemlistSync };
