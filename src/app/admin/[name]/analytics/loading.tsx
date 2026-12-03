import { AppShell } from "@/components/navigation/AppShell";

const block = "animate-pulse bg-product-background-hero";

/** The page frame while PostHog answers, instead of the full-screen loader. */
export default function Loading() {
	return (
		<AppShell footer={false}>
			<div
				aria-busy="true"
				aria-label="Loading analytics"
				className="space-y-3.5 pb-10 pt-1"
			>
				<div className={`h-9 w-72 max-w-full rounded-full ${block}`} />
				<div className="grid grid-cols-2 gap-3.5 min-[900px]:grid-cols-4">
					{Array.from({ length: 4 }, (_, i) => (
						<div className={`h-24 rounded-product-card ${block}`} key={i} />
					))}
				</div>
				<div className={`h-72 rounded-product-card ${block}`} />
				<div className={`h-64 rounded-product-card ${block}`} />
			</div>
		</AppShell>
	);
}
