import type { HelpArticle } from "./types";

const updated = "2026-12-30";

export const START: HelpArticle[] = [
  {
    slug: "how-sawwi-works",
    nav: "How Sawwi works",
    title: "How Sawwi works",
    description: "What Sawwi does for finance teams at e-commerce sellers: reconciliations that find missing money, and automations that turn documents into accounting entries.",
    intro: "Sawwi does two jobs. It compares your files to find money that is missing or wrong, and it turns documents into accounting entries for you to approve.",
    who: "Everyone",
    sections: [
      {
        h2: "Reconcile: find what doesn't match",
        paras: [
          "A reconciliation compares two or more files, such as your sales invoices and a marketplace's settlement. Sawwi matches the rows and lists every exception with its value.",
          "You start from a [template](choose-a-template) that knows which files to compare and what to check. See [Run a reconciliation](run-a-reconciliation).",
        ],
      },
      {
        h2: "Automate: turn documents into entries",
        paras: ["An automation reads a document, drafts the entry and waits for a person to approve it. There are five:"],
        bullets: [
          "[Purchase invoices](purchase-invoices): supplier invoices become draft purchase invoices",
          "[Three-way match](three-way-match): invoices are checked against orders and receipts",
          "[Supplier ordering](supplier-ordering): shortages become price requests and purchase orders",
          "[Marketplace settlements](marketplace-settlements): settlement reports become journals",
          "[COD remittances](cod-remittances): courier reports become customer payments",
        ],
      },
      {
        h2: "What AI does",
        paras: ["Rules match your records and decide what is an exception. AI helps with the words and the unclear parts: it suggests which column is which, summarises a report, reads invoices the rules can't read, drafts emails and answers questions. A person approves every entry, email and order."],
      },
      {
        h2: "Try it without signing up",
        paras: ["Choose **Try the live demo** on Sawwi's home page. You get a store with invented data. It's shared, takes no uploads, sends no real email and is cleared every day at midnight UTC."],
      },
    ],
    related: ["create-your-workspace", "run-a-reconciliation", "automation-basics"],
    updated,
  },
  {
    slug: "create-your-workspace",
    nav: "Create your workspace",
    title: "Create your workspace",
    description: "Sign up for Sawwi, answer a few questions about how you sell, and get the reconciliations that fit your business.",
    intro: "A workspace holds your company's reconciliations, documents, connections and team. Setting it up takes about two minutes.",
    who: "Anyone with a work email address",
    where: { label: "Sign up", path: "/signup" },
    sections: [
      {
        h2: "Sign up",
        steps: ["Open the [sign-up page](/signup).", "Enter your name, work email, company and a password of at least 10 characters.", "Choose **Create account**."],
        note: "If a teammate invited you, sign up with the email address they used. You join their workspace, and don't need to enter a company.",
      },
      {
        h2: "Tell Sawwi how you sell",
        paras: ["A few questions with ready answers follow: your role, the countries you sell in, where you keep your books, your marketplaces, your webstore and your business customers. Sawwi uses the answers to show the reconciliations that fit you and to set currencies and VAT rates."],
      },
      {
        h2: "Change your answers later",
        paras: ["Owners and admins can change them under **Settings**, **General**, **Business profile**."],
      },
    ],
    faqs: [
      { q: "Do I need a card?", a: "No. A new workspace starts with a free trial, without a card. See [Plan and billing](plan-and-billing)." },
      { q: "Can I set up before my team joins?", a: "Yes. Invite them when you're ready. See [Team and access](team-and-access)." },
    ],
    related: ["find-your-way-around", "run-a-reconciliation", "team-and-access"],
    updated,
  },
  {
    slug: "find-your-way-around",
    nav: "Find your way around",
    title: "Find your way around Sawwi",
    description: "The menu, Home, the Ask Sawwi panel, the Sandbox and Production switch, and the light and dark themes.",
    intro: "The menu on the left has three parts: Workspace, Reconcile and Automate. On a phone, open it with the menu button at the top.",
    who: "Everyone",
    where: { label: "Home", path: "/home" },
    sections: [
      {
        h2: "The menu",
        table: {
          head: ["Part", "What is in it"],
          rows: [
            ["Workspace", "Home, [Inbox](inbox), [Dashboard](dashboard) and [Reports](reports)"],
            ["Reconcile", "Reconciliations, [Templates](choose-a-template) and [Schedules](schedules)"],
            ["Automate", "An overview, and one page for each [automation](automation-basics)"],
          ],
        },
        paras: ["Your name at the bottom opens **Settings**, **Accounts**, **Plan & billing**, the theme and **Sign out**. Press Ctrl+B, or ⌘B on a Mac, to make the menu narrower."],
      },
      { h2: "Home", paras: ["Home shows what needs you today: scheduled reconciliations that are due, your latest reconciliations, and new email in your Inbox."] },
      { h2: "Ask Sawwi", paras: ["The speech bubble at the top right opens the assistant. Ask it a question or tell it what to do. See [Ask Sawwi](ask-sawwi)."] },
      {
        h2: "Sandbox and Production",
        paras: ["A label at the top shows which systems your workspace uses. In **Sandbox**, imports and entries go only to your test systems. In **Production**, they go to your real ones. Owners and admins switch this under **Settings**, **Connections**."],
      },
      { h2: "Tables", paras: ["Most tables can be sorted, filtered and downloaded with the **Excel** button above them."] },
    ],
    related: ["how-sawwi-works", "ask-sawwi", "connections"],
    updated,
  },
];
