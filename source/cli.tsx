import {render} from 'ink';
import App from './app.js';
import {loadConfig} from './config/store.js';
import {ensureVmDeallocated, isVmRunning} from './lib/azure.js';
import {isVmActive, markVmActive} from './lib/vmSession.js';
import {ensureScreenReaderPreference} from './lib/screenReaderPrompt.js';

// Screen-reader mode: `--screen-reader`/`-s` and `INK_SCREEN_READER=true` are
// one-off overrides for testing; the persisted config answer (asked once via
// ensureScreenReaderPreference, before Ink mounts) is what makes it stick across
// launches without the user having to remember a flag every time. When on, Ink
// emits a linear, border-free text stream instead of the bordered TUI so a
// screen reader reads clean text (see source/components/a11y.tsx) — critically,
// this also means the box-drawing border characters are never even drawn, so
// there's nothing for the screen reader to read there.
const cliOverride =
	process.argv.includes('--screen-reader') || process.argv.includes('-s');
const screenReader = cliOverride || (await ensureScreenReaderPreference());

// `exitOnCtrlC: false` hands Ctrl+C to our own root handler (App) instead of
// letting Ink hard-exit with no cleanup — every way out of the app funnels through
// the single deallocation site below.
const {waitUntilExit, unmount} = render(<App />, {
	exitOnCtrlC: false,
	...(screenReader ? {isScreenReaderEnabled: true} : {}),
});

// Adopt a VM left running by a previous (crashed) session so the next exit reclaims
// it too. Fire-and-forget: it typically resolves long before the user navigates and
// quits, and the deallocation site is a no-op if it hasn't marked active yet.
void (async () => {
	try {
		if (await isVmRunning(loadConfig())) markVmActive();
	} catch {
		// No Azure access / probe failed — nothing to adopt.
	}
})();

// Terminal close (SIGHUP) and kill (SIGTERM) are real signals unaffected by Ink's
// raw-mode input, so they arrive here. Unmounting resolves waitUntilExit() below,
// routing them through the same cleanup as Quit/Ctrl+C. (SIGINT is a harmless
// backstop; in raw mode Ctrl+C reaches App as a keystroke, not this handler.)
for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) {
	process.on(signal, () => {
		try {
			unmount();
		} catch {
			// Already torn down.
		}
	});
}

// Ink has fully torn down by the time this resolves, so plain stdout works and the
// `az` deallocate won't fight the TUI for the terminal.
await waitUntilExit();
try {
	if (isVmActive()) process.stdout.write('Deallocating VM…\n');
	await ensureVmDeallocated(loadConfig());
} catch {
	// Best-effort: the detached `--no-wait` request may already be in flight.
}
process.exit(0);
