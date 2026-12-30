// The text of /privacy and /terms (D-129). Both describe what Sawwi really does: when a feature starts to
// collect something new, or an outside service is added, change the text here and LEGAL_UPDATED with it.
import { COMPANY } from "@/lib/company";
import { GRACE_DAYS } from "@/lib/saas/plans";

export const LEGAL_UPDATED = "2026-12-30";

export type LegalSection = { id: string; h2: string; paras?: string[]; bullets?: string[]; table?: { head: string[]; rows: string[][] } };
export type LegalDoc = { path: string; title: string; description: string; intro: string; sections: LegalSection[] };

const COMPANY_DETAILS = `${COMPANY.legalName} is a free zone company in the United Arab Emirates. Trade licence: ${COMPANY.licence}, issued by ${COMPANY.licenceAuthority}. Address: ${COMPANY.address}. Email: ${COMPANY.email}.`;

/** Names only the analytics tools that are switched on in this build. */
export function privacyDoc(tools: { ga: boolean; clarity: boolean }): LegalDoc {
  return {
    path: "/privacy",
    title: "Privacy policy",
    description: "What personal data Sawwi collects from visitors, users and suppliers, why we use it, which companies process it for us, and how to ask for it or delete it.",
    intro: `Sawwi is run by ${COMPANY.legalName} ("we", "us"). This policy says what personal data we handle, why, and what you can ask us to do with it.`,
    sections: [
      {
        id: "who",
        h2: "Who is responsible",
        paras: [
          COMPANY_DETAILS,
          "We decide how personal data is used for our website, user accounts, billing and support.",
          "Companies that use Sawwi put their own records into it, such as orders, invoices, bank statements and supplier emails. That company decides what goes in and who sees it, and we handle it on the company's instructions. If your question is about those records, ask that company first. If you ask us, we will pass the question on.",
        ],
      },
      {
        id: "collect",
        h2: "What we collect",
        table: {
          head: ["Who you are", "What we hold"],
          rows: [
            ["You visit our website", `Which pages you read, the site you came from, your type of device and browser, and your approximate location.${tools.clarity ? " We also record how visits go, such as clicks and scrolling." : ""}`],
            ["You use the contact form", "Your name, email address, company and message, which reach us by email. We don't store them in Sawwi."],
            ["You have an account", "Your name, work email address, company, role and password, which is stored only in a scrambled form, and a record of what you do, such as reconciliations you run and entries you approve."],
            ["You use the chat", "Your questions, the answers, and the files it makes for you. Those files are kept for 7 days."],
            ["You pay for a plan", "Billing name, plan and payment status. Stripe takes your card details. We never receive the full card number."],
            ["You are in a customer's records", "What the files, emails and connected systems contain, such as a buyer's order number and amount, or a supplier's name, contact details, tax number and prices."],
          ],
        },
      },
      {
        id: "mailboxes",
        h2: "Connected Gmail",
        paras: ["You can connect your own Gmail account, so that work email reaches your Inbox in Sawwi and you can reply to suppliers from there."],
        bullets: [
          "Sawwi searches your mailbox by rules for work email, such as messages from your suppliers, couriers, marketplaces and payment providers. It brings in what the rules find, and what you choose to bring in yourself.",
          "We keep the messages that come in, with their text. Files you or the rules send on to an automation are kept with it.",
          "Only you see your Inbox. Owners and admins of your workspace see which mailbox you connected and can disconnect it. An email that belongs to a supplier order, and records made from an email, can be seen by your colleagues.",
          "Sawwi sends an email from your account only after you approve it. It never deletes, moves or labels your mail.",
          "The access key is stored encrypted, and is deleted when you disconnect.",
          "We use mailbox data only for the features described here. We don't sell it, use it for advertising, or use it to train AI models. Our staff don't read it unless you ask us to look at a message, or we have to for security or by law.",
          "Sawwi's use and transfer of information received from Google APIs to any other app will adhere to the Google API Services User Data Policy, including the Limited Use requirements.",
        ],
      },
      {
        id: "why",
        h2: "Why we use it",
        bullets: [
          "To provide Sawwi: accounts, reconciliations, automations, connections, reminders and notices.",
          "To answer your questions and give support.",
          "To take payment and keep the accounts the law asks for.",
          "To keep Sawwi secure and find faults.",
          "To see which pages and features are used, so that we can improve them.",
        ],
      },
      {
        id: "basis",
        h2: "Our legal grounds",
        paras: ["We use personal data because we need it for our contract with you or your company, because the law requires it, or because you agreed. Where we rely on your agreement, you can withdraw it at any time."],
      },
      {
        id: "ai",
        h2: "Artificial intelligence",
        paras: ["Some features use Claude, an AI model made by Anthropic. We send it what the feature needs:"],
        bullets: [
          "to match the columns of a file: the column headers and a few sample values, never the whole file",
          "to explain a reconciliation or draft an email about it: its totals and largest exceptions, and the rows behind one exception when you ask about it",
          "to read a purchase invoice that our rules can't read: the invoice PDF",
          "to answer in the chat: your question and the records it looks up",
          "to draft an email to a supplier or read prices from a reply: the emails and the figures of that order",
          "to decide whether an email is about work: its sender, subject, first words and file names",
        ],
      },
      {
        id: "ai-limits",
        h2: "What AI doesn't do",
        paras: ["Under Anthropic's commercial terms, it may not train its models on this data. AI doesn't match your records, approve entries or choose suppliers. Rules do the matching, and people approve."],
      },
      {
        id: "share",
        h2: "Who processes data for us",
        paras: ["We don't sell personal data. These companies process it for us:"],
        table: {
          head: ["Company", "What for", "Where"],
          rows: [
            ["Vercel", "Running the app, storing uploaded files, and counting page views without cookies", "Germany (Frankfurt), and other countries for delivering pages"],
            ["Neon", "Database", "Germany (Frankfurt)"],
            ["Resend", "Sending Sawwi's own emails, such as reminders, password resets and contact form messages", "United States and other countries"],
            ["Anthropic", "AI features", "United States and other countries"],
            ["Stripe", "Card payments", "United States and other countries"],
            ...(tools.ga ? [["Google Analytics", "Website and usage statistics", "United States and other countries"]] : []),
            ...(tools.clarity ? [["Microsoft Clarity", "Recordings and click maps of visits. Text inside the app is hidden. Microsoft may also use this data for its own purposes, as its privacy statement explains", "United States and other countries"]] : []),
          ],
        },
      },
      {
        id: "others",
        h2: "Who else sees it",
        bullets: [
          "People in your workspace see each other's work according to their roles.",
          "If you connect a store, an accounting system or Gmail, data moves between Sawwi and that service.",
          "When you send a supplier a price request or an order, the supplier sees what is in it.",
          "We give data to authorities when the law requires it, and to a buyer of our business if we sell it.",
        ],
      },
      { id: "abroad", h2: "Data outside the UAE", paras: ["As the table shows, data is stored and processed outside the United Arab Emirates."] },
      {
        id: "keep",
        h2: "How long we keep it",
        bullets: [
          "Account and company records: for as long as the company has a workspace. If a trial or plan ends, the workspace moves to the Free plan and its records are kept.",
          `To delete a workspace or an account, write to ${COMPANY.email} from its owner's email address. We delete the records, the uploaded files and the sign-ins within 30 days.`,
          "Contact form messages: until we have dealt with your question, and no longer than 12 months.",
          "Payment records: for as long as UAE tax law requires.",
        ],
      },
      {
        id: "security",
        h2: "How we protect it",
        paras: ["Every workspace's records are kept apart, and people can do only what their role allows. Internet connections are encrypted, and the keys to your connected systems are stored encrypted. No system is perfectly safe. If a breach puts your data at risk, we will tell the companies and the authorities concerned, as the law requires."],
      },
      {
        id: "rights",
        h2: "What you can ask for",
        paras: ["You can ask us to:"],
        bullets: ["tell you what personal data we hold about you, and give you a copy", "correct it or delete it", "stop or limit how we use it", "pass it to you or to another company in a common file format", "have a person look at a decision that was made only by a computer"],
      },
      {
        id: "ask",
        h2: "How to ask",
        paras: [
          `Write to ${COMPANY.email} or use our contact form. We may need to check who you are. We answer within 30 days. If the law requires us to keep something, we will say so.`,
          "If you're not happy with our answer, you can complain to the data protection authority in the UAE, or in your own country if its law gives you that right.",
        ],
      },
      {
        id: "cookies",
        h2: "Cookies",
        paras: [
          "Sawwi sets the cookies it needs to keep you signed in and to remember your settings.",
          ...(tools.ga || tools.clarity
            ? [`${[tools.ga && "Google Analytics", tools.clarity && "Microsoft Clarity"].filter(Boolean).join(" and ")} set cookies only if you accept them in the banner. If you decline, they still measure visits, without cookies. You can change your choice with "Cookie settings" at the bottom of our public pages.`]
            : []),
        ],
      },
      { id: "children", h2: "Children", paras: ["Sawwi is for people at work. It isn't meant for anyone under 18."] },
      { id: "changes", h2: "Changes to this policy", paras: ["We will change this page when Sawwi or the law changes. The date at the top shows the latest version. We will tell workspace owners about important changes before they start."] },
    ],
  };
}

