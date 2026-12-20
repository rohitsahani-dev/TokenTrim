# Go-To-Market (GTM) Plan — TokenTrim

> **Status:** Planning strategy using **explicitly labelled hypothetical assumptions**. TokenTrim currently has **0 paying customers, 0 verified customer interviews (`CUSTOMER_CONVERSATIONS.md`), and no live acquisition data**.

## Positioning

- **Product:** TokenTrim — Free LLM Cost Optimizer by Meterline
- **Tagline:** *Cut AI costs. Keep performance.*
- **Core promise:** Deterministic LLM pricing, prompt caching and batch modeling, and verified read-only provider usage syncs without guessing unknown values or blending estimated costs with actual billing dollars.

## Target Customer (ICP)

Seed-to-Series B engineering teams and technical founders spending **$1,500–$50,000 per month** across OpenAI, Anthropic, Google Gemini, Mistral, DeepSeek, or Fireworks AI. They typically run multiple customer-facing LLM features in production, feel billing anxiety before quarterly reviews, and lack a dedicated FinOps engineer. Early champions are usually senior backend engineers, staff engineers, or CTOs responsible for both latency/quality and cloud margins.

## Initial Customer Acquisition Strategy

TokenTrim uses a **product-led, zero-login wedge**:
1. **Free calculator entry:** An engineer models one or two workloads manually—or describes them in plain English via AI intake—and gets baseline cost, caching break-even checks, batch savings, and lifecycle warnings in under two minutes with no account required.
2. **Shareable proof artifact (`/r/:reportId`):** The engineer exports an unguessable, sanitized public cost snapshot (zero emails, zero credentials) to share with a CTO, CFO, or co-founder.
3. **Guided audit lead capture (`/api/leads`):** Teams wanting deeper review request a follow-up audit using a privacy-first contact form (no implied marketing opt-in).
4. **Continuous monitoring upgrade:** Teams that want ongoing actual-vs-estimated tracking create an authenticated workspace and connect read-only Admin API keys on `Provider Connections`.

## Distribution Channels

1. **Technical teardown content:** Short, reproducible posts showing real pricing cliffs (`>272K` OpenAI tier jumps, Anthropic `>100K` Haiku scaling, Gemini 3.8 intro-to-standard transitions) and caching break-even formulas, linking directly into TokenTrim.
2. **Developer communities:** Show HN launch, targeted posts in engineering communities (`r/SaaS`, AI engineering Discords/Slack groups), and concise LinkedIn breakdowns aimed at engineering managers.
3. **Direct founder-led outreach:** Personalized outreach offering 15-minute live cost reviews for startups visibly shipping LLM products.

## Conversion Funnel & Hypothetical Acquisition Math

*(All rates below are unvalidated planning assumptions to test post-launch — NOT measured results.)*

| Funnel Stage | Assumed Rate | Illustrative Monthly Volume |
|---|---|---|
| Unique visitors from content/community | Baseline assumption | 1,000 visitors |
| Activated (`≥1` workload modeled or AI-extracted) | 25% of visitors | 250 activated users |
| Generates shareable public report (`/r/:reportId`) | 20% of activated | 50 shared reports |
| Submits guided audit lead (`/api/leads`) | 10% of report creators *(or 2% of activated)* | 5 qualified leads |
| Converts to hypothetical paid Team plan (`$79/mo`) | 20% of qualified leads | 1 new paying team / month |

## Key Acquisition Assumptions to Validate

- Engineers are willing to model rough token volumes before sharing real billing keys.
- Shareable `/r/:reportId` links create internal word-of-mouth between engineers and budget owners.
- Organic technical teardown content produces lower CAC than paid ads at early stage (`$0` direct media spend initially; founder time is the main acquisition cost).
- At least 1 in 5 teams requesting an audit will consider paying for recurring actual-vs-estimated tracking once live provider syncs are verified.
