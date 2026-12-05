import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { isTRPCClientError } from "@trpc/client";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { trpcClient } from "../api";
import { invalidateDocument } from "../document/query";
import { readAttributes, writeAttributes } from "../editor/component-attributes";
import Button from "../ui/Button";
import { Modal } from "../ui/Modal";

/** What the before spec is: the default (the last commit), none (`{null}`), or one the document names. */
type Compare = "commit" | "none" | "named";

/** What the spec describes: the block's `interfaceType`. */
type InterfaceType = "http" | "code";

const FIELD =
	"h-[34px] w-full rounded-md border border-border-default bg-surface-sunken px-2.5 text-[length:var(--size-sm)] text-text-body focus-visible:border-border-accent focus-visible:outline-none";

function Field({
	label,
	hint,
	htmlFor,
	children,
}: {
	label: string;
	hint: string;
	htmlFor: string;
	children: ReactNode;
}) {
	return (
		<div className="flex flex-col gap-1.5">
			<label
				htmlFor={htmlFor}
				className="font-sans font-semibold text-[length:var(--size-sm)] text-text-heading"
			>
				{label}
			</label>
			{children}
			<span className="font-sans text-[length:var(--size-xs)] text-text-muted">{hint}</span>
		</div>
	);
}

export interface ApiExplorerSettingsDialogProps {
	/** The block's source, as `getNodeSource` returned it. */
	source: string;
	/** The version of the file `source` was read from: the save's stale-write guard. */
	version: string;
	path: string;
	/** The block's node id in the document tree. */
	id: string;
	onClose: () => void;
}

/**
 * The settings of one `<ApiExplorer>` block: its spec, what the spec describes (an HTTP API or a
 * code interface), the before spec it is compared with and its id, as a form over the block's
 * attributes. A block with no valid interface type opens with "HTTP API" chosen, so Save adds
 * one. Save writes them back to the document
 * (`saveDocNode`), touching nothing else in the block's source. A block the form cannot read
 * (an attribute holding an expression) shows its source to edit instead.
 */
