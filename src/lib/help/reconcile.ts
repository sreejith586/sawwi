import type { HelpArticle } from "./types";

const updated = "2026-12-30";

export const RECONCILE: HelpArticle[] = [
  {
    slug: "choose-a-template",
    nav: "Templates",
    title: "Choose a reconciliation template",
    description: "Find the right reconciliation for the files you have, and see which files, columns and checks each Sawwi template uses.",
    intro: "A template says which files to compare, how to match them and what to check. Sawwi has templates for marketplaces, webstores, business sales and purchasing.",
    who: "Everyone can look. Owners, admins and editors can start one.",
    where: { label: "Templates", path: "/templates" },
    sections: [
      {
        h2: "Find a template",
        paras: ["The templates that fit your business profile come first. Open one to see:"],
        bullets: ["the files you'll upload, with examples of the reports to use", "the columns Sawwi looks for, and which of them are required", "what Sawwi checks", "what you get at the end"],
      },
      { h2: "Column names don't need to match", paras: ["Export the file as your system makes it. Sawwi finds the right columns and asks you when it isn't sure."] },
      {
        h2: "Your own templates",
        paras: ["When you've changed how a reconciliation works, you can keep it. On the reconciliation, open **Save as a reusable template**, give it a name and choose **Save template**. It appears under **Your templates** for everyone in the workspace."],
      },
    ],
    faqs: [{ q: "Can I see the templates before I sign up?", a: "Yes. They are all in the [public catalogue](/reconciliation-templates)." }],
    related: ["run-a-reconciliation", "schedules"],
    updated,
  },
  {
    slug: "run-a-reconciliation",
    nav: "Run a reconciliation",
    title: "Run a reconciliation",
    description: "Upload or import your files, confirm the columns once, and let Sawwi match them and list every exception with its value.",
    intro: "A reconciliation has three steps: add the files, answer any questions about the columns, and reconcile.",
    who: "Owners, admins and editors",
    where: { label: "Reconciliations", path: "/runs" },
    sections: [
      { h2: "Start", steps: ["Choose **New reconciliation**.", "Open the template you need.", "Choose **Start reconciliation**."] },
      {
        h2: "Add the files",
        paras: ["For each file, drop it on its box or click to browse. You can also open **Import from a connection** under the box, choose the source and the dates, and choose **Import**."],
        bullets: ["CSV, TSV, Excel (.xlsx) and PDF files work, up to 25 MB", "old .xls files don't: save them as .xlsx or .csv first", "scanned PDFs are read too, which takes a few seconds a page"],
      },
      {
        h2: "Check the columns",
        paras: ["Sawwi suggests which column is which. If something is unclear, it asks you in the chat, with buttons to answer. You can also change a column yourself under **Column mapping**.", "Sawwi remembers your answers. The next file with the same layout needs none."],
      },
      { h2: "Reconcile", paras: ["Choose **Reconcile**. Matching takes a few seconds, and the [report](read-a-report) opens below. If you change a file or a column later, reconcile again to update the report."] },
    ],
    faqs: [
      { q: "The Reconcile button doesn't work. Why?", a: "A required file is missing or a question is still open. The line under the title says what is needed." },
      { q: "What are open purchase orders doing there?", a: "Some purchasing templates let you add the open orders you last pulled from your accounting system, so you don't have to export them." },
    ],
    related: ["read-a-report", "connections", "schedules"],
    updated,
  },
  {
    slug: "read-a-report",
    nav: "Read the report",
    title: "Read a reconciliation report",
    description: "What the match rate, value at risk, checks and exceptions in a Sawwi report mean, and how to download them to Excel.",
    intro: "The report shows how much matched, and lists what didn't, starting with the largest amounts.",
    who: "Everyone",
    where: { label: "Reconciliations", path: "/runs" },
    image: { src: "/help/report.webp", alt: "A reconciliation report with its summary, match rate, exceptions and value at risk" },
    sections: [
      {
        h2: "The figures at the top",
        table: {
          head: ["Figure", "What it means"],
          rows: [
            ["Match rate", "The share of rows that found their partner in the other file"],
            ["Exceptions", "Everything the checks found, and how many checks found something"],
            ["Value at risk", "The amounts of the exceptions added up"],
            ["Checks run", "How many of the template's checks ran. Some need a file you didn't add."],
          ],
        },
      },
      { h2: "The summary", paras: ["**Analysis** says in a few sentences what is wrong and what to do first. AI writes it from the totals and the largest exceptions. It doesn't change the results."] },
      {
        h2: "Checks and severity",
        bullets: ["**High**: money is missing or wrong", "**Follow up**: something to look into, often a matter of timing", "**Info**: good to know, for planning", "**Clear**: the check found nothing", "**Not run**: a file is missing, or Sawwi can't check it automatically yet"],
      },
      { h2: "Exceptions", paras: ["Each line has the key it was matched on, the amounts on both sides, the difference and the amount at risk. Filter by check or severity. Choose **Explain** to ask why one was flagged."] },
      {
        h2: "Download it",
        paras: ["**Download full report** gives you one Excel file with everything. The **Excel** button above a table downloads that table. If the screen shows only the first exceptions, the Excel file has them all."],
      },
    ],
    related: ["ask-about-a-result", "run-a-reconciliation", "reports"],
    updated,
  },
  {
    slug: "ask-about-a-result",
    nav: "Ask about a result",
    title: "Ask about a reconciliation result",
    description: "Use the chat on a finished reconciliation to see what to fix first, break down an exception, or draft an email to a marketplace or courier.",
    intro: "When a reconciliation is finished, the chat beside it answers questions about that result.",
    who: "Everyone can read the answers. Owners, admins and editors can ask.",
    where: { label: "A finished reconciliation", path: "/runs" },
    sections: [
      {
        h2: "Ready questions",
        bullets: ["**What should I fix first?** ranks the findings by value and severity", "**Break down** groups a finding, for example by month or by product, with an Excel download", "**Draft email to** writes a message to the marketplace, courier or bank about one finding", "**Explain**, on an exception, says why that line was flagged"],
      },
      { h2: "Your own question", paras: ["Type in the box at the bottom. The answer comes from this result's totals and largest exceptions."] },
      { h2: "Send an email you drafted", paras: ["Read the draft, copy it, and send it from your own mailbox. Sawwi doesn't send these emails."] },
    ],
    related: ["read-a-report", "ask-sawwi"],
    updated,
  },
  {
    slug: "schedules",
    nav: "Schedules",
    title: "Repeat a reconciliation every week or month",
    description: "Set a weekly or monthly reminder for a reconciliation, and start it with the column answers Sawwi saved last time.",
    intro: "A schedule reminds you when a reconciliation is due. You still add the files for the new period and start it.",
    who: "Owners, admins and editors",
    where: { label: "Schedules", path: "/schedules" },
    sections: [
      { h2: "Set a schedule", steps: ["Open the template.", "Under **Remind us**, choose every week or every month, and the day.", "Choose **Schedule**."] },
      { h2: "When it's due", paras: ["It appears on **Home** under **Due now** and on **Schedules**. Owners, admins and editors also get an email if nobody has started it. Start it, add the period's files, and Sawwi uses the columns you confirmed before. Dates are in UTC."] },
      { h2: "Turn the emails off", paras: ["Each person chooses their own. See [Email settings](email-settings)."] },
    ],
    faqs: [{ q: "Can Sawwi run it without me?", a: "Not today. Somebody adds the files and starts it." }, { q: "Is this on every plan?", a: "Schedules are on every plan except Free. See [Pricing](/pricing)." }],
    related: ["run-a-reconciliation", "email-settings"],
    updated,
  },
];
