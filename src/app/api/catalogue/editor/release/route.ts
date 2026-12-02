import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { getVerifiedIdentity } from "@/lib/auth/identity";
import { release } from "@/lib/catalogue/editor-lease";
import { sameOrigin } from "@/lib/http/origin";

export const dynamic = "force-dynamic";

/**
 * Frees the catalogue when the builder closes, so the next one to open it is not
 * asked to take over. A route, because it is sent with `sendBeacon` from `pagehide`.
 */
export async function POST(request: Request) {
	if (!sameOrigin(request)) {
		return NextResponse.json({ error: "Bad origin." }, { status: 403 });
	}
	const me = await getVerifiedIdentity();
	if (!me) {
		return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	}

	let body: { name?: unknown; sessionId?: unknown };
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ error: "Invalid body" }, { status: 400 });
	}
	if (typeof body.name !== "string" || typeof body.sessionId !== "string") {
		return NextResponse.json({ error: "Invalid body" }, { status: 400 });
	}

	try {
		await release(me.userId, body.name, body.sessionId);
		return NextResponse.json({ ok: true });
	} catch (error) {
		Sentry.captureException(error, {
			tags: { route: "catalogue/editor/release" },
		});
		return NextResponse.json({ error: "Failed to release" }, { status: 500 });
	}
}
