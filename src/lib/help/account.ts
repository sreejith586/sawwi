import type { HelpArticle } from "./types";

const updated = "2026-12-30";

export const ACCOUNT: HelpArticle[] = [
  {
    slug: "team-and-access",
    nav: "Team and access",
    title: "Invite your team and set their access",
    description: "Add teammates to your Sawwi workspace, choose what each person may do, and remove people who leave.",
    intro: "Everyone has their own account. Owners and admins decide who is in the workspace and what they may do.",
    who: "Owners and admins",
    where: { label: "Settings, Accounts", path: "/settings/accounts" },
    sections: [
      {
        h2: "What each person may do",
        table: {
          head: ["Access", "What they can do"],
          rows: [
            ["Owner", "Everything. The person who created the workspace."],
            ["Admin", "Manage people, connections and the plan, and do all the work"],
            ["Editor", "Add files, run reconciliations, and review, approve and send documents"],
            ["Viewer", "See everything and download it, but change nothing"],
          ],
        },
      },
      {
        h2: "Invite someone",
        steps: ["Open **Settings**, **Accounts**.", "Under **Invite a teammate**, enter their email address and choose their access.", "Send them the sign-up link yourself. Sawwi doesn't email it.", "They sign up with that address and are in your workspace."],
      },
      { h2: "Change or remove someone", paras: ["Choose another access in the list. **Deactivate** keeps the person out until you choose **Reactivate**, and **Remove** takes them off the list. Their work stays. Also check the Connections page and disconnect their Gmail."] },
    ],
    faqs: [{ q: "Why can't I invite anyone else?", a: "Your plan has a limit, and open invitations count. Remove one, or [change your plan](plan-and-billing). The Free plan is for one person." }, { q: "Why can I only look?", a: "You may have Viewer access: ask an owner or admin. Or the workspace is on the Free plan, where only the owner can make changes. Everyone gets their access back when the workspace moves to a paid plan with room for them." }],
    related: ["plan-and-billing", "create-your-workspace"],
    updated,
  },
  {
    slug: "plan-and-billing",
    nav: "Plan and billing",
    title: "Choose, change or cancel your plan",
    description: "How the free trial works, how to pay by card or bank transfer, and how to change or cancel your Sawwi plan.",
    intro: "Plan & billing shows your plan, how much of it you've used, and the other plans. The prices are on the [pricing page](/pricing).",
    who: "Everyone can look. Owners and admins can change the plan.",
    where: { label: "Settings, Plan & billing", path: "/settings/billing" },
    sections: [
      { h2: "The free trial", paras: ["A new workspace starts with a trial. When it ends, the workspace moves to the Free plan and keeps its records. If you choose a plan during the trial, you keep the remaining days, unless only about two are left."] },
      { h2: "The Free plan", paras: ["Free is for one person. The owner can run a few reconciliations and capture a few purchase invoices each month. Schedules, new marketplace settlements, COD remittances and supplier orders need a paid plan, and you can finish the ones you already have.", "Nobody is removed when a workspace moves to Free. The others can open and download everything, but only the owner can make changes."] },
      { h2: "Pay by card", steps: ["Choose **Monthly** or **Yearly**. A year costs ten months.", "Choose the plan.", "Pay through Stripe, by card, Apple Pay, Google Pay or Link."] },
      { h2: "Pay by bank transfer", paras: ["Choose **Pay by bank transfer** on the plan. We email you an invoice, and the plan starts when it's paid. It doesn't renew by itself."] },
      { h2: "Change your plan", paras: ["Choose **Switch to** on another plan. It starts straight away, and the difference for the rest of the period is charged or credited. If you have more people than the new plan allows, remove some first."] },
      { h2: "Cancel", paras: ["Choose **Manage billing** and cancel there. The plan runs until the end of the period you've paid for. Then the workspace moves to the Free plan."] },
      { h2: "If a payment fails", paras: ["Your plan keeps working for 14 days. Update your card under **Manage billing**. After that the workspace is on the Free plan until the renewal is paid."] },
    ],
    faqs: [
      { q: "What happens when I reach a limit?", a: "You can still open everything you have. You can't start more of that kind until the next month, or until you change your plan. Months are counted in UTC." },
      { q: "Is VAT added?", a: "No. You pay the price you see." },
    ],
    related: ["team-and-access", "usage-and-cost"],
    updated,
  },
  {
    slug: "usage-and-cost",
    nav: "Usage and cost",
    title: "See how much AI your workspace uses",
    description: "What the Usage & cost page shows: AI calls, an estimate of what they cost us, and how often a repeated reconciliation needed no help.",
    intro: "This page shows what the AI calls for your workspace were for, and an estimate of their cost at list prices. It isn't a bill.",
    who: "Everyone",
    where: { label: "Settings, Usage & cost", path: "/settings/usage" },
    sections: [
      { h2: "What you see", bullets: ["the calls and their estimated cost, by day, purpose, AI model and reconciliation", "how many repeated reconciliations asked you nothing, because Sawwi remembered the columns", "the prices used for the estimate"] },
      { h2: "Do I pay for this?", paras: ["No. AI use is part of your plan, within its daily limits."] },
    ],
    related: ["plan-and-billing", "how-sawwi-works"],
    updated,
  },
  {
    slug: "email-settings",
    nav: "Email settings",
    title: "Choose which emails you get",
    description: "Turn Sawwi's schedule reminders and ready-to-review emails on or off for yourself.",
    intro: "These settings are your own. Your teammates choose theirs.",
    who: "Everyone",
    where: { label: "Settings, Email", path: "/settings/email" },
    sections: [
      { h2: "What you can turn off", bullets: ["**Schedule reminders**: a scheduled reconciliation is due and nobody has started it. Viewers don't get these.", "**Ready to review**: a teammate finished a reconciliation"] },
      { h2: "What is always sent", paras: ["Password emails are always sent. Owners and admins also get the emails about the trial, the plan and failed payments."] },
    ],
    faqs: [{ q: "I don't get any email.", a: "Look in your spam folder for sawwi@sawwiapp.ai, and check that your settings are on." }],
    related: ["schedules", "sign-in-and-password"],
    updated,
  },
  {
    slug: "sign-in-and-password",
    nav: "Sign-in and password",
    title: "Sign in and reset your password",
    description: "What to do when you've forgotten your Sawwi password or can't sign in.",
    intro: "You sign in with your work email address and your password.",
    who: "Everyone",
    where: { label: "Log in", path: "/login" },
    sections: [
      { h2: "Forgot your password", steps: ["Choose **Forgot your password?** on the sign-in page.", "Enter the email address you sign in with.", "Open the link in the email. It works once, for an hour.", "Choose a new password of at least 10 characters."], note: "A new password signs you out on every device." },
      { h2: "The email doesn't come", paras: ["Check your spam folder and that you used the right address. For your safety, Sawwi doesn't say whether an address has an account, and it sends at most three of these emails an hour."] },
    ],
    related: ["create-your-workspace", "team-and-access"],
    updated,
  },
  {
    slug: "your-data",
    nav: "Your data",
    title: "Download or delete your data",
    description: "How to take your data out of Sawwi, where it is kept, who can see it, and how to have a workspace or an account deleted.",
    intro: "What you put into Sawwi stays yours.",
    who: "Everyone can download. The workspace owner can ask for deletion.",
    sections: [
      { h2: "Download it", bullets: ["Tables, with the **Excel** button above them", "[Reports](reports), for any period", "A reconciliation, with **Download full report**", "Approved entries, as CSV"] },
      { h2: "Where it is kept", paras: ["The database and your files are in Frankfurt, Germany. Each workspace is kept apart from the others. The [privacy policy](/privacy) says who processes data for us and what AI receives."] },
      { h2: "Have it deleted", paras: ["Download what you need first, because we can't bring it back. Then [write to us](/contact) from the workspace owner's email address. We delete the workspace within 30 days."] },
    ],
    related: ["reports", "plan-and-billing"],
    updated,
  },
  {
    slug: "common-problems",
    nav: "Common problems",
    title: "Solve common problems",
    description: "Quick answers when a file won't upload, columns are wrong, nothing matches, an entry can't be sent, or a button is missing.",
    intro: "Look here first when something doesn't work.",
    who: "Everyone",
    sections: [
      {
        h2: "Files",
        table: {
          head: ["What you see", "What to do"],
          rows: [
            ["The file is refused", "Use CSV, Excel (.xlsx) or PDF, up to 25 MB, or 10 MB for an invoice. Save old .xls files as .xlsx."],
            ["A column is wrong", "Change it under **Column mapping** on the reconciliation and reconcile again."],
            ["A scanned page was read wrongly", "Use the original PDF or a CSV or Excel export if you can. They're read exactly."],
          ],
        },
      },
      {
        h2: "Results",
        table: {
          head: ["What you see", "What to do"],
          rows: [
            ["Almost nothing matches", "The two files may use different order numbers, or cover different periods. Compare a few rows, then check which column is used as the key."],
            ["Many exceptions at the end of the month", "Payments often arrive in the next period. Take a settlement file that covers a few more days."],
            ["A check says Not run", "It needs a file you didn't add, or Sawwi can't check it automatically yet."],
          ],
        },
      },
      {
        h2: "Buttons and sending",
        table: {
          head: ["What you see", "What to do"],
          rows: [
            ["I can't change anything", "You may have view access. Ask an owner or admin. See [Team and access](team-and-access)."],
            ["Approve doesn't work", "Look at **To fix before approving** on that page."],
            ["Business Central refuses an entry", "Read the reason beside it. Often a [permission set](connect-business-central) is missing or an account doesn't exist."],
            ["The wrong company or test data is used", "Check whether the workspace is in Sandbox or Production, under [Connections](connections)."],
          ],
        },
      },
      { h2: "Still stuck?", paras: ["[Write to us](/contact). Say which page you were on, what you did and what you saw. Leave out customer details and passwords."] },
    ],
    related: ["run-a-reconciliation", "connections", "automation-basics"],
    updated,
  },
];
