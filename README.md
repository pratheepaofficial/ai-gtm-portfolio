# AI GTM Systems Portfolio

**Signal-based ABM and lead-intelligence systems I designed and ran for a B2B SaaS go-to-market team, published as open templates with fictional sample data.**

### ▶ [Open the portfolio](https://pratheepaofficial.github.io/ai-gtm-portfolio/)

> Built and run in production by a three-person B2B marketing team. Replacing outsourced SDR calling with a scored, multichannel approach took qualified appointments from **10 to 60** across comparable three-month periods.

---

## 1. Signal Library Control Room

### ▶ [Open the live demo](https://pratheepaofficial.github.io/ai-gtm-portfolio/signal-library/)

`signal-library/index.html` is the command centre for signal-based ABM. Eleven AI signal agents watch public sources for buying signals (leadership changes, workforce pressure, new investment, buying activity and more). Each account is checked against the ICP, a Director or VP champion is named, and the account waits for human approval before any research or outreach happens.

- **Command view**: agent readiness, pipeline from detection to reply, 90-day signal timeline
- **Approval queue**: proof link, primary person and champion for every account. Nothing moves without approval
- **Champion path**: identified → verified → intro requested → responded
- **Method**: the 8-step path from signal to conversation

It runs in **demo mode** with fictional companies and people when opened outside its live workspace. To adapt it, set your company name, sender and pitch in the `CONFIG` block at the top of the script.

![Command view](docs/command.png)
![Approval queue](docs/approval-queue.png)
![Champion path](docs/champions.png)

## 2. Marketing Intelligence Dashboard

### ▶ [Open the live demo](https://pratheepaofficial.github.io/ai-gtm-portfolio/pie-dashboard/)

`pie-dashboard/` is the full marketing and sales intelligence hub: every outreach, CRM, website and social signal in one view, with each lead scored and routed to the right next action.

- **Dashboard**: leads, priority tiers, opens, clicks, replies, calendar clicks, calls and pipeline at a glance
- **Campaigns**: Lemlist campaign performance with a status and recommended action for each
- **Contacts and Priority Leads**: every lead scored on engagement plus buyer fit, with a full activity timeline
- **Click Tracker**: which content each lead clicked, with bot and signature clicks filtered out
- **Sales Dashboard**: drag-and-drop board from appointment booked to deal won, with owners, tags and notes
- **ABM Target List**: top 25% of accounts ranked by ABM score, with Apollo enrichment and buying signals
- **Website**: GA4, Search Console, Microsoft Clarity behaviour data and an AI-visibility score
- **LinkedIn**: post and page performance through Buffer
- **Insights and Reports**: period comparisons, track performance and next-step recommendations
- **Zoho CRM sync** and **Zoho Forms** submissions matched to leads

![Dashboard](docs/dashboard-home.png)
![Sales board](docs/dashboard-sales.png)
![ABM target list](docs/dashboard-abm.png)
![Website intelligence](docs/dashboard-website.png)

```
Lemlist ─┐                                   ┌─► Dashboard · Campaigns · Contacts
Apollo ──┤                                   ├─► Priority Leads · Click Tracker
Zoho CRM ┼──► Node.js server ──► Scoring ────┼─► Sales board · ABM target list
GA4/GSC ─┤    (zero dependencies)  engine    ├─► Website · LinkedIn · Reports
Clarity ─┤                                   └─► Zoho push for replied leads
Buffer ──┘
```

| Component | Signals | Notes |
| --- | --- | --- |
| Engagement | opens, clicks, replies, calendar clicks | Calendar clicks and replies weigh most; bounces subtract; bot and signature clicks are ignored |
| Buyer fit | title seniority, industry, ICP match | Rules per sales track (Commercial, Partner, Mission) |
| Tier | High · Medium · Nurture · Low | Drives the call queue and the sales board |

**Run it yourself**

```bash
cd pie-dashboard
cp .env.example .env     # add your keys, brand name and admin login
node server.js           # http://localhost:4173
```

No keys yet? Open `pie-dashboard/index.html?demo` to run it on the built-in sample data.

## Principles

1. **One source of truth**: campaign, lead and engagement data in one place.
2. **Score before you call**: callers start with people who are already interested.
3. **Humans approve, agents prepare**: no outreach without sign-off.

## Data and privacy

All companies, people and signals in this repo are fictional. No client data, contacts or API keys are included.

## Author

**Pratheepa Kannan**, B2B GTM strategy and marketing systems leader · [marketersnotebook.com](https://marketersnotebook.com)

## License

MIT
