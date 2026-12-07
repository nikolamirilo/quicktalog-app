import * as Sentry from "@sentry/nextjs";
import type { Metadata } from "next";

import { PageHero } from "@/components/general/PageHero";
import { Showcases } from "@/components/showcases/Showcases";
import type { ShowcaseItem } from "@/constants/marketing";
import { generatePageMetadata } from "@/constants/metadata";
import { listShowcaseCatalogueNames } from "@/lib/catalogue/public";
import { kebabToTitle } from "@/lib/format/text";
import { catalogueUrl } from "@/lib/qr/design";

export const metadata: Metadata = generatePageMetadata("showcases");

// Next cannot see a Drizzle query, so it would otherwise prerender this once at build.
export const dynamic = "force-dynamic";

async function loadShowcases(): Promise<ShowcaseItem[]> {
	try {
		const rows = await listShowcaseCatalogueNames();
		return rows.map(({ name }) => ({
			src: catalogueUrl(name),
			title: kebabToTitle(name),
		}));
	} catch (err) {
		Sentry.captureException(err, { tags: { op: "showcases" } });
		console.error("Failed to load showcase catalogues:", err);
		return [];
	}
}

const page = async () => {
	const showcases = await loadShowcases();

	return (
		<>
			<PageHero
				lead="Discover how businesses across industries are using Quicktalog to create stunning digital catalogues. From fashion boutiques to electronics stores, see the possibilities for your own catalogue."
				short
				title="Explore Real Catalogue Examples"
			/>
			{showcases.length > 0 && <Showcases data={showcases} />}
		</>
	);
};

export default page;
