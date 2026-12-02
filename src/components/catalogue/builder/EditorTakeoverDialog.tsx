"use client";
import { InformModal } from "@/components/modals/InformModal";
import { TAKEOVER_WAIT_MS } from "@/constants/builder";
import type { EditorPhase } from "@/hooks/useEditorSession";

const DASHBOARD = "/admin/dashboard";

const ago = (seconds: number) =>
	seconds < 5
		? "just now"
		: seconds < 60
			? `${seconds} seconds ago`
			: `${Math.round(seconds / 60)} min ago`;

const time = (at: Date) =>
	at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** The "open somewhere else" prompt, the wait for a takeover, and the stepped-out screen. */
export function EditorTakeoverDialog({
	phase,
	onTakeOver,
}: {
	phase: EditorPhase;
	onTakeOver: () => void;
}) {
	const goToDashboard = () => {
		window.location.href = DASHBOARD;
	};

	if (phase.kind === "busy" || phase.kind === "waiting") {
		const waiting = phase.kind === "waiting";
		return (
			<InformModal
				cancelText="Go back"
				confirmText="Take over"
				isOpen
				keepOpenOnConfirm
				loading={waiting}
				message={
					waiting
						? `Asking ${phase.other} to save its changes and step out. This takes up to ${TAKEOVER_WAIT_MS / 1000} seconds.`
						: `This catalogue is open in the editor on ${phase.other} (active ${ago(phase.seenSecondsAgo)}). Only one place can edit at a time. If you take over, the other editor saves its changes first, then you carry on from them here.`
				}
				onCancel={goToDashboard}
				onConfirm={onTakeOver}
				title="Open somewhere else"
			/>
		);
	}

	if (phase.kind === "takenOver") {
		return (
			<InformModal
				cancelText="Go to dashboard"
				confirmText="Take back"
				isOpen
				keepOpenOnConfirm
				message={`This catalogue was opened in the editor on ${phase.by} at ${time(phase.at)}. ${
					phase.saved
						? "All your changes here are saved."
						: "Your last changes here could not be saved before the switch."
				}`}
				onCancel={goToDashboard}
				onConfirm={onTakeOver}
				title="Opened somewhere else"
			/>
		);
	}

	return null;
}
