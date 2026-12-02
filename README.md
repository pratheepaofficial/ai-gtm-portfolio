# AI GTM Systems Portfolio

**Signal-based ABM and lead-intelligence systems I designed and ran for a B2B SaaS go-to-market team, published as open templates with fictional sample data.**

### ▶ [Open the live demo](https://pratheepaofficial.github.io/ai-gtm-portfolio/signal-library/)

> Built and run in production by a three-person B2B marketing team. Replacing outsourced SDR calling with a scored, multichannel approach took qualified appointments from **10 to 60** across comparable three-month periods.

---

## 1. Signal Library Control Room

`signal-library/index.html` is the command centre for signal-based ABM. Eleven AI signal agents watch public sources for buying signals (leadership changes, workforce pressure, new investment, buying activity and more). Each account is checked against the ICP, a Director or VP champion is named, and the account waits for human approval before any research or outreach happens.

- **Command view**: agent readiness, pipeline from detection to reply, 90-day signal timeline
- **Approval queue**: proof link, primary person and champion for every account. Nothing moves without approval
- **Champion path**: identified → verified → intro requested → responded
- **Method**: the 8-step path from signal to conversation

It runs in **demo mode** with fictional companies and people when opened outside its live workspace. To adapt it, set your company name, sender and pitch in the `CONFIG` block at the top of the script.

![Command view](docs/command.png)
![Approval queue](docs/approval-queue.png)
![Champion path](docs/champions.png)

## 2. Lead Intelligence Dashboard (case study)

A marketing intelligence dashboard that turned outbound campaign data into a ranked, sales-ready call queue. Code template coming soon.

- **Lemlist sync**: campaigns, leads and activity (opens, clicks, replies, calendar clicks)
- **Apollo enrichment**: company and contact research for every lead
- **Lead scoring**: engagement plus buyer fit, sorted into High, Medium, Low and Do Not Contact
- **Sales tracks**: separate ICP rules per buyer segment
- **Connected sources**: CRM, web analytics, search console, forms and session recordings in one view

```
Lemlist API ──┐
              ├──► Node.js server ──► Scoring engine ──► JSON data store
Apollo API ───┘          │
                         ▼
               Vanilla JS dashboard (SPA)
        priority queue · tracks · analytics · lead detail
```

| Component | Signals | Notes |
| --- | --- | --- |
| Engagement | opens, clicks, replies, calendar clicks | Replies and calendar clicks weigh most; bounces and unsubscribes subtract |
| Buyer fit | title seniority, industry, ICP match | Editable per sales track |
| Tier | High · Medium · Low · Do Not Contact | Drives the order of the call queue |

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
