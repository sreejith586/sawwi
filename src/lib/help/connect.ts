import type { HelpArticle } from "./types";

const updated = "2026-12-30";
const where = { label: "Settings, Connections", path: "/settings/connections" };
const who = "Owners and admins";

export const CONNECT: HelpArticle[] = [
  {
    slug: "connections",
    nav: "Connections",
    title: "Connect your systems",
    description: "Which systems Sawwi connects to, what it reads and writes, how your keys are kept, and how Sandbox and Production work.",
    intro: "A connection lets Sawwi read data from your store or accounting system, so that you don't have to export files.",
    who,
    where,
    sections: [
      {
        h2: "What you can connect",
        table: {
          head: ["System", "What Sawwi does with it"],
          rows: [
            ["[Shopify](connect-shopify)", "Reads orders"],
            ["[Magento 2](connect-magento)", "Reads orders, invoices, refunds, shipments, stock and prices"],
            ["[Business Central](connect-business-central)", "Reads sales, purchases and items. Writes unposted entries that you approve."],
            ["[QuickBooks Online, Xero and NetSuite](connect-quickbooks-xero-netsuite)", "Reads invoices, credit notes, bills and purchase orders"],
            ["[Gmail](connect-gmail)", "Reads work email and sends what you approve. Each person connects their own."],
          ],
        },
        note: "There is no connection for Amazon, Noon, couriers, payment providers or banks. Download their reports and upload them.",
      },
      { h2: "Use a connection", paras: ["On a reconciliation, open **Import from a connection** under a file. The **Import history** on the Connections page shows every import."] },
      { h2: "Sandbox and Production", paras: ["Each connection is marked as one or the other. The workspace uses only the kind that is switched on, so a test never reaches your real systems. Owners and admins switch at the top of the Connections page."] },
      { h2: "Your keys", paras: ["Sawwi tests a connection by reading, then stores the keys encrypted. It never shows them again. **Remove** deletes them. Files you've already imported stay."] },
    ],
    faqs: [{ q: "A connection says Needs attention.", a: "Its key or sign-in no longer works, for example because it has expired. Connect again with a new one." }],
    related: ["run-a-reconciliation", "connect-business-central", "connect-shopify"],
    updated,
  },
  {
    slug: "connect-shopify",
    nav: "Shopify",
    title: "Connect Shopify",
    description: "Create an access token in Shopify and connect your store to Sawwi, so that orders come in for reconciliations without exports.",
    intro: "Sawwi reads your orders, with their status, payment method, totals and refunds. It can't change anything in your store.",
    who: "Owners and admins, with access to Shopify's admin",
    where,
    sections: [
      {
        h2: "In Shopify",
        steps: ["Open **Settings**, **Apps**, **Develop apps** and create an app.", "Give it the read_orders permission. For orders older than 60 days, add read_all_orders.", "Install the app and copy the Admin API access token. It starts with shpat_."],
      },
      { h2: "In Sawwi", steps: ["Open **Settings**, **Connections** and choose Shopify.", "Enter your store address, such as your-store.myshopify.com, and paste the token.", "Choose **Test and connect**."] },
    ],
    related: ["connections", "run-a-reconciliation"],
    updated,
  },
  {
    slug: "connect-magento",
    nav: "Magento 2",
    title: "Connect Magento 2 or Adobe Commerce",
    description: "Create an integration in the Magento admin with the right permissions and connect your store to Sawwi, read-only.",
    intro: "Sawwi reads orders, invoices, refunds, shipments, stock and prices. It can't change anything in your store.",
    who: "Owners and admins, with access to the Magento admin",
    where,
    sections: [
      {
        h2: "In Magento",
        steps: [
          "Open **System**, **Extensions**, **Integrations** and choose **Add New Integration**.",
          "Under **API**, tick Orders, Invoices, Credit Memos and Shipments under Sales, Operations, and Settings under Stores.",
          "For stock and prices, also tick Products under Catalog, Inventory, and Sources under Stores, Inventory.",
          "Save, choose **Activate**, and copy the access token.",
        ],
        note: "On Magento 2.4.4 or later, also open Stores, Configuration, Services, OAuth and set \"Allow OAuth Access Tokens to be used as standalone Bearer tokens\" to Yes.",
      },
      { h2: "In Sawwi", steps: ["Open **Settings**, **Connections** and choose Magento 2.", "Enter your store's address and paste the token.", "Choose **Test and connect**."] },
    ],
    related: ["connections", "run-a-reconciliation"],
    updated,
  },
  {
    slug: "connect-business-central",
    nav: "Business Central",
    title: "Connect Business Central",
    description: "Register an app in Microsoft Entra, give it the right permission sets in Business Central, and connect the company to Sawwi.",
    intro: "Sawwi reads sales, purchases and items from Business Central online. With the right permissions it also adds the entries you approve, unposted.",
    who: "Owners and admins, usually with your IT team or Business Central partner",
    where,
    sections: [
      {
        h2: "In Microsoft Entra",
        steps: ["Register an app, and give it access to the Business Central API (API.ReadWrite.All).", "Under **Certificates & secrets**, create a client secret and copy its value.", "Note the tenant ID and the application (client) ID."],
      },
      {
        h2: "In Business Central",
        paras: ["Open **Microsoft Entra Applications**, add the app and enable it. Give it the permission sets for what you'll use:"],
        table: {
          head: ["What you want to do", "Permission set"],
          rows: [
            ["Read data for reconciliations and matching", "D365 READ"],
            ["Send purchase invoices and create purchase orders", "D365 PURCH DOC, EDIT as well"],
            ["Add settlement journals and COD entries", "D365 JOURNALS, EDIT as well"],
          ],
        },
      },
      { h2: "In Sawwi", steps: ["Open **Settings**, **Connections** and choose Business Central.", "Enter the tenant ID, the environment name (such as Production or Sandbox), the client ID and the client secret.", "Enter the company name if you have more than one.", "Choose **Test and connect**."] },
    ],
    faqs: [
      { q: "Sawwi says the connection can only read.", a: "The app has no permission to write what you're sending. Add the permission set from the table and try again." },
      { q: "Can I connect several companies?", a: "Yes. Add one connection for each. How many you can have depends on your [plan](/pricing)." },
    ],
    related: ["automation-basics", "purchase-invoices", "connections"],
    updated,
  },
  {
    slug: "connect-quickbooks-xero-netsuite",
    nav: "QuickBooks, Xero and NetSuite",
    title: "Connect QuickBooks Online, Xero or NetSuite",
    description: "Connect your accounting system to Sawwi to import invoices, credit notes, bills and purchase orders into reconciliations, read-only.",
    intro: "Sawwi reads from these three systems and never writes to them.",
    who,
    where,
    sections: [
      { h2: "QuickBooks Online and Xero", steps: ["Open **Settings**, **Connections** and choose the system.", "You go to its own sign-in page. Sign in there and allow access.", "You come back to Sawwi, connected."] },
      {
        h2: "NetSuite",
        steps: [
          "In NetSuite, open Setup, Company, Company Information and note the Account ID.",
          "Open Setup, Integration, Manage Integrations and create one with Token-Based Authentication. Copy the consumer key and secret: they are shown once.",
          "Open Setup, Users/Roles, Access Tokens and create a token for that integration. Its role needs Log in using Access Tokens, REST Web Services and SuiteAnalytics Workbook.",
          "In Sawwi, choose NetSuite, enter the five values and choose **Test and connect**.",
        ],
      },
    ],
    faqs: [{ q: "Can the automations write to these systems?", a: "Not today. Download the approved entries as CSV and import them." }],
    related: ["connections", "three-way-match"],
    updated,
  },
  {
    slug: "connect-gmail",
    nav: "Gmail",
    title: "Connect your Gmail",
    description: "Connect your own Gmail to Sawwi to receive supplier, courier and marketplace email in your Inbox and send the emails you approve.",
    intro: "Each person connects their own mailbox. Sawwi uses it for the [Inbox](inbox) and for [Supplier ordering](supplier-ordering).",
    who: "Owners, admins and editors, each for themselves",
    where,
    sections: [
      { h2: "Connect", steps: ["Open **Settings**, **Connections** and choose **Connect your Gmail**.", "Sign in with Google and allow Sawwi to read and to send email.", "You come back to Sawwi, and the first email comes in."] },
      { h2: "What Sawwi may do", paras: ["It reads the email that fits the Inbox rules and sends what you approve. It never deletes, moves or labels email. The [privacy policy](/privacy#mailboxes) has the details."] },
      { h2: "Disconnect", paras: ["Choose **Disconnect** on the same page. Sawwi deletes your sign-in and stops checking your mail. Drafts stay. An owner or admin can also disconnect a colleague who has left."] },
    ],
    faqs: [
      { q: "Can I connect Outlook?", a: "Not yet. Gmail and Google Workspace mailboxes only." },
      { q: "Google doesn't let me connect.", a: "Your company's Google administrator may have to allow Sawwi first. If that isn't it, [write to us](/contact) with the message you see." },
    ],
    related: ["inbox", "supplier-ordering"],
    updated,
  },
  {
    slug: "api-keys",
    nav: "Developers and API keys",
    title: "Create an API key for your own systems",
    description: "Let your ERP, dashboard, Excel or a script read your Sawwi results and finance records with a read-only API key.",
    intro: "The Sawwi API gives your own systems your reconciliation results, exceptions, purchase invoices, settlements, COD remittances and supplier orders. It only reads.",
    who: "Owners and admins, on the Growth and Enterprise plans and in the free trial",
    where: { label: "Settings, Developers", path: "/settings/developers" },
    sections: [
      { h2: "Create a key", steps: ["Open **Settings**, **Developers**.", "Enter a name, such as the system that will use the key.", "Choose what it can read, and when it stops working.", "Choose **Create key**, then **Copy**. Sawwi shows the key only once.", "Give the key to your developer through a safe channel, with the address of the [documentation](/developers)."] },
      { h2: "Stop a key", paras: ["Choose **Delete** next to the key, then **Delete key**. It stops at once. If you lose a key, delete it and create another."] },
      { h2: "Check who uses what", paras: ["The list shows what each key can read, who made it and when it was last used. A key belongs to the workspace and keeps working when the person who made it leaves."], note: "Anyone with the key can read those records. Treat it like a password." },
    ],
    faqs: [
      { q: "Can the API change anything in Sawwi?", a: "No. It can't add, change, approve, send or delete anything." },
      { q: "Does it give out our files or emails?", a: "No. Uploaded files, emails, teammates and the sign-in details of your connections stay in Sawwi." },
      { q: "What happens to our keys if we change to a plan without the API?", a: "They stop working, but stay in the list. They work again when you're back on a plan that includes it." },
    ],
    related: ["connections", "plan-and-billing"],
    updated: "2026-12-30",
  },
];
