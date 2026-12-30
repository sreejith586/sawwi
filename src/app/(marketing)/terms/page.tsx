import { LegalPage } from "@/components/marketing/legal-page";
import { TERMS } from "@/lib/seo/legal";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata(TERMS);

export default function TermsPage() {
  return <LegalPage doc={TERMS} />;
}
