import { useContext } from "react";
import { codeRuns } from "@mdxserve/client/document/code-runs";
import type { CodeNode } from "@mdxserve/client/document/tree-types";
import { SelectableBlockContext } from "@mdxserve/ui/document/text-runs";
import { selectableCode } from "../selection/SelectableCode";
import { CodeText } from "./CodeFrame";

/**
 * A code block's source: native selectable text where the document's blocks are selectable (a
 * development build, outside a linked card), else `CodeText`, as in Expo Go and the tests.
 */
export function CodeSource({ value, source }: { value: string; source: CodeNode }) {
	const plain = <CodeText value={value} source={source} />;
	const selectable = useContext(SelectableBlockContext) !== null;
	if (!selectable || !selectableCode) return plain;
	const Selectable = selectableCode;
	// The same runs `CodeText` colours its `Text` with (one array per node), for the same colours.
	const tokens = source.value === value ? codeRuns(source) : null;
	return <Selectable node={source} value={value} tokens={tokens} fallback={plain} />;
}
