import "server-only";
import * as Sentry from "@sentry/nextjs";
import { TAKEOVER_WAIT_MS } from "@/constants/builder";
import { getRedis } from "@/utils/redis";

/** A builder that stopped checking in is forgotten after this. */
const HOLDER_TTL_S = 120;
/** An editor silent for this long gets no wait: it already saved when it was hidden. */
const SILENT_MS = 30_000;

type Editor = { id: string; label: string };
type Holder = Editor & { seenAt: number };
type Pending = Editor & { requestedAt: number };

export type EditorState =
	/** This builder is the editor. */
	| { status: "editing" }
	/** This builder is the editor, and another one asked to take over: save and release. */
	| { status: "handover"; to: string }
	/** Another builder is the editor. */
	| { status: "busy"; other: string; seenSecondsAgo: number }
	/** This builder asked to take over and is waiting for the editor to step out. */
	| { status: "waiting"; other: string }
	/** Redis could not be reached: nobody is kept out, the save timestamps still guard. */
	| { status: "unavailable" };

// Keyed by the verified user, so nobody can read or move another account's record.
const holderKey = (userId: string, name: string) =>
	`builder:editor:${userId}:${name}`;
const pendingKey = (userId: string, name: string) =>
	`${holderKey(userId, name)}:takeover`;

const busy = (holder: Holder, now: number): EditorState => ({
	status: "busy",
	other: holder.label,
	seenSecondsAgo: Math.max(0, Math.round((now - holder.seenAt) / 1000)),
});

/** Both keys in one command: Upstash bills per command, and this runs every 10s. */
async function readBoth(
	userId: string,
	name: string,
): Promise<[Holder | null, Pending | null]> {
	const [holder, pending] = await getRedis().mget<
		[Holder | null, Pending | null]
	>(holderKey(userId, name), pendingKey(userId, name));
	return [holder ?? null, pending ?? null];
}

async function hold(userId: string, name: string, me: Editor, now: number) {
	await getRedis().set(
		holderKey(userId, name),
		{ id: me.id, label: me.label, seenAt: now } satisfies Holder,
		{ ex: HOLDER_TTL_S },
	);
}

async function guarded(
	op: "checkIn" | "requestTakeover",
	run: () => Promise<EditorState>,
): Promise<EditorState> {
	try {
		return await run();
	} catch (err) {
		Sentry.captureException(err, { tags: { op } });
		console.error(`Editor lease ${op} failed:`, err);
		return { status: "unavailable" };
	}
}

/** The builder's regular check-in: keeps its hold, or reports who has the catalogue. */
export function checkIn(
	userId: string,
	name: string,
	me: Editor,
): Promise<EditorState> {
	return guarded("checkIn", async () => {
		const redis = getRedis();
		const now = Date.now();
		const [holder, pending] = await readBoth(userId, name);

		if (!holder || holder.id === me.id) {
			// A waiting builder whose editor vanished gets the catalogue at once.
			if (!holder && pending && pending.id !== me.id) {
				await hold(userId, name, pending, now);
				await redis.del(pendingKey(userId, name));
				return busy({ ...pending, seenAt: now }, now);
			}
			await hold(userId, name, me, now);
			if (pending && pending.id !== me.id) {
				return { status: "handover", to: pending.label };
			}
			return { status: "editing" };
		}

		if (pending?.id === me.id) {
			const waited = now - pending.requestedAt >= TAKEOVER_WAIT_MS;
			if (waited || now - holder.seenAt >= SILENT_MS) {
				await hold(userId, name, me, now);
				await redis.del(pendingKey(userId, name));
				return { status: "editing" };
			}
			return { status: "waiting", other: holder.label };
		}

		return busy(holder, now);
	});
}

/** Asks the current editor to save and step out, or takes a free or silent catalogue. */
export function requestTakeover(
	userId: string,
	name: string,
	me: Editor,
): Promise<EditorState> {
	return guarded("requestTakeover", async () => {
		const redis = getRedis();
		const now = Date.now();
		const holder = await redis.get<Holder>(holderKey(userId, name));
		if (!holder || holder.id === me.id || now - holder.seenAt >= SILENT_MS) {
			await hold(userId, name, me, now);
			await redis.del(pendingKey(userId, name));
			return { status: "editing" };
		}
		await redis.set(
			pendingKey(userId, name),
			{ id: me.id, label: me.label, requestedAt: now } satisfies Pending,
			{ ex: Math.ceil((TAKEOVER_WAIT_MS * 3) / 1000) },
		);
		return { status: "waiting", other: holder.label };
	});
}

/** Steps out: hands the catalogue to a waiting builder, or frees it. */
export async function release(
	userId: string,
	name: string,
	meId: string,
): Promise<void> {
	try {
		const redis = getRedis();
		const [holder, pending] = await readBoth(userId, name);
		// A builder that gives up waiting withdraws its request.
		if (pending?.id === meId) {
			await redis.del(pendingKey(userId, name));
			return;
		}
		if (holder?.id !== meId) return;
		if (pending) {
			await hold(userId, name, pending, Date.now());
			await redis.del(pendingKey(userId, name));
		} else {
			await redis.del(holderKey(userId, name));
		}
	} catch (err) {
		Sentry.captureException(err, { tags: { op: "release" } });
		console.error("Editor lease release failed:", err);
	}
}

/**
 * Whether a save from this builder may land. A builder that was taken over must not
 * overwrite the new editor; one with no record (expired, Redis down) may.
 */
export async function mayWrite(
	userId: string,
	name: string,
	meId: string,
): Promise<boolean> {
	try {
		const holder = await getRedis().get<Holder>(holderKey(userId, name));
		return !holder || holder.id === meId;
	} catch (err) {
		Sentry.captureException(err, { tags: { op: "mayWrite" } });
		return true;
	}
}
