"use server";
import { headers } from "next/headers";
import { getVerifiedIdentity } from "@/lib/auth/identity";
import { deviceLabel } from "@/lib/catalogue/device-label";
import {
	checkIn,
	type EditorState,
	release,
	requestTakeover,
} from "@/lib/catalogue/editor-lease";

const SESSION_ID = /^[A-Za-z0-9-]{8,64}$/;

/** The caller and their builder, or null for a request that is not one. */
async function editorOf(name: unknown, sessionId: unknown) {
	if (typeof name !== "string" || name.length === 0 || name.length > 200) {
		return null;
	}
	if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) return null;
	const me = await getVerifiedIdentity();
	if (!me) return null;
	const label = deviceLabel((await headers()).get("user-agent"));
	return { userId: me.userId, name, editor: { id: sessionId, label } };
}

/**
 * The builder's check-in. The record is keyed by the signed-in user, so it can
 * only ever say who is editing one of their own catalogues.
 */
export async function checkInEditor(
	name: string,
	sessionId: string,
): Promise<EditorState> {
	const caller = await editorOf(name, sessionId);
	if (!caller) return { status: "unavailable" };
	return checkIn(caller.userId, caller.name, caller.editor);
}

export async function takeOverEditor(
	name: string,
	sessionId: string,
): Promise<EditorState> {
	const caller = await editorOf(name, sessionId);
	if (!caller) return { status: "unavailable" };
	return requestTakeover(caller.userId, caller.name, caller.editor);
}

export async function releaseEditor(
	name: string,
	sessionId: string,
): Promise<void> {
	const caller = await editorOf(name, sessionId);
	if (!caller) return;
	await release(caller.userId, caller.name, caller.editor.id);
}
