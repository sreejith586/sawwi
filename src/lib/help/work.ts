import type { HelpArticle } from "./types";

const updated = "2026-12-30";

export const WORK: HelpArticle[] = [
  {
    slug: "inbox",
    nav: "Inbox",
    title: "Use the Inbox",
    description: "Bring work email from your Gmail into Sawwi, send invoices and reports to the right automation, and reply to suppliers after you approve.",
    intro: "The Inbox shows the work email from your own Gmail: supplier invoices and quotes, courier remittances and marketplace settlements.",
    who: "Owners, admins and editors, each with their own mailbox",
    where: { label: "Inbox", path: "/inbox" },
    image: { src: "/help/inbox.webp", alt: "The Inbox, with email from suppliers and marketplaces" },
    sections: [
      { h2: "Connect your mailbox", paras: ["[Connect your Gmail](connect-gmail) once. Sawwi then checks it every 15 minutes. **Check mail now** checks it straight away."] },
      {
        h2: "What comes in",
        paras: ["Only email that fits the rules comes in: from your suppliers, from couriers, marketplaces and payment providers, and in threads Sawwi started. Email from others that looks like an invoice or a payment is marked **Possibly relevant**, so you can keep it or remove it.", "Change this under **Rules**, where you can add senders, words and Gmail labels."],
      },
      { h2: "Send a file to its automation", paras: ["When Sawwi is sure, it sends the file on by itself: an invoice becomes a draft, a courier's report a remittance to review. For the rest, open the thread and use **Send to…**. Nothing is approved by itself."] },
      { h2: "Reply", paras: ["Open a thread and start a draft. Sawwi can write it from the facts it has. Read it, change it if needed, then choose **Approve and send**. It goes out from your own address."] },
      {
        h2: "An email is missing",
        bullets: ["**Didn't come in** lists email and files that failed, with the reason and **Try again**", "**Find an email** searches your mailbox, and **Pull this in** brings a thread in", "**Pull log** shows every check and what it looked for"],
      },
    ],
    faqs: [
      { q: "Can my colleagues read my Inbox?", a: "No. Owners and admins see which mailbox you connected and can disconnect it, but not your Inbox. Emails that belong to a supplier order are shown with that order." },
      { q: "Does Sawwi change anything in Gmail?", a: "No. It reads, and it sends what you approve. It never deletes, moves or labels email." },
    ],
    related: ["connect-gmail", "purchase-invoices", "supplier-ordering"],
    updated,
  },
  {
    slug: "ask-sawwi",
    nav: "Ask Sawwi",
    title: "Ask Sawwi, the assistant",
    description: "Ask questions about your invoices, orders, settlements and remittances, tell Sawwi what to do, and get the answer as an Excel, CSV or PDF file.",
    intro: "Ask Sawwi is the assistant beside every page. It looks things up in your workspace, prepares work, and asks you to confirm before anything leaves Sawwi.",
    who: "Everyone. People with view access can ask, but not change anything.",
    where: { label: "The speech bubble at the top right" },
    sections: [
      { h2: "What to ask", bullets: ["What needs my attention?", "Which suppliers haven't replied with prices today?", "Draft follow-ups to suppliers missing prices", "Which invoices still need their purchase order confirmed?", "Give me this month's invoices by supplier as Excel"] },
      {
        h2: "What needs your confirmation",
        paras: ["To approve, send to Business Central, confirm an order, send an email or delete something, the assistant shows a card with exactly what will happen. Nothing is done until you choose **Confirm**. A card is valid for 30 minutes. If something changed in the meantime, Sawwi refuses it and you ask again."],
      },
      { h2: "Files", paras: ["Ask for the answer as Excel, CSV or PDF. The file is for you only and can be downloaded for 7 days. For Arabic text, choose Excel or CSV."] },
      { h2: "Check important answers", paras: ["The assistant uses AI, which can make mistakes. Check figures on their own page before you rely on them."] },
    ],
    faqs: [{ q: "It says I've used my allowance.", a: "Plans can have a daily limit for the assistant. Try again later, or see [Plan and billing](plan-and-billing)." }],
    related: ["find-your-way-around", "ask-about-a-result", "reports"],
    updated,
  },
  {
    slug: "dashboard",
    nav: "Dashboard",
    title: "Read the dashboard",
    description: "See match rates, exceptions, invoices, orders, remittances and settlements for any period, and click a figure to see the records behind it.",
    intro: "The dashboard shows your workspace at a glance, for the period you choose at the top.",
    who: "Everyone",
    where: { label: "Dashboard", path: "/dashboard" },
    image: { src: "/help/dashboard.webp", alt: "The dashboard, with figures for reconciliations and each automation" },
    sections: [
      { h2: "Choose a period", paras: ["Choose a ready period, such as 30 days, or enter two dates and choose **Apply**. Days are in UTC."] },
      { h2: "See what is behind a figure", paras: ["Click a tile, a bar or a point. A list opens with the records it was made from."] },
      { h2: "Amounts in several currencies", paras: ["Each part adds up one currency only: the one most of its records are in. A note says when others were left out. For all currencies, use [Reports](reports)."] },
    ],
    related: ["reports", "read-a-report"],
    updated,
  },
  {
    slug: "reports",
    nav: "Reports",
    title: "Download reports",
    description: "Ready reports on reconciliations, purchase invoices, supplier orders, COD remittances and settlements, for any period, as Excel, CSV or PDF.",
    intro: "Reports are ready to share with your manager, auditor or accountant.",
    who: "Everyone",
    where: { label: "Reports", path: "/reports" },
    sections: [
      { h2: "Get a report", steps: ["Choose the period at the top.", "Narrow the report if you like, for example to one supplier or courier.", "Choose **Excel**, **CSV** or **PDF**."] },
      {
        h2: "What there is",
        bullets: ["Reconciliations: every exception, and every run with its match rate", "Purchase invoices: a register, and what you owe by supplier and due date", "Supplier ordering: rounds and orders, and prices by supplier", "COD remittances: a summary by courier, and parcels with a problem", "Marketplace settlements: sales, fees and payouts"],
      },
    ],
    faqs: [{ q: "I need a different report.", a: "Ask [Ask Sawwi](ask-sawwi) for it, and say you want it as Excel." }],
    related: ["dashboard", "ask-sawwi"],
    updated,
  },
];
