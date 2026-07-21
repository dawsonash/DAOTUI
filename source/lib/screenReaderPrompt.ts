import {createInterface} from 'node:readline/promises';
import {loadConfig, saveConfig} from '../config/store.js';

/**
Ink's `isScreenReaderEnabled` is fixed at the `render()` call and can't change
mid-session, so this has to run as a plain stdin/stdout prompt *before* Ink
mounts — asking inside the Ink-rendered wizard would be one launch too late.

Asked once and persisted, independently of `setupComplete`, so upgrading
installs get asked even though their wizard already ran. Skipped outright on
a non-interactive stdin (piped input, CI) — leaves `screenReaderAsked` false
so a future interactive launch still gets to answer.
*/
export async function ensureScreenReaderPreference(): Promise<boolean> {
	const config = loadConfig();
	if (config.screenReaderAsked) return config.screenReaderMode;
	if (!process.stdin.isTTY) return config.screenReaderMode;

	const rl = createInterface({input: process.stdin, output: process.stdout});
	let answer: string;
	try {
		answer = await rl.question('Are you using a screen reader? [y/N] ');
	} finally {
		rl.close();
	}

	const screenReaderMode = /^y(es)?$/i.test(answer.trim());
	saveConfig({screenReaderAsked: true, screenReaderMode});
	return screenReaderMode;
}
