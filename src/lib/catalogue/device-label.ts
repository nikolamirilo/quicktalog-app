/**
 * "Chrome on Mac": enough for the owner to recognise their other tab or device in
 * the builder's "open somewhere else" prompt. Order matters: Edge, Opera and
 * Samsung Internet all also claim to be Chrome, and Chrome also claims Safari.
 */
export function deviceLabel(userAgent: string | null | undefined): string {
	const ua = userAgent ?? "";

	const browser = /Edg(e|A|iOS)?\//.test(ua)
		? "Edge"
		: /OPR\/|Opera/.test(ua)
			? "Opera"
			: /SamsungBrowser\//.test(ua)
				? "Samsung Internet"
				: /Firefox\/|FxiOS\//.test(ua)
					? "Firefox"
					: /Chrome\/|CriOS\//.test(ua)
						? "Chrome"
						: /Safari\//.test(ua)
							? "Safari"
							: "a browser";

	const device = /iPhone/.test(ua)
		? "iPhone"
		: /iPad/.test(ua)
			? "iPad"
			: /Android/.test(ua)
				? "Android"
				: /CrOS/.test(ua)
					? "Chromebook"
					: /Mac OS X|Macintosh/.test(ua)
						? "Mac"
						: /Windows/.test(ua)
							? "Windows"
							: /Linux/.test(ua)
								? "Linux"
								: null;

	return device ? `${browser} on ${device}` : browser;
}
