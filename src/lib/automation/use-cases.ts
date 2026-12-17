// Automation use cases for GCC e-commerce sellers (D-60): the one that's live, and the backlog
// ranked by value = documents a month × minutes saved per document × cost of a mistake.
// Ranking changes go through review, like any decision.

export type UseCase = {
  id: string;
  title: string;
  /** Document in → entry out. */
  flow: string;
  summary: string;
  /** Why it ranks where it does. */
  value: string;
  status: "live" | "coming_soon";
  href?: string;
};

export const USE_CASES: UseCase[] = [
  {
    id: "purchase-invoices",
    title: "Purchase invoices",
    flow: "Supplier invoice PDF → draft purchase invoice",
    summary: "Upload supplier invoices, including scans. Sawwi reads each one into a draft you review and approve, then download it as CSV or push it to Business Central unposted.",
    value: "Every seller buys stock. Typing invoices line by line is slow, and a wrong VAT amount or a double-entered invoice is costly.",
    status: "live",
    href: "/automation/purchase-invoices",
  },
  {
    id: "three-way-match",
    title: "Three-way match",
    flow: "Purchase order + goods receipt (GRN) + supplier invoice → matched, or flagged",
    summary: "Every supplier invoice Sawwi reads, matched line by line to the vendor's open purchase orders and goods receipts in Business Central. Lines on no order, billed above what was received, or at a different price are flagged before you pay.",
    value: "Paying for goods never ordered or never received, or at the wrong price, is the costliest purchasing mistake.",
    status: "live",
    href: "/automation/three-way-match",
  },
  {
    id: "supplier-ordering",
    title: "Supplier ordering",
    flow: "Sleeping orders + open POs + supplier invoices → what to order, item by item",
    summary: "Upload the day's sleeping orders. Sawwi takes off what's in stock, invoiced by suppliers and on open purchase orders in Business Central, and shows what's left to order per item and location, with an Excel download. Price requests, supplier choice and orders come next.",
    value: "A daily job done in linked spreadsheets, where checking what's already on the way by hand is the slow and risky part.",
    status: "live",
    href: "/automation/supplier-ordering",
  },
  {
    id: "marketplace-settlements",
    title: "Marketplace settlements",
    flow: "Amazon, Noon, Namshi, Trendyol settlement → journal entry",
    summary: "Upload settlement reports and get one balanced journal per settlement: sales, refunds, fees, VAT on fees and ads on their accounts, the payout on your clearing account. Review, approve, then CSV or unposted lines in a Business Central journal.",
    value: "Every marketplace seller has them every fortnight, with dozens of fee lines each. Sawwi already reads them for reconciliation.",
    status: "live",
    href: "/automation/settlements",
  },
  {
    id: "cod-remittances",
    title: "Cash on delivery remittances",
    flow: "Courier remittance (Aramex, SMSA, J&T, Quiqup…) → customer payments applied to invoices",
    summary: "Every parcel matched to its sales invoice and its cash applied; parcels short, never invoiced or already paid flagged; the courier's fees booked. Review, approve, then CSV or unposted payments and journal in Business Central.",
    value: "COD is still a large share of GCC orders, and applying remittances order by order is the slowest job in the month.",
    status: "live",
    href: "/automation/cod",
  },
  {
    id: "gateway-payouts",
    title: "Payment gateway and BNPL payouts",
    flow: "Tabby, Tamara, Checkout.com, PayTabs, Tap, Stripe payout → cash receipt + fees",
    summary: "Book each payout as cash received, with the provider's fees and the VAT on them, and the orders it settles.",
    value: "Several payouts a week from several providers, each net of fees that need their own entry.",
    status: "coming_soon",
  },
  {
    id: "supplier-credit-notes",
    title: "Supplier credit notes",
    flow: "Supplier credit note PDF → draft purchase credit memo",
    summary: "The same reading and review as purchase invoices, for returns and price adjustments, applied to the invoice they credit.",
    value: "Fewer than invoices, but almost free to add: the reader already tells credit notes apart.",
    status: "coming_soon",
  },
  {
    id: "ad-saas-bills",
    title: "Ad and software bills",
    flow: "Meta, Google, TikTok, Shopify… bills → purchase invoices with reverse-charge VAT",
    summary: "Monthly bills from foreign suppliers, coded to the right expense with reverse-charge VAT, ready to post.",
    value: "Monthly, and the reverse-charge VAT treatment is easy to get wrong.",
    status: "coming_soon",
  },
  {
    id: "payment-proposals",
    title: "Supplier payment proposals",
    flow: "Supplier statement → payment journal lines",
    summary: "From each supplier's statement, propose paying what's due, matched in the ERP and not disputed. You approve; Sawwi writes the payment journal.",
    value: "Builds on the supplier statement reconciliation; saves the weekly payment run's checking.",
    status: "coming_soon",
  },
  {
    id: "landed-cost",
    title: "Import and customs bills",
    flow: "Customs declaration, freight and clearing bills → landed cost",
    summary: "Spread duty, freight and clearing charges over the goods received, as item charges, so stock carries its real cost.",
    value: "High value per document for importers, but fewer documents and a harder allocation.",
    status: "coming_soon",
  },
  {
    id: "vendor-setup",
    title: "New suppliers from TRN certificates",
    flow: "TRN or VAT certificate → vendor card",
    summary: "Read a supplier's FTA or ZATCA certificate and set up the vendor with its legal name, TRN and address.",
    value: "Rare, but it closes the “vendor not found” gap in purchase invoice capture.",
    status: "coming_soon",
  },
];
