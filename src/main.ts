import {
	App,
	Editor,
	MarkdownView,
	Notice,
	Plugin,
	PluginSettingTab,
	Setting,
	TFile,
	moment,
} from "obsidian";

interface DailyTaskTreeSettings {
	dailyFolder: string;
	dateFormat: string;
	sectionStart: string;
	sectionEnd: string;
	updatePreviousNoteByDefault: boolean;
}

const DEFAULT_SETTINGS: DailyTaskTreeSettings = {
	dailyFolder: "Daily",
	dateFormat: "YYYY-MM-DD",
	sectionStart: "<!-- task-tree:start -->",
	sectionEnd: "<!-- task-tree:end -->",
	updatePreviousNoteByDefault: false,
};

type NodeKind = "root" | "heading" | "list" | "text";

interface MarkdownNode {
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

interface ExtractedSection {
	found: boolean;
	before: string;
	content: string;
	after: string;
}

export default class DailyTaskTreeRolloverPlugin extends Plugin {
	settings: DailyTaskTreeSettings;

	async onload() {
		await this.loadSettings();

		this.addCommand({
			id: "rollover-open-tasks-from-previous-daily-note",
			name: "Rollover open tasks from previous daily note",
			editorCallback: async (editor: Editor, view: MarkdownView) => {
				await this.rollover(editor, view, this.settings.updatePreviousNoteByDefault);
			},
		});

		this.addCommand({
			id: "rollover-open-tasks-and-update-previous-daily-note",
			name: "Rollover open tasks and update previous daily note",
			editorCallback: async (editor: Editor, view: MarkdownView) => {
				await this.rollover(editor, view, true);
			},
		});

		this.addCommand({
			id: "rollover-open-tasks-dry-run-insert-at-cursor",
			name: "Dry run: insert rollover result at cursor",
			editorCallback: async (editor: Editor, view: MarkdownView) => {
				await this.rolloverDryRun(editor, view);
			},
		});

		this.addSettingTab(new DailyTaskTreeSettingTab(this.app, this));
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	private async rollover(editor: Editor, view: MarkdownView, updatePreviousNote: boolean) {
		const currentFile = view.file;

		if (!currentFile) {
			new Notice("Nenhuma Daily Note ativa encontrada.");
			return;
		}

		const previousFile = this.getPreviousDailyFile(currentFile);

		if (!previousFile) {
			new Notice("Daily Note anterior não encontrada.");
			return;
		}

		const previousContent = await this.app.vault.read(previousFile);
		const previousSection = extractSection(
			previousContent,
			this.settings.sectionStart,
			this.settings.sectionEnd
		);

		if (!previousSection.found) {
			new Notice("Marcadores task-tree não encontrados na nota anterior. Nada foi alterado.");
			return;
		}

		const tree = parseMarkdownTree(previousSection.content);
		const openContent = renderTree(tree, "open");
		const doneContent = renderTree(tree, "done");

		if (!openContent.trim()) {
			new Notice("Nenhuma task aberta encontrada na nota anterior.");
			return;
		}

		const currentContent = editor.getValue();
		const currentSection = extractSection(
			currentContent,
			this.settings.sectionStart,
			this.settings.sectionEnd
		);

		if (currentSection.found) {
			editor.setValue(
				currentSection.before +
					"\n\n" +
					openContent.trim() +
					"\n\n" +
					currentSection.after
			);
		} else {
			editor.replaceRange(openContent.trim() + "\n", editor.getCursor());
			new Notice("Marcadores não encontrados na nota atual; conteúdo inserido no cursor.");
		}

		if (updatePreviousNote) {
			const updatedPreviousContent =
				previousSection.before +
				"\n\n" +
				doneContent.trim() +
				"\n\n" +
				previousSection.after;

			await this.app.vault.modify(previousFile, updatedPreviousContent);
			new Notice("Rollover concluído e nota anterior atualizada.");
		} else {
			new Notice("Rollover concluído. Nota anterior não foi alterada.");
		}
	}

	private async rolloverDryRun(editor: Editor, view: MarkdownView) {
		const currentFile = view.file;

		if (!currentFile) {
			new Notice("Nenhuma Daily Note ativa encontrada.");
			return;
		}

		const previousFile = this.getPreviousDailyFile(currentFile);

		if (!previousFile) {
			new Notice("Daily Note anterior não encontrada.");
			return;
		}

		const previousContent = await this.app.vault.read(previousFile);
		const previousSection = extractSection(
			previousContent,
			this.settings.sectionStart,
			this.settings.sectionEnd
		);

		const sourceContent = previousSection.found ? previousSection.content : previousContent;
		const tree = parseMarkdownTree(sourceContent);
		const openContent = renderTree(tree, "open");

		editor.replaceRange(openContent.trim() + "\n", editor.getCursor());
		new Notice("Dry run inserido no cursor. Nota anterior não foi alterada.");
	}

	private getPreviousDailyFile(currentFile: TFile): TFile | null {
		const currentDate = moment(currentFile.basename, this.settings.dateFormat, true);

		if (!currentDate.isValid()) {
			new Notice(`Nome da nota atual não bate com o formato ${this.settings.dateFormat}.`);
			return null;
		}

		const previousName = currentDate.clone().subtract(1, "day").format(this.settings.dateFormat);
		const folder = this.settings.dailyFolder.replace(/^\/+|\/+$/g, "");
		const previousPath = folder ? `${folder}/${previousName}.md` : `${previousName}.md`;

		const file = this.app.vault.getAbstractFileByPath(previousPath);

		if (file instanceof TFile) {
			return file;
		}

		return null;
	}
}

function extractSection(content: string, startMarker: string, endMarker: string): ExtractedSection {
	const start = content.indexOf(startMarker);
	const end = content.indexOf(endMarker);

	if (start === -1 || end === -1 || end <= start) {
		return {
			found: false,
			before: "",
			content,
			after: "",
		};
	}

	const contentStart = start + startMarker.length;

	return {
		found: true,
		before: content.slice(0, contentStart),
		content: content.slice(contentStart, end),
		after: content.slice(end),
	};
}

function parseMarkdownTree(markdown: string): MarkdownNode {
	const root = createNode("", "root");
	const headingStack: MarkdownNode[] = [root];
	const listStack: MarkdownNode[] = [];
	let lastNode = root;

	const lines = markdown.split(/\r?\n/);

	for (const line of lines) {
		if (!line.trim()) {
			continue;
		}

		const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);

		if (headingMatch) {
			const level = headingMatch[1].length;

			while (
				headingStack.length > 1 &&
				headingStack[headingStack.length - 1].headingLevel >= level
			) {
				headingStack.pop();
			}

			const node = createNode(line, "heading");
			node.headingLevel = level;

			headingStack[headingStack.length - 1].children.push(node);
			headingStack.push(node);
			listStack.length = 0;
			lastNode = node;

			continue;
		}

		const listMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);