export const TERMS: LegalDoc = {
  path: "/terms",
  title: "Terms of service",
  description: "The agreement between your company and Hypermax Solutions FZE for using Sawwi: trial, plans, payment, cancelling, your data, AI features and liability.",
  intro: `These terms are the agreement between ${COMPANY.legalName} ("we", "us") and the company that uses Sawwi ("you").`,
  sections: [
    {
      id: "agreement",
      h2: "Who this agreement is between",
      paras: [COMPANY_DETAILS, "Sawwi is for businesses. The person who opens a workspace confirms that they may accept these terms for their company. If we have signed a separate agreement with you, that agreement comes first where the two differ."],
    },
    {
      id: "accounts",
      h2: "Your workspace",
      bullets: [
        "Each person has their own account, and it may not be shared.",
        "Your owners and admins decide who gets in and what each person may do. Keep this up to date, and remove people who leave.",
        "You are responsible for what people do in your workspace. Tell us at once if you think someone else got in.",
      ],
    },
    {
      id: "trial",
      h2: "Free trial and Free plan",
      paras: ["A new workspace starts with a free trial, without a card. Our pricing page says how long it lasts. After that the workspace moves to the Free plan, unless you choose a paid one. Your records are kept, and the Free plan's limits apply. The Free plan is for one person: only the workspace's owner can make changes, and anyone else in it can look."],
    },
    {
      id: "plans",
      h2: "Plans and prices",
      bullets: [
        "Our pricing page lists the plans, their limits and the prices. Prices are in UAE dirhams. We don't add VAT. If the law requires us to charge it later, we will tell you before your next payment.",
        "You pay in advance, by the month or by the year, by card through Stripe. You can also ask for an invoice and pay by bank transfer.",
        "If you choose a plan during the trial, the first payment is taken when the trial ends, unless only about two days of it are left. In that case you pay straight away.",
        "We may change our prices. A running plan keeps its price until we have told you about the new one at least 30 days before a renewal.",
      ],
    },
    {
      id: "renewal",
      h2: "Renewing, changing and cancelling",
      bullets: [
        "Plans paid by card renew by themselves at the end of each month or year, until you cancel.",
        "You can move to another plan at any time. The difference for the rest of the period is charged or credited.",
        "You can cancel on the Plan & billing page. The plan then runs until the end of the period you've paid for. A plan paid by bank transfer doesn't renew by itself.",
        `If a renewal isn't paid, the plan keeps working for ${GRACE_DAYS} days. After that the workspace moves to the Free plan until it is paid.`,
        "We don't refund the unused part of a period, unless these terms say so, the law requires it, or we end the agreement without a fault on your side.",
      ],
    },
    {
      id: "data",
      h2: "Your data",
      bullets: [
        "What you put into Sawwi stays yours. You allow us to store and use it so that we can provide the service.",
        "Make sure that you may share it with us, including the details of your customers, colleagues and suppliers.",
        "We handle personal data in your records on your instructions, as our privacy policy describes.",
        "You can download your reports and approved entries while your workspace is open. Do this before you ask us to delete it, because we can't bring it back.",
      ],
    },
    {
      id: "accounting",
      h2: "Your books stay your responsibility",
      bullets: [
        "Sawwi helps you check and prepare accounting entries. It isn't an accountant, an auditor or a tax adviser.",
        "Check results, drafts and entries before you rely on them, approve them or post them in your accounting system.",
        "What we find depends on the files and systems you give us. A report with no exceptions doesn't prove that nothing is wrong.",
      ],
    },
    { id: "ai", h2: "AI features", bullets: ["AI can make mistakes. Don't rely on figures, summaries or drafts from AI without checking them.", "Daily limits apply to AI features. Your plan can have its own."] },
    {
      id: "suppliers",
      h2: "Orders to suppliers",
      paras: ["Every order is a contract between you and your supplier. We aren't a party to it, and we don't check, recommend or guarantee any supplier, product or price."],
    },
    {
      id: "use",
      h2: "Fair use",
      paras: ["You may not:"],
      bullets: ["break the law with Sawwi", "try to see another company's data, or test our security without our written permission", "send harmful files, spam or false documents", "copy Sawwi, resell it, or use it to build a competing product", "get around the limits of your plan"],
    },
    {
      id: "services",
      h2: "Other services",
      paras: ["Sawwi can connect to services such as Shopify, Magento, Business Central, QuickBooks Online, Xero, NetSuite and Gmail. Their own terms apply, and we aren't responsible when they change or stop working. You can disconnect them at any time."],
    },
    {
      id: "availability",
      h2: "Availability and changes",
      paras: ["We work to keep Sawwi running, but we don't promise that it is always available or free of faults. We improve it all the time, so features can change. If we remove something important from a plan you've paid for, you may cancel and we will refund the unused part."],
    },
    { id: "ownership", h2: "Who owns Sawwi", paras: ["Sawwi, its name, design and software belong to us or our licensors. While your workspace is open, you may use it for your own business. If you send us an idea, we may use it without paying for it."] },
    {
      id: "confidential",
      h2: "Confidentiality",
      paras: ["We each keep the other's confidential information secret, use it only for this agreement, and share it only with people who need it and must also keep it secret. This doesn't cover information that is public, or that the law requires someone to hand over."],
    },
    {
      id: "ending",
      h2: "Pausing and ending",
      bullets: [
        "You can stop at any time by cancelling your plan.",
        "We may pause a workspace that breaks these terms or puts others at risk. Where we can, we tell you first and give you time to put it right.",
        "We may end the agreement with 30 days' written notice, or at once if you seriously break these terms.",
        "After the end, your records are kept until you ask us to delete them, as our privacy policy describes.",
      ],
    },
    {
      id: "liability",
      h2: "Liability",
      paras: ["As far as the law allows:"],
      bullets: [
        "neither of us is liable to the other for lost profit, lost business or other indirect loss",
        "our total liability in any 12 months is limited to the fees you paid us in those 12 months",
        "neither of us is liable for delays caused by events outside our control",
        "nothing here limits liability for fraud, gross mistake, death or injury, or anything else that can't be limited by law, and nothing here limits your duty to pay fees",
      ],
    },
    { id: "law", h2: "Law and disputes", paras: ["The laws of the United Arab Emirates apply. We will first try to settle any dispute by talking. If that doesn't work within 30 days, the courts of the United Arab Emirates in the Emirate of Sharjah decide."] },
    { id: "changes", h2: "Changes to these terms", paras: ["We may change these terms. We will tell workspace owners about important changes at least 30 days before they start. If you don't agree, you can cancel before then. If you keep using Sawwi after that, the new terms apply."] },
    { id: "contact", h2: "Contact and complaints", paras: [`Write to ${COMPANY.email} or use our contact form.`] },
  ],
};

/** For checks: every sentence of a document. */
export const legalText = (d: LegalDoc) => [d.intro, ...d.sections.flatMap((s) => [s.h2, ...(s.paras ?? []), ...(s.bullets ?? []), ...(s.table?.rows.flat() ?? [])])];
