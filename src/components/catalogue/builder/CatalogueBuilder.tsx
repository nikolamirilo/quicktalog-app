"use client";
import { useRef } from "react";
import { getBuilderCatalogue } from "@/actions/catalogue";
import Catalogue from "@/components/catalogue/view/Catalogue";
import { EditorTakeoverDialog } from "@/components/catalogue/builder/EditorTakeoverDialog";
import { useEmptyCatalogueOnboarding } from "@/components/catalogue/builder/useEmptyCatalogueOnboarding";
import { useSeedCatalogue } from "@/components/catalogue/builder/useSeedCatalogue";
import { InformModal } from "@/components/modals/InformModal";
import { BuilderStatusProvider } from "@/context/BuilderStatusContext";
import { useCatalogueContext } from "@/context/CatalogueContext";
import { NavigationGuard } from "@/hooks/useBeforeUnload";
import { type AutosaveStatus, useAutosave } from "@/hooks/useAutosave";
import { useEditorSession } from "@/hooks/useEditorSession";
import { type Catalogue as CatalogueType, UserData } from "@quicktalog/common";

const Builder = ({
	item,
	userData,
	draftUpdatedAt,
	unpublished,
}: {
	item: CatalogueType;
	userData: UserData;
	/** The stored draft's timestamp, which autosave saves against. */
	draftUpdatedAt: string | null;
	unpublished: boolean;
}) => {
	const context = useCatalogueContext();
	const { resetCatalogue, catalogue } = context;
	useSeedCatalogue(item);
	useEmptyCatalogueOnboarding(item.id);

	// The editor session and the autosave need each other: the session saves before it
	// steps out, the autosave stops once the session lost the catalogue.
	const statusRef = useRef<AutosaveStatus | null>(null);
	const editor = useEditorSession({
		name: item.name,
		saveBeforeHandover: () =>
			statusRef.current?.flush() ?? Promise.resolve({ ok: true }),
		loadLatest: async () => {
			const latest = await getBuilderCatalogue(item.name);
			if (!latest.success || !latest.data) return;
			context.seedCatalogue(latest.data);
			statusRef.current?.adoptSaved(latest.draftUpdatedAt, latest.unpublished);
		},
		hasUnsaved: () => context.isDirty,
	});
	const status = useAutosave({
		draftUpdatedAt,
		unpublished,
		editorSessionId: editor.sessionId,
		paused: !editor.canEdit,
		onTakenOver: editor.markTakenOver,
	});
	statusRef.current = status;

	return (
		<BuilderStatusProvider value={status}>
			{/*
			 * Edits save themselves, and a pending one is flushed on the way out, so
			 * this only arms when a save is actually failing - which is the only time
			 * leaving would cost the owner anything. Warning on every unsaved second
			 * would also leave a spare history entry behind after every edit.
			 */}
			<NavigationGuard
				// Not on a conflict: its dialog already says the changes are lost, and a
				// second, browser-drawn "Changes may not be saved" on Reload only confused.
				isDirty={editor.canEdit && status.state === "retrying"}
				onLeave={resetCatalogue}
			/>
			<EditorTakeoverDialog
				onTakeOver={() => void editor.takeOver()}
				phase={editor.phase}
			/>
			{/*
			 * A save this builder did not make landed in between: Publish from the
			 * dashboard, or another editor while the editor record was unreachable.
			 * Overwriting would throw away work the owner cannot see from here.
			 */}
			<InformModal
				confirmText="Reload"
				isOpen={status.conflict && editor.canEdit}
				message="This catalogue was changed in another tab or on another device. Reload to carry on from the newer version. Your changes here have not been saved."
				onConfirm={() => window.location.reload()}
				title="Changed somewhere else"
			/>
			<Catalogue item={catalogue} type="edit" userData={userData} />
		</BuilderStatusProvider>
	);
};

export default Builder;
