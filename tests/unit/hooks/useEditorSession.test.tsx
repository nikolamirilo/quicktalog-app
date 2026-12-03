// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
	checkInEditor: vi.fn(),
	takeOverEditor: vi.fn(),
	releaseEditor: vi.fn(async () => undefined),
}));
vi.mock("@/actions/editor", () => actions);

import { useEditorSession } from "@/hooks/useEditorSession";

const steps: string[] = [];
const props = () => ({
	name: "menu",
	saveBeforeHandover: vi.fn(async () => {
		steps.push("save");
		return { ok: true };
	}),
	loadLatest: vi.fn(async () => {
		steps.push("load");
	}),
	hasUnsaved: () => false,
});

const settle = (ms = 0) =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});

beforeEach(() => {
	vi.useFakeTimers();
	steps.length = 0;
	actions.checkInEditor.mockReset();
	actions.takeOverEditor.mockReset();
	actions.releaseEditor.mockClear();
	actions.releaseEditor.mockImplementation(async () => {
		steps.push("release");
	});
	Object.defineProperty(navigator, "sendBeacon", {
		configurable: true,
		value: vi.fn(() => true),
	});
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe("useEditorSession", () => {
	it("edits when nobody else has the catalogue", async () => {
		actions.checkInEditor.mockResolvedValue({ status: "editing" });
		const hook = renderHook(() => useEditorSession(props()));
		await settle();
		expect(hook.result.current.phase).toEqual({ kind: "editing" });
		expect(hook.result.current.canEdit).toBe(true);
	});

	it("shows who has it, takes over after their save, then loads the latest draft", async () => {
		actions.checkInEditor.mockResolvedValue({
			status: "busy",
			other: "Chrome on Mac",
			seenSecondsAgo: 4,
		});
		const p = props();
		const hook = renderHook(() => useEditorSession(p));
		await settle();
		expect(hook.result.current.phase).toMatchObject({
			kind: "busy",
			other: "Chrome on Mac",
		});
		expect(hook.result.current.canEdit).toBe(false);

		actions.takeOverEditor.mockResolvedValue({
			status: "waiting",
			other: "Chrome on Mac",
		});
		await act(async () => {
			await hook.result.current.takeOver();
		});
		expect(hook.result.current.phase.kind).toBe("waiting");

		actions.checkInEditor.mockResolvedValue({ status: "editing" });
		await settle(1000);
		expect(p.loadLatest).toHaveBeenCalledTimes(1);
		expect(hook.result.current.phase).toEqual({ kind: "editing" });
	});

	it("saves before it steps out, then says its changes are saved", async () => {
		actions.checkInEditor.mockResolvedValue({ status: "editing" });
		const hook = renderHook(() => useEditorSession(props()));
		await settle();

		actions.checkInEditor.mockResolvedValue({
			status: "handover",
			to: "Safari on iPhone",
		});
		await settle(10_000);
		expect(steps).toEqual(["save", "release"]);
		expect(hook.result.current.phase).toMatchObject({
			kind: "takenOver",
			by: "Safari on iPhone",
			saved: true,
		});
		expect(hook.result.current.canEdit).toBe(false);
	});

	it("notices it was taken over while away, and says if work was left unsaved", async () => {
		actions.checkInEditor.mockResolvedValue({ status: "editing" });
		const p = { ...props(), hasUnsaved: () => true };
		const hook = renderHook(() => useEditorSession(p));
		await settle();

		actions.checkInEditor.mockResolvedValue({
			status: "busy",
			other: "Safari on iPhone",
			seenSecondsAgo: 1,
		});
		await settle(10_000);
		expect(hook.result.current.phase).toMatchObject({
			kind: "takenOver",
			saved: false,
		});
	});

	it("keeps editing when the record cannot be reached", async () => {
		actions.checkInEditor.mockResolvedValue({ status: "unavailable" });
		const hook = renderHook(() => useEditorSession(props()));
		await settle();
		expect(hook.result.current.canEdit).toBe(true);
	});

	it("frees the catalogue when the builder closes", async () => {
		actions.checkInEditor.mockResolvedValue({ status: "editing" });
		const hook = renderHook(() => useEditorSession(props()));
		await settle();
		hook.unmount();
		expect(navigator.sendBeacon).toHaveBeenCalledWith(
			"/api/catalogue/editor/release",
			expect.any(Blob),
		);
	});
});
