import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** An in-memory Upstash client: JSON values, expiry by `ex` seconds. */
const redis = vi.hoisted(() => {
	const store = new Map<string, { value: string; expires: number }>();
	const client = {
		fail: false,
		async get<T>(key: string): Promise<T | null> {
			if (client.fail) throw new Error("redis down");
			const hit = store.get(key);
			if (!hit || hit.expires <= Date.now()) return null;
			return JSON.parse(hit.value) as T;
		},
		async mget(...keys: string[]) {
			return Promise.all(keys.map((key) => client.get(key)));
		},
		async set(key: string, value: unknown, opts: { ex: number }) {
			if (client.fail) throw new Error("redis down");
			store.set(key, {
				value: JSON.stringify(value),
				expires: Date.now() + opts.ex * 1000,
			});
		},
		async del(key: string) {
			store.delete(key);
		},
	};
	return { store, client };
});
vi.mock("@/utils/redis", () => ({ getRedis: () => redis.client }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import {
	checkIn,
	mayWrite,
	release,
	requestTakeover,
} from "@/lib/catalogue/editor-lease";

const A = { id: "builder-a", label: "Chrome on Mac" };
const B = { id: "builder-b", label: "Safari on iPhone" };
const user = "user-1";
const name = "menu";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
	redis.store.clear();
	redis.client.fail = false;
});
afterEach(() => vi.useRealTimers());

describe("editor lease", () => {
	it("gives a free catalogue to the first builder and tells the second who has it", async () => {
		expect(await checkIn(user, name, A)).toEqual({ status: "editing" });
		vi.advanceTimersByTime(5000);
		expect(await checkIn(user, name, B)).toEqual({
			status: "busy",
			other: "Chrome on Mac",
			seenSecondsAgo: 5,
		});
		expect(await mayWrite(user, name, A.id)).toBe(true);
		expect(await mayWrite(user, name, B.id)).toBe(false);
	});

	it("hands over only after the editor saved and released", async () => {
		await checkIn(user, name, A);
		expect(await requestTakeover(user, name, B)).toEqual({
			status: "waiting",
			other: "Chrome on Mac",
		});
		// The editor can still save while it is being asked to step out.
		expect(await mayWrite(user, name, A.id)).toBe(true);
		expect(await checkIn(user, name, A)).toEqual({
			status: "handover",
			to: "Safari on iPhone",
		});
		await release(user, name, A.id);

		expect(await checkIn(user, name, B)).toEqual({ status: "editing" });
		expect(await mayWrite(user, name, A.id)).toBe(false);
		expect(await checkIn(user, name, A)).toMatchObject({ status: "busy" });
	});

	it("takes over after the wait when the editor never answers", async () => {
		await checkIn(user, name, A);
		await requestTakeover(user, name, B);
		vi.advanceTimersByTime(10_000);
		expect(await checkIn(user, name, B)).toMatchObject({ status: "waiting" });
		vi.advanceTimersByTime(10_000);
		expect(await checkIn(user, name, B)).toEqual({ status: "editing" });
	});

	it("takes over at once from an editor that went quiet", async () => {
		await checkIn(user, name, A);
		vi.advanceTimersByTime(31_000);
		expect(await requestTakeover(user, name, B)).toEqual({ status: "editing" });
	});

	it("frees the catalogue on release, and a closed requester withdraws", async () => {
		await checkIn(user, name, A);
		await requestTakeover(user, name, B);
		await release(user, name, B.id);
		expect(await checkIn(user, name, A)).toEqual({ status: "editing" });

		await release(user, name, A.id);
		expect(await checkIn(user, name, B)).toEqual({ status: "editing" });
	});

	it("forgets a builder that stopped checking in", async () => {
		await checkIn(user, name, A);
		vi.advanceTimersByTime(121_000);
		expect(await checkIn(user, name, B)).toEqual({ status: "editing" });
	});

	it("keeps nobody out when Redis is down", async () => {
		redis.client.fail = true;
		expect(await checkIn(user, name, A)).toEqual({ status: "unavailable" });
		expect(await mayWrite(user, name, A.id)).toBe(true);
	});

	it("keeps one account's record away from another's", async () => {
		await checkIn(user, name, A);
		expect(await checkIn("user-2", name, B)).toEqual({ status: "editing" });
	});
});