		if (listMatch) {
			const indent = countIndentColumns(listMatch[1]);

			while (
				listStack.length > 0 &&
				listStack[listStack.length - 1].indent >= indent
			) {
				listStack.pop();
			}

			const parent =
				listStack.length > 0
					? listStack[listStack.length - 1]
					: headingStack[headingStack.length - 1];

			const node = createNode(line, "list");
			node.indent = indent;

			parent.children.push(node);
			listStack.push(node);
			lastNode = node;

			continue;
		}

		const node = createNode(line, "text");
		lastNode.children.push(node);
		lastNode = node;
	}

	markTaskPresence(root);

	return root;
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

function isOpenTaskLine(line: string): boolean {
	return /^\s*[-*+]\s+\[\s\]\s+/.test(line);
}

function isDoneTaskLine(line: string): boolean {
	return /^\s*[-*+]\s+\[[xX]\]\s+/.test(line);
}

function markTaskPresence(node: MarkdownNode) {
	node.hasOpenTask = node.isOpenTask;
	node.hasDoneTask = node.isDoneTask;

	for (const child of node.children) {
		markTaskPresence(child);

		node.hasOpenTask = node.hasOpenTask || child.hasOpenTask;
		node.hasDoneTask = node.hasDoneTask || child.hasDoneTask;
	}
}

function renderTree(root: MarkdownNode, mode: "open" | "done"): string {
	const lines: string[] = [];

	visit(root, false, false);

	return tidyMarkdown(lines);

	function visit(node: MarkdownNode, insideOpenTask: boolean, insideDoneTask: boolean) {
		const nextInsideOpenTask = insideOpenTask || node.isOpenTask;
		const nextInsideDoneTask = insideDoneTask || node.isDoneTask;

		for (const child of node.children) {
			if (!shouldKeep(child, mode, nextInsideOpenTask, nextInsideDoneTask)) {
				continue;
			}

			lines.push(child.line);
			visit(child, nextInsideOpenTask, nextInsideDoneTask);
		}
	}
}

function shouldKeep(
	node: MarkdownNode,
	mode: "open" | "done",
	insideOpenTask: boolean,
	insideDoneTask: boolean
): boolean {
	if (mode === "open") {
		if (node.hasOpenTask) {
			return true;
		}

		// Mantém detalhes de uma task aberta, como subtópicos ou links explicativos.
		if (insideOpenTask && !node.isDoneTask) {
			return true;
		}

		return false;
	}

	if (mode === "done") {
		if (node.hasDoneTask) {
			return true;
		}

		// Mantém detalhes de uma task concluída, mas não carrega subtasks abertas.
		if (insideDoneTask && !node.isOpenTask) {
			return true;
		}

		return false;
	}

	return false;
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

	return output
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

class DailyTaskTreeSettingTab extends PluginSettingTab {
	plugin: DailyTaskTreeRolloverPlugin;

	constructor(app: App, plugin: DailyTaskTreeRolloverPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Daily notes folder")
			.setDesc("Folder where your daily notes are stored. Leave empty if they are in the vault root.")
			.addText((text) =>
				text
					.setPlaceholder("Daily")
					.setValue(this.plugin.settings.dailyFolder)
					.onChange(async (value) => {
						this.plugin.settings.dailyFolder = value.trim();
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Daily note date format")
			.setDesc("Format used in daily note filenames.")
			.addText((text) =>
				text
					.setPlaceholder("YYYY-MM-DD")
					.setValue(this.plugin.settings.dateFormat)
					.onChange(async (value) => {
						this.plugin.settings.dateFormat = value.trim() || "YYYY-MM-DD";
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Start marker")
			.addText((text) =>
				text
					.setValue(this.plugin.settings.sectionStart)
					.onChange(async (value) => {
						this.plugin.settings.sectionStart = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("End marker")
			.addText((text) =>
				text
					.setValue(this.plugin.settings.sectionEnd)
					.onChange(async (value) => {
						this.plugin.settings.sectionEnd = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Update previous note by default")
			.setDesc("When enabled, the normal rollover command also removes open tasks from the previous note.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.updatePreviousNoteByDefault)
					.onChange(async (value) => {
						this.plugin.settings.updatePreviousNoteByDefault = value;
						await this.plugin.saveSettings();
					})
			);
	}
}