export function ApiExplorerSettingsDialog({
	source,
	version,
	path,
	id,
	onClose,
}: ApiExplorerSettingsDialogProps) {
	const initial = useMemo(
		() => readAttributes(source, "ApiExplorer", ["id", "spec", "interfaceType", "before"]),
		[source],
	);
	const [blockId, setBlockId] = useState(initial?.id ?? "");
	const [spec, setSpec] = useState(initial?.spec ?? "");
	const [interfaceType, setInterfaceType] = useState<InterfaceType>(
		initial?.interfaceType === "code" ? "code" : "http",
	);
	const [compare, setCompare] = useState<Compare>(
		initial?.before === undefined ? "commit" : initial.before === null ? "none" : "named",
	);
	const [before, setBefore] = useState(initial?.before ?? "");
	const [raw, setRaw] = useState(source);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const inFlight = useRef(false);
	const fieldId = useId();

	const chosenBefore = compare === "commit" ? undefined : compare === "none" ? null : before.trim();
	// Only what changed is written, so an attribute left alone keeps its bytes.
	const edited = initial
		? writeAttributes(source, "ApiExplorer", {
				...(blockId.trim() !== initial.id ? { id: blockId.trim() } : {}),
				...(spec.trim() !== initial.spec ? { spec: spec.trim() } : {}),
				...(interfaceType !== initial.interfaceType ? { interfaceType } : {}),
				...(chosenBefore !== initial.before ? { before: chosenBefore } : {}),
			})
		: raw;
	const complete = initial
		? blockId.trim() !== "" && spec.trim() !== "" && (compare !== "named" || before.trim() !== "")
		: raw.trim() !== "";

	async function save() {
		if (edited === null || !complete || inFlight.current) return;
		if (edited === source) {
			onClose();
			return;
		}
		inFlight.current = true;
		setSaving(true);
		setError("");
		try {
			await trpcClient.saveDocNode.mutate({ path, id, version, markdown: edited });
			void invalidateDocument(path);
			onClose();
		} catch (failure) {
			const code = isTRPCClientError(failure) ? failure.data?.code : undefined;
			if (code === "CONFLICT")
				setError("The document changed on disk. Close the settings and open them again.");
			else if (code === "UNPROCESSABLE_CONTENT" && failure instanceof Error)
				setError(`The document would not be valid: ${failure.message}`);
			else setError("Couldn't save the settings. Your changes are still here; try again.");
		} finally {
			inFlight.current = false;
			setSaving(false);
		}
	}

	return (
		<Modal
			open
			onClose={onClose}
			dismissible={!saving}
			placement="top"
			aria-labelledby={`${fieldId}-title`}
			className="w-[520px] max-w-[calc(100vw-2rem)] overflow-hidden"
		>
			<form
				onSubmit={(event) => {
					event.preventDefault();
					void save();
				}}
			>
				<div className="flex items-center gap-2 border-b border-border-subtle px-4 py-3">
					<Icon name="pencil" size="md" className="text-text-muted" />
					<h2
						id={`${fieldId}-title`}
						className="font-sans font-semibold text-text-heading text-[length:var(--size-md)]"
					>
						Edit API explorer
					</h2>
				</div>
				<div className="flex max-h-[60dvh] flex-col gap-4 overflow-y-auto p-4">
					{initial ? (
						<>
							<Field
								label="Spec file"
								hint="An OpenAPI 3.0 or 3.1 file, relative to this document."
								htmlFor={`${fieldId}-spec`}
							>
								<input
									id={`${fieldId}-spec`}
									className={`${FIELD} font-mono`}
									value={spec}
									onChange={(event) => setSpec(event.target.value)}
									placeholder="./openapi.yaml"
									spellCheck={false}
									autoCapitalize="off"
									autoCorrect="off"
									autoFocus
									required
								/>
							</Field>
							<Field
								label="Interface type"
								hint={
									interfaceType === "http"
										? "The spec describes an HTTP API."
										: "The spec describes a code interface, such as a service class's public methods."
								}
								htmlFor={`${fieldId}-interface-type`}
							>
								<select
									id={`${fieldId}-interface-type`}
									className={`${FIELD} font-sans`}
									value={interfaceType}
									onChange={(event) => setInterfaceType(event.target.value as InterfaceType)}
								>
									<option value="http">HTTP API</option>
									<option value="code">Code interface</option>
								</select>
							</Field>
							<Field
								label="Compare with"
								hint={
									compare === "commit"
										? "The spec as last committed, when it is tracked in git."
										: compare === "none"
											? "The spec is shown alone, with no differences."
											: "A file, or a file at a git commit or ref: ./openapi.yaml@main"
								}
								htmlFor={`${fieldId}-compare`}
							>
								<select
									id={`${fieldId}-compare`}
									className={`${FIELD} font-sans`}
									value={compare}
									onChange={(event) => setCompare(event.target.value as Compare)}
								>
									<option value="commit">The last commit</option>
									<option value="named">Another spec</option>
									<option value="none">Nothing</option>
								</select>
								{compare === "named" ? (
									<input
										aria-label="Before spec"
										className={`${FIELD} font-mono`}
										value={before}
										onChange={(event) => setBefore(event.target.value)}
										placeholder="./openapi.yaml@main"
										spellCheck={false}
										autoCapitalize="off"
										autoCorrect="off"
										required
									/>
								) : null}
							</Field>
							<Field
								label="ID"
								hint="Unique in the document. What a reader chose in this block is kept under it."
								htmlFor={`${fieldId}-id`}
							>
								<input
									id={`${fieldId}-id`}
									className={`${FIELD} font-mono`}
									value={blockId}
									onChange={(event) => setBlockId(event.target.value)}
									spellCheck={false}
									autoCapitalize="off"
									autoCorrect="off"
									required
								/>
							</Field>
						</>
					) : (
						<Field
							label="Source"
							hint="This block's attributes are not plain text, so it is edited as written."
							htmlFor={`${fieldId}-source`}
						>
							<textarea
								id={`${fieldId}-source`}
								className={`${FIELD} h-40 resize-y py-2 font-mono whitespace-pre`}
								value={raw}
								onChange={(event) => setRaw(event.target.value)}
								spellCheck={false}
								autoFocus
							/>
						</Field>
					)}
					{error ? (
						<p
							role="alert"
							className="font-sans text-[length:var(--size-sm)] text-status-danger-fg"
						>
							{error}
						</p>
					) : null}
				</div>
				<div className="flex justify-end gap-2 border-t border-border-subtle px-4 py-3">
					<Button variant="secondary" size="sm" disabled={saving} onClick={onClose}>
						Cancel
					</Button>
					<Button size="sm" disabled={saving || !complete} onClick={() => void save()}>
						{saving ? "Saving…" : "Save"}
					</Button>
					{/* Enter in a field saves: `Button` is never a submit button. */}
					<button type="submit" hidden />
				</div>
			</form>
		</Modal>
	);
}
