import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { COUNTRIES, labelOf, MARKETPLACES, WEBSTORE_PLATFORMS } from "@/lib/profile/options";
import { getProfile } from "@/lib/profile/session";
import { TEMPLATES } from "@/lib/templates/catalog";
import { recommendTemplates } from "@/lib/templates/recommend";
import { listCustomTemplates } from "@/lib/runs/store";
import { CustomTemplates } from "./custom-templates";
import { GenericSetup } from "./generic-setup";
import { TemplateGallery } from "./template-gallery";
import { LoadingState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Templates" };

async function Gallery() {
  const profile = await getProfile();
  // src/proxy.ts sends visitors without a profile to onboarding; this is the fallback.
  if (!profile) {
    return (
      <p className="text-muted">
        <Link href="/onboarding" className="font-medium underline decoration-border underline-offset-4 hover:decoration-foreground">
          Set up your profile
        </Link>{" "}
        to see your reconciliations.
      </p>
    );
  }

  const { recommended, others } = recommendTemplates(TEMPLATES, profile);
  const sellsOn = [
    ...profile.marketplaces.map((m) => labelOf(MARKETPLACES, m)),
    ...profile.platforms.map((p) => labelOf(WEBSTORE_PLATFORMS, p)),
    ...(profile.channels.includes("b2b") ? ["direct B2B"] : []),
  ];

  return (
    <>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-brand/15 bg-brand-soft/60 px-4 py-2.5 text-sm">
        <span>
          <strong className="font-semibold">{recommended.length}</strong> fit {profile.company}: selling via {sellsOn.join(", ")} in{" "}
          {profile.countries.map((c) => labelOf(COUNTRIES, c)).join(", ")}.
        </span>
        <Link href="/onboarding" className="font-medium text-brand underline decoration-brand/30 underline-offset-4 hover:decoration-brand">
          Edit profile
        </Link>
      </p>

      <CustomTemplates templates={await listCustomTemplates(profile.orgKey)} />

      <TemplateGallery recommended={recommended} others={others} />

      <div className="mt-10">
        <GenericSetup />
      </div>
    </>
  );
}

export default function TemplatesPage() {
  return (
    <div>
      <PageHeader title="Templates" description="Pick a reconciliation to start." />
      <Suspense fallback={<LoadingState label="Loading your templates…" />}>
        <Gallery />
      </Suspense>
    </div>
  );
}
