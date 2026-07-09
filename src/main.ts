import { Notice, Plugin, TFile } from "obsidian";
import { DEFAULT_SETTINGS, DailyTaskTreeSettingTab } from "./settings";
import type { DailyTaskTreeSettings } from "./settings";
import {
	dryRunLatestDailyPair,
	isLatestDailyNote,
	isValidDailyNote,
	rolloverLatestDailyPair,
} from "./rollover";

export default class DailyTaskTreeRolloverPlugin extends Plugin {
	settings!: DailyTaskTreeSettings;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addCommand({
			id: "rollover-latest-daily-note-pair",
			name: "Rollover latest daily note pair",
			callback: async () => {
				await this.rollover(this.settings.updatePreviousNoteByDefault);
			},
		});

		this.addCommand({
			id: "rollover-latest-daily-note-pair-and-update-source",
			name: "Rollover latest daily note pair and update source",
			callback: async () => {
				await this.rollover(true);
			},
		});

		this.addCommand({
			id: "dry-run-copy-rollover-result-to-clipboard",
			name: "Dry run: copy rollover result to clipboard",
			callback: async () => {
				await this.copyDryRunToClipboard();
			},
		});

		this.registerEvent(
			this.app.vault.on("create", (file) => {
				this.handleCreatedFile(file);
			}),
		);

		this.addSettingTab(new DailyTaskTreeSettingTab(this.app, this));
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	private async rollover(updateSource: boolean): Promise<void> {
		await rolloverLatestDailyPair(this.app.vault, this.settings, updateSource);
	}

	private async copyDryRunToClipboard(): Promise<void> {
		const result = await dryRunLatestDailyPair(this.app.vault, this.settings);

		if (!result) {
			return;
		}

		try {
			await navigator.clipboard.writeText(result.openContent.trim());
		} catch {
			new Notice("Could not copy rollover result to clipboard.");
			return;
		}

		new Notice(
			`Copied rollover result from ${result.source.basename} to clipboard. Destination would be ${result.destination.basename}.`,
		);
	}

	private handleCreatedFile(file: unknown): void {
		if (!this.settings.autoRolloverOnDailyNoteCreate) {
			return;
		}

		if (!(file instanceof TFile) || !isValidDailyNote(file, this.settings)) {
			return;
		}

		const timeout = window.setTimeout(() => {
			void this.runAutoRolloverForCreatedFile(file);
		}, this.settings.autoRolloverDelayMs);
		this.register(() => window.clearTimeout(timeout));
	}

	private async runAutoRolloverForCreatedFile(file: TFile): Promise<void> {
		if (!isLatestDailyNote(this.app.vault, file, this.settings)) {
			return;
		}

		await rolloverLatestDailyPair(
			this.app.vault,
			this.settings,
			this.settings.updatePreviousNoteByDefault,
		);
	}
}
