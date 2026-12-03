"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { checkInEditor, releaseEditor, takeOverEditor } from "@/actions/editor";
import { EDITOR_CHECK_IN_MS } from "@/constants/builder";
import type { EditorState } from "@/lib/catalogue/editor-lease";

const RELEASE_ENDPOINT = "/api/catalogue/editor/release";
/** While waiting for a takeover, ask often: the other editor may step out any second. */
const WAITING_CHECK_IN_MS = 1000;

export type EditorPhase =
	| { kind: "checking" }
	| { kind: "editing" }
	/** The record could not be reached: edit, the save timestamps still guard. */
	| { kind: "unavailable" }
	| { kind: "busy"; other: string; seenSecondsAgo: number }
	| { kind: "waiting"; other: string }
	| { kind: "takenOver"; by: string; at: Date; saved: boolean };

export type EditorSession = {
	sessionId: string;
	phase: EditorPhase;
	/** Whether this builder may edit and save. */
	canEdit: boolean;
	/** Ask the other editor to save and step out, then load the latest draft. */
	takeOver: () => Promise<void>;
	/** A save was refused because another builder holds the catalogue. */
	markTakenOver: () => void;
};

const newSessionId = () =>
	typeof crypto !== "undefined" && "randomUUID" in crypto
		? crypto.randomUUID()
		: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * One editor per catalogue. The builder checks in every `EDITOR_CHECK_IN_MS`; when
 * another one asks to take over, this one saves first and then steps out, so nothing
 * done before the takeover is lost. See `docs/architecture/builder.md`.
 */
export function useEditorSession({
	name,
	saveBeforeHandover,
	loadLatest,
	hasUnsaved,
}: {
	name: string;
	saveBeforeHandover: () => Promise<{ ok: boolean }>;
	/** Replaces the draft on screen with the stored one, after a takeover. */
	loadLatest: () => Promise<void>;
	hasUnsaved: () => boolean;
}): EditorSession {
	const [sessionId] = useState(newSessionId);
	const [phase, setPhaseState] = useState<EditorPhase>({ kind: "checking" });
	const phaseRef = useRef(phase);
	const setPhase = useCallback((next: EditorPhase) => {
		phaseRef.current = next;
		setPhaseState(next);
	}, []);
	const callbacks = useRef({ saveBeforeHandover, loadLatest, hasUnsaved });
	callbacks.current = { saveBeforeHandover, loadLatest, hasUnsaved };
	const checkingRef = useRef(false);
	/** A takeover request is on its way: a check-in answered before it lands says "busy". */
	const takingOverRef = useRef(false);

	const apply = useCallback(
		async (state: EditorState) => {
			const before = phaseRef.current;
			switch (state.status) {
				case "editing":
					// Another builder had it: what is on screen may be older than the draft.
					if (
						before.kind === "busy" ||
						before.kind === "waiting" ||
						before.kind === "takenOver"
					) {
						await callbacks.current.loadLatest();
					}
					setPhase({ kind: "editing" });
					return;
				case "unavailable":
					if (before.kind === "checking" || before.kind === "editing") {
						setPhase({ kind: "unavailable" });
					}
					return;
				case "handover": {
					const saved = await callbacks.current.saveBeforeHandover();
					await releaseEditor(name, sessionId);
					setPhase({
						kind: "takenOver",
						by: state.to,
						at: new Date(),
						saved: saved.ok,
					});
					return;
				}
				case "busy":
					if (before.kind === "takenOver") return;
					if (before.kind === "editing" || before.kind === "unavailable") {
						setPhase({
							kind: "takenOver",
							by: state.other,
							at: new Date(),
							saved: !callbacks.current.hasUnsaved(),
						});
						return;
					}
					setPhase({
						kind: "busy",
						other: state.other,
						seenSecondsAgo: state.seenSecondsAgo,
					});
					return;
				case "waiting":
					setPhase({ kind: "waiting", other: state.other });
			}
		},
		[name, sessionId, setPhase],
	);

	const checkIn = useCallback(async () => {
		if (checkingRef.current || takingOverRef.current) return;
		checkingRef.current = true;
		try {
			const state = await checkInEditor(name, sessionId);
			if (!takingOverRef.current) await apply(state);
		} catch {
			// Offline: keep the current phase and try again at the next check-in.
		} finally {
			checkingRef.current = false;
		}
	}, [apply, name, sessionId]);

	useEffect(() => {
		void checkIn();
	}, [checkIn]);

	const waiting = phase.kind === "waiting";
	useEffect(() => {
		const interval = setInterval(
			() => {
				const kind = phaseRef.current.kind;
				// Nothing changes for these until the owner chooses.
				if (kind === "busy" || kind === "takenOver") return;
				void checkIn();
			},
			waiting ? WAITING_CHECK_IN_MS : EDITOR_CHECK_IN_MS,
		);
		return () => clearInterval(interval);
	}, [checkIn, waiting]);

	// A tab coming back learns at once whether it was taken over meanwhile.
	useEffect(() => {
		const onVisible = () => {
			if (document.visibilityState === "visible") void checkIn();
		};
		document.addEventListener("visibilitychange", onVisible);
		return () => document.removeEventListener("visibilitychange", onVisible);
	}, [checkIn]);

	// Closing the page or leaving the builder frees the catalogue straight away.
	useEffect(() => {
		const releaseOnExit = () => {
			const body = JSON.stringify({ name, sessionId });
			navigator.sendBeacon?.(
				RELEASE_ENDPOINT,
				new Blob([body], { type: "application/json" }),
			);
		};
		window.addEventListener("pagehide", releaseOnExit);
		return () => {
			window.removeEventListener("pagehide", releaseOnExit);
			releaseOnExit();
		};
	}, [name, sessionId]);

	const takeOver = useCallback(async () => {
		if (takingOverRef.current) return;
		takingOverRef.current = true;
		const before = phaseRef.current;
		setPhase({
			kind: "waiting",
			other:
				before.kind === "busy"
					? before.other
					: before.kind === "takenOver"
						? before.by
						: "the other editor",
		});
		try {
			await apply(await takeOverEditor(name, sessionId));
		} catch {
			setPhase(before);
		} finally {
			takingOverRef.current = false;
		}
	}, [apply, name, sessionId, setPhase]);

	const markTakenOver = useCallback(() => void checkIn(), [checkIn]);

	return {
		sessionId,
		phase,
		canEdit:
			phase.kind === "checking" ||
			phase.kind === "editing" ||
			phase.kind === "unavailable",
		takeOver,
		markTakenOver,
	};
}
