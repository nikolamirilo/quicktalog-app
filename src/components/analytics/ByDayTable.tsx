import { Card } from "@/components/ui/card";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { formatDay, type TrafficDay } from "@/lib/analytics/traffic";
import { cn } from "@/lib/ui/cn";

/** Above this many rows the table scrolls inside its card. */
const VISIBLE_ROWS = 10;

/** Every day of the period, newest first: the chart's accessible twin. */
export function ByDayTable({
	days,
	busiest,
}: {
	days: TrafficDay[];
	/** The period's busiest day, from `summarizeTraffic`. */
	busiest: TrafficDay | null;
}) {
	const rows = [...days].reverse();
	const max = busiest?.views ?? 0;

	return (
		<Card aria-labelledby="analytics-by-day" className="p-[18px]" role="region">
			<div className="mb-3.5">
				<h2
					className="text-[17px] font-extrabold tracking-[-0.015em]"
					id="analytics-by-day"
				>
					By day
				</h2>
				<p className="mt-0.5 text-[13px] text-product-muted">
					All {rows.length} days, newest first
				</p>
			</div>
			<div
				className={cn(
					"-mx-1",
					rows.length > VISIBLE_ROWS && "max-h-[460px] overflow-y-auto",
				)}
			>
				<Table className="text-sm tabular-nums">
					<TableHeader className="bg-transparent">
						<TableRow>
							<TableHead className="h-auto px-2.5 py-2">Date</TableHead>
							<TableHead className="h-auto px-2.5 py-2 text-right">
								Page views
							</TableHead>
							<TableHead className="h-auto px-2.5 py-2 text-right">
								Unique visitors
							</TableHead>
							<TableHead className="hidden h-auto px-2.5 py-2 min-[521px]:table-cell">
								vs. busiest day
							</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{rows.map((day) => {
							const isBest = busiest?.date === day.date;
							const share = max > 0 ? (day.views / max) * 100 : 0;
							return (
								<TableRow key={day.date}>
									<TableCell className="whitespace-nowrap px-1.5 py-2.5 min-[521px]:px-2.5">
										{formatDay(day.date)}
										{isBest && (
											<span className="ml-2 inline-block rounded-full bg-product-primary-soft px-[7px] py-0.5 align-[1px] text-[10.5px] font-bold leading-none text-product-primary-ink">
												Busiest
											</span>
										)}
									</TableCell>
									<TableCell className="px-1.5 py-2.5 text-right min-[521px]:px-2.5">
										{day.views.toLocaleString("en-US")}
									</TableCell>
									<TableCell className="px-1.5 py-2.5 text-right min-[521px]:px-2.5">
										{day.visitors.toLocaleString("en-US")}
									</TableCell>
									<TableCell className="hidden w-[34%] min-w-[90px] px-2.5 py-2.5 min-[521px]:table-cell">
										<span className="flex items-center gap-2.5">
											<span
												aria-hidden="true"
												className="block h-1.5 flex-1 overflow-hidden rounded bg-product-background-hero"
											>
												<span
													className="block h-full rounded bg-product-primary"
													style={{ width: `${share}%` }}
												/>
											</span>
											<span className="w-9 text-right text-[12.5px] text-product-muted">
												{Math.round(share)}%
											</span>
										</span>
									</TableCell>
								</TableRow>
							);
						})}
					</TableBody>
				</Table>
			</div>
		</Card>
	);
}
