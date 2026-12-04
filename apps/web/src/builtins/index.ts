import type { ComponentType } from "react";
import Badge from "@mdxserve/ui/builtins/Badge";
import Callout from "@mdxserve/ui/builtins/Callout";
import Tooltip from "@mdxserve/ui/builtins/Tooltip";
import Tabs, { Tab } from "./Tabs";
import Diff from "@mdxserve/ui/builtins/Diff";
import Card, { CardGrid } from "@mdxserve/ui/builtins/Card";
import Kbd from "@mdxserve/ui/builtins/Kbd";
import FileTree from "@mdxserve/ui/builtins/FileTree";
import Chart from "./Chart";
import Sparkline from "@mdxserve/ui/builtins/Sparkline";
import DataTable from "./DataTable";
import Screenshot from "./Screenshot";
import ApiExplorer from "./ApiExplorer";

/** Each builtin's component by name; builtinCatalog (catalog.ts) describes the same names. */
export const builtinComponents: Record<string, ComponentType<any>> = {
	DataTable,
	Callout,
	Tooltip,
	Tabs,
	Tab,
	Badge,
	Diff,
	Card,
	CardGrid,
	Kbd,
	FileTree,
	Chart,
	Sparkline,
	Screenshot,
	ApiExplorer,
};
