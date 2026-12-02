"use client";
import type { Catalogue } from "@quicktalog/common";
import { useCallback, useEffect, useRef, useState } from "react";
import { type SaveDraftResponse, updateCatalogue } from "@/actions/catalogue";
import { useCatalogueContext } from "@/context/CatalogueContext";

/** How long after the last edit the draft is written. */
export const AUTOSAVE_DEBOUNCE_MS = 1500;

/** Where the hidden-tab save and the exit flush post: a route, not a server action. */
const DRAFT_ENDPOINT = "/api/catalogue/draft";

/** Browsers refuse a `sendBeacon` or `keepalive` body over 64 KiB. */
const KEEPALIVE_LIMIT_BYTES = 60_000;

/** Backoff between retries of a failed save, capped at the last entry. */
const RETRY_MS = [1000, 2000, 4000, 8000, 15000, 30000];

export type SaveState =
	| "idle"
	| "pending"
	| "saving"
	| "saved"
	| "retrying"
	| "conflict";

export type AutosaveStatus = {
	state: SaveState;
	/** When the draft was last written, for "All changes saved" in the builder. */
	lastSavedAt: string | null;
	/** The draft differs from what visitors see. */
	unpublished: boolean;
	/** Someone saved this catalogue somewhere else; the builder offers a reload. */
	conflict: boolean;
	/**
	 * Saves now instead of waiting out the debounce, and says whether it landed.
	 * Used by Preview, Publish, Keep, the upgrade flow and a takeover.
	 */
	flush: () => Promise<{ ok: boolean; error?: string }>;
	/** The draft was just published; Publish also gave it a new timestamp. */
	markPublished: (draftUpdatedAt?: string | null) => void;
	/** The server's draft became this builder's draft: adopt its timestamp as the new base. */
	adoptSaved: (draftUpdatedAt: string | null, unpublished?: boolean) => void;
};

type Attempt = { ok: boolean; retry?: boolean; error?: string };

/** Posts to the draft route with a request that survives the tab being frozen. */
async function sendKeepalive(
	draft: Catalogue,
	baseUpdatedAt: string | null,
	editorSessionId: string | undefined,
): Promise<SaveDraftResponse> {
	const body = JSON.stringify({
		catalogue: draft,
		baseUpdatedAt,
		editorSessionId,
	});
	const response = await fetch(DRAFT_ENDPOINT, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body,
		keepalive: body.length <= KEEPALIVE_LIMIT_BYTES,
	});
	return (await response.json()) as SaveDraftResponse;
}

/**
 * Writes the builder's draft by itself, about `AUTOSAVE_DEBOUNCE_MS` after the owner
 * stops editing. There is no Save button any more, so this is the save path.
 *
 * - **One save at a time.** Every save goes through one queue and carries the
 *   timestamp the previous one returned. Two saves sent with the same timestamp would
 *   refuse each other, which the owner sees as "Changed somewhere else".
 * - **A hidden tab saves normally.** Switching tab or app, or Preview opening a new
 *   tab, saves through the same queue with a `keepalive` request, so the reply's
 *   timestamp is still adopted. Only leaving the page uses `sendBeacon`, whose reply
 *   nobody reads.
 * - **It never saves a Quick AI proposal** still under review (Keep saves it), nor
 *   while another builder holds the catalogue (`paused`).
 * - **It never writes the published catalogue.** Publish does that.
 */
