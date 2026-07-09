import { App, PluginSettingTab, Setting } from "obsidian";
import type DailyTaskTreeRolloverPlugin from "./main";

export interface DailyTaskTreeSettings {
	dailyFolder: string;
	dateFormat: string;
	sectionStart: string;
	sectionEnd: string;
	updatePreviousNoteByDefault: boolean;
	requireLatestNoteIsToday: boolean;
	autoRolloverOnDailyNoteCreate: boolean;
	autoRolloverDelayMs: number;
}

export const DEFAULT_SETTINGS: DailyTaskTreeSettings = {
	dailyFolder: "Daily",
	dateFormat: "YYYY-MM-DD",
	sectionStart: "<!-- task-tree:start -->",
	sectionEnd: "<!-- task-tree:end -->",
	updatePreviousNoteByDefault: false,
	requireLatestNoteIsToday: true,
	autoRolloverOnDailyNoteCreate: false,
	autoRolloverDelayMs: 1000,
};

export class DailyTaskTreeSettingTab extends PluginSettingTab {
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
			.setDesc("Folder where daily notes are stored. Leave empty for the vault root.")
			.addText((text) =>
				text
					.setPlaceholder("Daily")
					.setValue(this.plugin.settings.dailyFolder)
					.onChange(async (value) => {
						this.plugin.settings.dailyFolder = value.trim();
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Daily note date format")
			.setDesc("Date format used by daily note filenames.")
			.addText((text) =>
				text
					.setPlaceholder("YYYY-MM-DD")
					.setValue(this.plugin.settings.dateFormat)
					.onChange(async (value) => {
						this.plugin.settings.dateFormat = value.trim() || DEFAULT_SETTINGS.dateFormat;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Start marker")
			.addText((text) =>
				text
					.setValue(this.plugin.settings.sectionStart)
					.onChange(async (value) => {
						this.plugin.settings.sectionStart = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("End marker")
			.addText((text) =>
				text
					.setValue(this.plugin.settings.sectionEnd)
					.onChange(async (value) => {
						this.plugin.settings.sectionEnd = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Update previous note by default")
			.setDesc("The normal rollover command also updates the source note.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.updatePreviousNoteByDefault)
					.onChange(async (value) => {
						this.plugin.settings.updatePreviousNoteByDefault = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Require latest daily note to be today")
			.setDesc("Abort rollover unless the latest valid daily note is dated today.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.requireLatestNoteIsToday)
					.onChange(async (value) => {
						this.plugin.settings.requireLatestNoteIsToday = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Auto rollover when a daily note is created")
			.setDesc("Run rollover automatically after creating the latest valid daily note.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.autoRolloverOnDailyNoteCreate)
					.onChange(async (value) => {
						this.plugin.settings.autoRolloverOnDailyNoteCreate = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Auto rollover delay")
			.setDesc("Milliseconds to wait after a daily note is created.")
			.addText((text) =>
				text
					.setPlaceholder("1000")
					.setValue(String(this.plugin.settings.autoRolloverDelayMs))
					.onChange(async (value) => {
						const parsed = Number.parseInt(value, 10);
						this.plugin.settings.autoRolloverDelayMs = Number.isFinite(parsed)
							? Math.max(0, parsed)
							: DEFAULT_SETTINGS.autoRolloverDelayMs;
						await this.plugin.saveSettings();
					}),
			);
	}
}
