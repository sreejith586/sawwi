import { LegalPage } from "@/components/marketing/legal-page";
import { clarityProjectId, gaMeasurementId } from "@/lib/analytics/track";
import { privacyDoc } from "@/lib/seo/legal";
import { pageMetadata } from "@/lib/seo/metadata";

const doc = privacyDoc({ ga: Boolean(gaMeasurementId()), clarity: Boolean(clarityProjectId()) });
export const metadata = pageMetadata(doc);

export default function PrivacyPage() {
  return <LegalPage doc={doc} />;
}
