// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for `saveOwnedDraft`: refuses a save whose base is not the stored timestamp. */
const server = vi.hoisted(() => {
	const state = {
		tick: 0,
		updatedAt: "T0",
		writes: [] as string[],
		holder: "",
	};
	const write = (via: string, base: string | null, editor?: string | null) => {
		if (editor && state.holder && editor !== state.holder) {
			state.writes.push(`${via}: taken over`);
			return { success: false, takenOver: true };
		}
		if (base !== state.updatedAt) {
			state.writes.push(`${via}: refused`);
			return { success: false, conflict: true };
		}
		state.tick += 1;
		state.updatedAt = `T${state.tick}`;
		state.writes.push(`${via}: ${state.updatedAt}`);
		return {
			success: true,
			draftUpdatedAt: state.updatedAt,
			unpublished: true,
		};
	};
	const reset = () => {
		state.tick = 0;
		state.updatedAt = "T0";
		state.writes = [];
		state.holder = "";
	};
	return { state, write, reset };
});

vi.mock("@/actions/catalogue", () => ({
	updateCatalogue: vi.fn(
		async (_draft: unknown, base: string | null, editor: string | null) =>
			server.write("action", base, editor),
	),
}));

import {
	CatalogueContextProvider,
	useCatalogueContext,
} from "@/context/CatalogueContext";
import { type AutosaveStatus, useAutosave } from "@/hooks/useAutosave";

let status: AutosaveStatus;
let options: Parameters<typeof useAutosave>[0];
const Autosave = ({ children }: { children: ReactNode }) => {
	status = useAutosave(options);
	return <>{children}</>;
};
const wrapper = ({ children }: { children: ReactNode }) => (
	<CatalogueContextProvider>
		<Autosave>{children}</Autosave>
	</CatalogueContextProvider>
);

const beacon = vi.fn((_url: string, _body: Blob) => true);

const setVisibility = (value: "hidden" | "visible") => {
	Object.defineProperty(document, "visibilityState", {
		configurable: true,
		get: () => value,
	});
	document.dispatchEvent(new Event("visibilitychange"));
};

const settle = (ms = 0) =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});

const open = () => {
	const hook = renderHook(() => useCatalogueContext()!, { wrapper });
	act(() =>
		hook.result.current.seedCatalogue({
			id: "cat-1",
			name: "menu",
			content: [],
		} as never),
	);
	return hook;
};

beforeEach(() => {
	server.reset();
	options = {
		draftUpdatedAt: "T0",
		unpublished: false,
		editorSessionId: "builder-a",
	};
	vi.useFakeTimers();
	beacon.mockClear();
	Object.defineProperty(navigator, "sendBeacon", {
		configurable: true,
		value: beacon,
	});
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init: RequestInit) => {
			const body = JSON.parse(String(init.body));
			const result = server.write(
				"keepalive",
				body.baseUpdatedAt,
				body.editorSessionId,
			);
			return new Response(JSON.stringify(result));
		}),
	);
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	setVisibility("visible");
});

describe("autosave against its own saves", () => {
	it("saves a one-click change when the tab is hidden, and keeps saving after", async () => {
		const hook = open();
		act(() => hook.result.current.updateCatalogue({ theme: "dark" } as never));
		setVisibility("hidden");
		await settle(2000);
		setVisibility("visible");
		act(() => hook.result.current.updateCatalogue({ theme: "light" } as never));
		await settle(2000);

		expect(server.state.writes).toEqual(["keepalive: T1", "action: T2"]);
		expect(status.conflict).toBe(false);
	});

	it("sends a Preview save and a hidden-tab save one after the other", async () => {
		const hook = open();
		act(() => hook.result.current.updateCatalogue({ theme: "dark" } as never));
		await act(async () => {
			setVisibility("hidden");
			await status.flush();
		});
		await settle(2000);

		expect(server.state.writes).toEqual(["keepalive: T1"]);
		expect(status.conflict).toBe(false);
	});

	it("saves the first change after Publish", async () => {
		const hook = open();
		act(() => hook.result.current.updateCatalogue({ theme: "dark" } as never));
		await act(async () => {
			await status.flush();
		});
		// publishCatalogue rewrites the draft and returns its new timestamp.
		const published = server.write("publish", server.state.updatedAt);
		act(() => {
			hook.result.current.patchSaved({ status: "active" } as never);
			status.markPublished(published.draftUpdatedAt);
		});
		act(() => hook.result.current.updateCatalogue({ theme: "light" } as never));
		await settle(2000);

		expect(server.state.writes).toEqual([
			"action: T1",
			"publish: T2",
			"action: T3",
		]);
		expect(status.conflict).toBe(false);
	});

	it("beacons an unsaved change when the page closes, and nothing once it is saved", async () => {
		const hook = open();
		act(() => hook.result.current.updateCatalogue({ theme: "dark" } as never));
		window.dispatchEvent(new Event("pagehide"));
		expect(beacon).toHaveBeenCalledTimes(1);

		await settle(2000);
		beacon.mockClear();
		window.dispatchEvent(new Event("pagehide"));
		expect(beacon).not.toHaveBeenCalled();
	});
});

describe("autosave with another editor", () => {
	it("stops and reports when the server says the catalogue was taken over", async () => {
		const onTakenOver = vi.fn();
		options = { ...options, onTakenOver };
		server.state.holder = "builder-b";
		const hook = open();
		act(() => hook.result.current.updateCatalogue({ theme: "dark" } as never));
		await settle(40_000);

		expect(server.state.writes).toEqual(["action: taken over"]);
		expect(onTakenOver).toHaveBeenCalledTimes(1);
		expect(status.conflict).toBe(false);
	});

	it("saves nothing while paused, and catches up when it may edit again", async () => {
		options = { ...options, paused: true };
		const hook = open();
		act(() => hook.result.current.updateCatalogue({ theme: "dark" } as never));
		await settle(2000);
		expect(server.state.writes).toEqual([]);

		options = { ...options, paused: false };
		hook.rerender();
		await settle(2000);
		expect(server.state.writes).toEqual(["action: T1"]);
	});
});
