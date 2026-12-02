// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { COOKIE_KEY } from "@/constants";
import {
	hasStoredPreferences,
	loadPreferences,
	savePreferences,
} from "@/utils/cookies";

vi.mock("@/actions/consent", () => ({ saveCookiePreferences: vi.fn() }));

const realStorage = Object.getOwnPropertyDescriptor(window, "localStorage");

const setStorage = (value: unknown) =>
	Object.defineProperty(window, "localStorage", {
		configurable: true,
		value,
	});

afterEach(() => {
	if (realStorage) Object.defineProperty(window, "localStorage", realStorage);
	window.localStorage.clear();
});

describe("cookie preferences storage", () => {
	it("reads a saved choice", () => {
		window.localStorage.setItem(
			COOKIE_KEY,
			JSON.stringify({ accepted: true, analytics: true }),
		);
		expect(hasStoredPreferences()).toBe(true);
		expect(loadPreferences()).toMatchObject({
			accepted: true,
			analytics: true,
			essential: true,
		});
	});

	it.each([
		// Android WebViews with DOM storage off expose `localStorage` as null.
		["null", null],
		[
			"throwing",
			{
				getItem: () => {
					throw new DOMException("denied", "SecurityError");
				},
				setItem: () => {
					throw new DOMException("denied", "SecurityError");
				},
			},
		],
	])("falls back to defaults when storage is %s", (_label, storage) => {
		setStorage(storage);
		expect(hasStoredPreferences()).toBe(false);
		expect(loadPreferences()).toMatchObject({
			accepted: false,
			analytics: false,
		});
		expect(() => savePreferences({ accepted: true })).not.toThrow();
		expect(savePreferences({ accepted: true }).accepted).toBe(true);
	});

	it("ignores a corrupt saved value", () => {
		window.localStorage.setItem(COOKIE_KEY, "{not json");
		expect(hasStoredPreferences()).toBe(false);
		expect(loadPreferences().accepted).toBe(false);
	});
});
