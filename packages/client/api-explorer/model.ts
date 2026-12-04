// Type-only: the server's neutral model of a spec and `getApiExplorer`'s answer
// (packages/server/src/api-specs/model.ts). Every import here is erased.
import type {
	ApiExplorerResult,
	ApiModel,
	DescriptionNodes,
	Difference,
	Field,
	Operation,
	OperationPart,
	OperationVerdict,
	Shape,
	ShapeNode,
	SpecUnavailableReason,
} from "@karimsa/mdxserve/src/api-specs/model";

export type {
	ApiExplorerResult,
	ApiModel,
	DescriptionNodes,
	Difference,
	Field,
	Operation,
	OperationPart,
	OperationVerdict,
	Shape,
	ShapeNode,
	SpecUnavailableReason,
};

/** Where a difference sits: an operation's part, or a named shape. */
export type DifferenceAt = Difference["at"];

/** A scalar node of a shape. */
export type ScalarNode = Extract<ShapeNode, { kind: "scalar" }>;