export function useAutosave(options: {
	draftUpdatedAt: string | null;
	unpublished: boolean;
	/** This builder, so the server can refuse it once another one took over. */
	editorSessionId?: string;
	/** Another builder holds the catalogue: save nothing. */
	paused?: boolean;
	/** The server refused a save because another builder took over. */
	onTakenOver?: () => void;
}): AutosaveStatus {
	const context = useCatalogueContext();
	const catalogue = context?.catalogue;
	const isDirty = context?.isDirty ?? false;
	const underReview = Boolean(context?.aiReview);
	const paused = options.paused ?? false;

	const [state, setState] = useState<SaveState>("idle");
	const [lastSavedAt, setLastSavedAt] = useState<string | null>(
		options.draftUpdatedAt,
	);
	const [unpublished, setUnpublished] = useState(options.unpublished);
	const [conflict, setConflict] = useState(false);

	/** The draft timestamp the server last confirmed; sent with every save. */
	const baseRef = useRef<string | null>(options.draftUpdatedAt);
	/** The draft object last stored, so a save queued behind it does not send it twice. */
	const lastSentRef = useRef<unknown>(null);
	const queueRef = useRef<Promise<unknown>>(Promise.resolve());
	const attemptRef = useRef(0);
	const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const contextRef = useRef(context);
	contextRef.current = context;
	const conflictRef = useRef(false);
	conflictRef.current = conflict;
	const optionsRef = useRef(options);
	optionsRef.current = options;

	const clearTimer = useCallback(() => {
		clearTimeout(timerRef.current);
		timerRef.current = undefined;
	}, []);

	const enqueue = useCallback((job: () => Promise<Attempt>) => {
		const next = queueRef.current.then(job, job);
		queueRef.current = next.catch(() => undefined);
		return next;
	}, []);

	/** One attempt; runs only inside the queue. `retry` asks to come back later. */
	const save = useCallback(
		async (transport: "action" | "keepalive"): Promise<Attempt> => {
			const ctx = contextRef.current;
			if (!ctx) return { ok: false, error: "The builder is not ready" };
			const draft = ctx.getCatalogue() as Catalogue;
			// Nothing to save, or a proposal still waiting for Keep. The review is read
			// through the context's ref: Keep clears it and saves in the same tick.
			if (!ctx.isDirty || draft === lastSentRef.current || ctx.getAiReview()) {
				return { ok: true };
			}
			if (optionsRef.current.paused) {
				return { ok: false, error: "This catalogue is open somewhere else." };
			}
			if (conflictRef.current) {
				return {
					ok: false,
					error: "This catalogue was changed somewhere else.",
				};
			}

			setState("saving");
			try {
				const result =
					transport === "keepalive"
						? await sendKeepalive(
								draft,
								baseRef.current,
								optionsRef.current.editorSessionId,
							)
						: await updateCatalogue(
								draft,
								baseRef.current,
								optionsRef.current.editorSessionId ?? null,
							);
				if (result.takenOver) {
					setState("idle");
					optionsRef.current.onTakenOver?.();
					return { ok: false, error: result.error };
				}
				if (result.conflict) {
					setConflict(true);
					setState("conflict");
					return { ok: false, error: result.error };
				}
				if (!result.success) {
					setState("retrying");
					return { ok: false, retry: true, error: result.error };
				}
				baseRef.current = result.draftUpdatedAt ?? baseRef.current;
				lastSentRef.current = draft;
				setLastSavedAt(result.draftUpdatedAt ?? null);
				setUnpublished(result.unpublished ?? true);
				// The object that was sent, so an edit made while saving stays unsaved.
				ctx.markSaved(draft);
				attemptRef.current = 0;
				setState("saved");
				return { ok: true };
			} catch {
				// Offline, or the request never reached the server.
				setState("retrying");
				return { ok: false, retry: true, error: "Could not save your changes" };
			}
		},
		[],
	);

	// Self-rescheduling, so a failed save keeps trying.
	const runRef = useRef<(transport?: "action" | "keepalive") => Promise<void>>(
		async () => {},
	);
	runRef.current = async (transport = "action") => {
		clearTimer();
		const result = await enqueue(() => save(transport));
		if (!result.retry) return;
		const wait = RETRY_MS[Math.min(attemptRef.current, RETRY_MS.length - 1)];
		attemptRef.current += 1;
		timerRef.current = setTimeout(() => void runRef.current(), wait);
	};

	// The debounce. A new edit replaces the pending save rather than queueing one.
	useEffect(() => {
		if (!isDirty || underReview || conflict || paused) {
			setState((current) =>
				current === "pending" || current === "retrying" ? "idle" : current,
			);
			return;
		}
		setState((current) => (current === "saving" ? current : "pending"));
		clearTimer();
		timerRef.current = setTimeout(
			() => void runRef.current(),
			AUTOSAVE_DEBOUNCE_MS,
		);
		return clearTimer;
		// `catalogue` is the draft's identity: every edit makes a new object.
	}, [catalogue, isDirty, underReview, conflict, paused, clearTimer]);

	// Back online: try again at once rather than waiting out the backoff.
	useEffect(() => {
		const onOnline = () => {
			if (contextRef.current?.isDirty) void runRef.current();
		};
		window.addEventListener("online", onOnline);
		return () => window.removeEventListener("online", onOnline);
	}, []);

	// Hidden tab: save now, through the queue. Leaving the page (`pagehide`) or the
	// builder (unmount, where neither event fires) sends whatever is still unsaved with
	// `sendBeacon`, the one request browsers promise to finish after the page is gone.
	useEffect(() => {
		const onVisibility = () => {
			if (document.visibilityState === "hidden")
				void runRef.current("keepalive");
		};

		const flushOnExit = () => {
			const ctx = contextRef.current;
			if (
				!ctx?.isDirty ||
				ctx.getCatalogue() === lastSentRef.current ||
				ctx.getAiReview() ||
				conflictRef.current ||
				optionsRef.current.paused
			) {
				return;
			}
			const body = JSON.stringify({
				catalogue: ctx.getCatalogue(),
				baseUpdatedAt: baseRef.current,
				editorSessionId: optionsRef.current.editorSessionId,
			});
			// Over 64 KiB neither `sendBeacon` nor `keepalive` is allowed; an ordinary
			// request may or may not outlive the page.
			const fits = body.length <= KEEPALIVE_LIMIT_BYTES;
			if (
				fits &&
				navigator.sendBeacon?.(
					DRAFT_ENDPOINT,
					new Blob([body], { type: "application/json" }),
				)
			) {
				return;
			}
			void fetch(DRAFT_ENDPOINT, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body,
				keepalive: fits,
			}).catch(() => {
				// The page is on its way out; there is nobody left to tell.
			});
		};

		document.addEventListener("visibilitychange", onVisibility);
		window.addEventListener("pagehide", flushOnExit);
		return () => {
			document.removeEventListener("visibilitychange", onVisibility);
			window.removeEventListener("pagehide", flushOnExit);
			clearTimer();
			flushOnExit();
		};
	}, [clearTimer]);

	/**
	 * An explicit save: Preview, Publish, Keep, the upgrade flow and a takeover all have
	 * to know the draft is stored before they go on. A failure is still retried in the
	 * background, so the owner's work is not left behind either way.
	 */
	const flush = useCallback(async (): Promise<{
		ok: boolean;
		error?: string;
	}> => {
		clearTimer();
		const result = await enqueue(() => save("action"));
		if (result.retry) {
			timerRef.current = setTimeout(() => void runRef.current(), RETRY_MS[0]);
		}
		return { ok: result.ok, error: result.error };
	}, [clearTimer, enqueue, save]);

	const markPublished = useCallback((draftUpdatedAt?: string | null) => {
		if (draftUpdatedAt) {
			baseRef.current = draftUpdatedAt;
			setLastSavedAt(draftUpdatedAt);
		}
		setUnpublished(false);
	}, []);

	const adoptSaved = useCallback(
		(draftUpdatedAt: string | null, isUnpublished = true) => {
			baseRef.current = draftUpdatedAt;
			setLastSavedAt(draftUpdatedAt);
			setUnpublished(isUnpublished);
			setConflict(false);
			setState("saved");
		},
		[],
	);

	return {
		state,
		lastSavedAt,
		unpublished,
		conflict,
		flush,
		markPublished,
		adoptSaved,
	};
}
