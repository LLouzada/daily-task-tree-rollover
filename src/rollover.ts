import { Notice, TAbstractFile, TFile, Vault, moment } from "obsidian";
import { DailyTaskTreeSettings } from "./settings";
import { parseMarkdownTree, renderTree } from "./markdown-tree";

interface DailyFile {
	file: TFile;
	date: ReturnType<typeof moment>;
}

interface Section {
	found: boolean;
	valid: boolean;
	before: string;
	content: string;
	after: string;
}

export interface RolloverResult {
	source: TFile;
	destination: TFile;
	openContent: string;
	doneContent: string;
}

export async function rolloverLatestDailyPair(
	vault: Vault,
	settings: DailyTaskTreeSettings,
	updateSource: boolean,
): Promise<RolloverResult | null> {
	const pair = findLatestDailyPair(vault, settings);

	if (!pair) {
		return null;
	}

	const { source, destination } = pair;
	const sourceContent = await vault.read(source);
	const destinationContent = await vault.read(destination);
	const sourceSection = extractSection(sourceContent, settings);
	const destinationSection = extractSection(destinationContent, settings);

	if (!sourceSection.valid) {
		new Notice("Source note has invalid task-tree markers.");
		return null;
	}

	if (!destinationSection.valid) {
		new Notice("Destination note has invalid task-tree markers.");
		return null;
	}

	const tree = parseMarkdownTree(sourceSection.found ? sourceSection.content : sourceContent);
	const openContent = renderTree(tree, "open");
	const doneContent = renderTree(tree, "done");

	if (!openContent.trim()) {
		new Notice("No open tasks found in the source daily note.");
		return null;
	}

	if (!destinationSection.found && destinationContent.trim()) {
		new Notice("Destination note has content but no task-tree markers. Nothing was changed.");
		return null;
	}

	await vault.process(destination, (currentContent) =>
		writeDestination(currentContent, openContent, settings),
	);

	if (updateSource) {
		await vault.process(source, (currentContent) => writeSource(currentContent, doneContent, settings));
	}

	new Notice(
		updateSource
			? `Rolled over tasks from ${source.basename} to ${destination.basename} and updated source.`
			: `Rolled over tasks from ${source.basename} to ${destination.basename}.`,
	);

	return {
		source,
		destination,
		openContent,
		doneContent,
	};
}

export async function dryRunLatestDailyPair(
	vault: Vault,
	settings: DailyTaskTreeSettings,
): Promise<RolloverResult | null> {
	const pair = findLatestDailyPair(vault, settings);

	if (!pair) {
		return null;
	}

	const sourceContent = await vault.read(pair.source);
	const sourceSection = extractSection(sourceContent, settings);

	if (!sourceSection.valid) {
		new Notice("Source note has invalid task-tree markers.");
		return null;
	}

	const tree = parseMarkdownTree(sourceSection.found ? sourceSection.content : sourceContent);
	const openContent = renderTree(tree, "open");
	const doneContent = renderTree(tree, "done");

	if (!openContent.trim()) {
		new Notice("No open tasks found in the source daily note.");
		return null;
	}

	return {
		source: pair.source,
		destination: pair.destination,
		openContent,
		doneContent,
	};
}

export function isValidDailyNote(file: TAbstractFile, settings: DailyTaskTreeSettings): file is TFile {
	if (!(file instanceof TFile) || file.extension !== "md") {
		return false;
	}

	if (!isInDailyFolder(file, settings.dailyFolder)) {
		return false;
	}

	return moment(file.basename, settings.dateFormat, true).isValid();
}

export function isLatestDailyNote(
	vault: Vault,
	file: TFile,
	settings: DailyTaskTreeSettings,
): boolean {
	const dailyFiles = getSortedDailyFiles(vault, settings);
	const latest = dailyFiles[dailyFiles.length - 1];

	return latest?.file.path === file.path;
}

function findLatestDailyPair(
	vault: Vault,
	settings: DailyTaskTreeSettings,
): { source: TFile; destination: TFile } | null {
	const dailyFiles = getSortedDailyFiles(vault, settings);

	if (dailyFiles.length < 2) {
		new Notice("At least two valid daily notes are required for rollover.");
		return null;
	}

	const destination = dailyFiles[dailyFiles.length - 1];
	const source = dailyFiles[dailyFiles.length - 2];

	if (!destination || !source) {
		new Notice("Could not identify the latest daily note pair.");
		return null;
	}

	if (settings.requireLatestNoteIsToday && !destination.date.isSame(moment(), "day")) {
		new Notice(`Latest daily note is ${destination.file.basename}, not today.`);
		return null;
	}

	return {
		source: source.file,
		destination: destination.file,
	};
}

function getSortedDailyFiles(vault: Vault, settings: DailyTaskTreeSettings): DailyFile[] {
	return vault
		.getMarkdownFiles()
		.filter((file) => isInDailyFolder(file, settings.dailyFolder))
		.map((file) => ({
			file,
			date: moment(file.basename, settings.dateFormat, true),
		}))
		.filter((dailyFile) => dailyFile.date.isValid())
		.sort((a, b) => a.date.valueOf() - b.date.valueOf());
}

function isInDailyFolder(file: TFile, dailyFolder: string): boolean {
	const folder = normalizeFolder(dailyFolder);

	if (!folder) {
		return !file.path.includes("/");
	}

	return file.path.startsWith(`${folder}/`);
}

function normalizeFolder(folder: string): string {
	return folder.replace(/^\/+|\/+$/g, "");
}

function extractSection(content: string, settings: DailyTaskTreeSettings): Section {
	const start = content.indexOf(settings.sectionStart);
	const end = content.indexOf(settings.sectionEnd);

	if (start === -1 && end === -1) {
		return {
			found: false,
			valid: true,
			before: "",
			content,
			after: "",
		};
	}

	if (start === -1 || end === -1 || end <= start) {
		return {
			found: false,
			valid: false,
			before: "",
			content: "",
			after: "",
		};
	}

	const contentStart = start + settings.sectionStart.length;

	return {
		found: true,
		valid: true,
		before: content.slice(0, contentStart),
		content: content.slice(contentStart, end),
		after: content.slice(end),
	};
}

function writeDestination(
	currentContent: string,
	openContent: string,
	settings: DailyTaskTreeSettings,
): string {
	const section = extractSection(currentContent, settings);

	if (!section.valid || (!section.found && currentContent.trim())) {
		return currentContent;
	}

	if (section.found) {
		return replaceSection(section, openContent);
	}

	return buildMarkedBlock(openContent, settings);
}

function writeSource(
	currentContent: string,
	doneContent: string,
	settings: DailyTaskTreeSettings,
): string {
	const section = extractSection(currentContent, settings);

	if (!section.valid) {
		return currentContent;
	}

	if (section.found) {
		return replaceSection(section, doneContent);
	}

	return doneContent.trim() ? `${doneContent.trim()}\n` : "";
}

function replaceSection(section: Section, content: string): string {
	const body = content.trim();

	return body ? `${section.before}\n\n${body}\n\n${section.after}` : `${section.before}\n\n${section.after}`;
}

function buildMarkedBlock(content: string, settings: DailyTaskTreeSettings): string {
	const body = content.trim();

	return `${settings.sectionStart}\n\n${body}\n\n${settings.sectionEnd}\n`;
}
