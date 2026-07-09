export type NodeKind = "root" | "heading" | "list" | "text";

export interface MarkdownNode {
	line: string;
	kind: NodeKind;
	indent: number;
	headingLevel: number;
	children: MarkdownNode[];
	isOpenTask: boolean;
	isDoneTask: boolean;
	hasOpenTask: boolean;
	hasDoneTask: boolean;
}

export type RenderMode = "open" | "done";

export function parseMarkdownTree(markdown: string): MarkdownNode {
	const root = createNode("", "root");
	const headingStack: MarkdownNode[] = [root];
	const listStack: MarkdownNode[] = [];
	let lastNode = root;

	for (const line of markdown.split(/\r?\n/)) {
		if (!line.trim()) {
			continue;
		}

		const headingMatch = line.match(/^(#{1,6})\s+.+$/);

		if (headingMatch) {
			const level = headingMatch[1]?.length ?? 1;

			while (
				headingStack.length > 1 &&
				last(headingStack).headingLevel >= level
			) {
				headingStack.pop();
			}

			const node = createNode(line, "heading");
			node.headingLevel = level;
			last(headingStack).children.push(node);
			headingStack.push(node);
			listStack.length = 0;
			lastNode = node;
			continue;
		}

		const listMatch = line.match(/^(\s*)[-*+]\s+.+$/);

		if (listMatch) {
			const indent = countIndentColumns(listMatch[1] ?? "");

			while (listStack.length > 0 && last(listStack).indent >= indent) {
				listStack.pop();
			}

			const parent = listStack.length > 0 ? last(listStack) : last(headingStack);
			const node = createNode(line, "list");
			node.indent = indent;
			parent.children.push(node);
			listStack.push(node);
			lastNode = node;
			continue;
		}

		const node = createNode(line, "text");
		node.indent = countLeadingColumns(line);
		lastNode.children.push(node);
		lastNode = node;
	}

	markTaskPresence(root);
	return root;
}

function last<T>(items: T[]): T {
	const item = items[items.length - 1];

	if (item === undefined) {
		throw new Error("Expected stack to contain at least one item.");
	}

	return item;
}

export function renderTree(root: MarkdownNode, mode: RenderMode): string {
	const lines: string[] = [];

	for (const child of root.children) {
		renderNode(child, mode, false, false, lines);
	}

	return tidyMarkdown(lines);
}

function renderNode(
	node: MarkdownNode,
	mode: RenderMode,
	insideOpenTask: boolean,
	insideDoneTask: boolean,
	lines: string[],
): void {
	if (!shouldKeep(node, mode, insideOpenTask, insideDoneTask)) {
		return;
	}

	lines.push(node.line);

	const nextInsideOpenTask = insideOpenTask || node.isOpenTask;
	const nextInsideDoneTask = insideDoneTask || node.isDoneTask;

	for (const child of node.children) {
		renderNode(child, mode, nextInsideOpenTask, nextInsideDoneTask, lines);
	}
}

function createNode(line: string, kind: NodeKind): MarkdownNode {
	return {
		line,
		kind,
		indent: -1,
		headingLevel: 0,
		children: [],
		isOpenTask: isOpenTaskLine(line),
		isDoneTask: isDoneTaskLine(line),
		hasOpenTask: false,
		hasDoneTask: false,
	};
}

function countIndentColumns(value: string): number {
	let columns = 0;

	for (const char of value) {
		columns += char === "\t" ? 4 : 1;
	}

	return columns;
}

function countLeadingColumns(value: string): number {
	return countIndentColumns(value.match(/^\s*/)?.[0] ?? "");
}

function isOpenTaskLine(line: string): boolean {
	return /^\s*[-*+]\s+\[\s\]\s+/.test(line);
}

function isDoneTaskLine(line: string): boolean {
	return /^\s*[-*+]\s+\[[xX]\]\s+/.test(line);
}

function markTaskPresence(node: MarkdownNode): void {
	node.hasOpenTask = node.isOpenTask;
	node.hasDoneTask = node.isDoneTask;

	for (const child of node.children) {
		markTaskPresence(child);
		node.hasOpenTask ||= child.hasOpenTask;
		node.hasDoneTask ||= child.hasDoneTask;
	}
}

function shouldKeep(
	node: MarkdownNode,
	mode: RenderMode,
	insideOpenTask: boolean,
	insideDoneTask: boolean,
): boolean {
	if (mode === "open") {
		if (node.hasOpenTask) {
			return true;
		}

		return insideOpenTask && !node.isDoneTask;
	}

	if (node.hasDoneTask) {
		return true;
	}

	return insideDoneTask && !node.isOpenTask;
}

function tidyMarkdown(lines: string[]): string {
	const output: string[] = [];

	for (const line of lines) {
		const isHeading = /^#{1,6}\s+/.test(line);

		if (isHeading && output.length > 0 && output[output.length - 1] !== "") {
			output.push("");
		}

		output.push(line);

		if (isHeading) {
			output.push("");
		}
	}

	return output.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
