import {useCallback, useState} from 'react';
import {Box, Text, useApp, useInput} from 'ink';
import {isFirstLaunch} from './config/store.js';
import SetupWizard from './setup/SetupWizard.js';
import Home from './components/Home.js';
import {useIdleWatchdog} from './hooks/useIdleWatchdog.js';
import {stampActivity} from './lib/vmSession.js';
import {AnnounceOnce} from './components/a11y.js';

export default function App() {
	const {exit} = useApp();
	// Snapshot first-launch on mount; after the wizard completes we flip to Home
	// without re-reading, so the freshly-saved config routes correctly.
	const [needsSetup, setNeedsSetup] = useState(isFirstLaunch());
	const [idleClosed, setIdleClosed] = useState(false);

	// Root input handler, always mounted: Ctrl+C exits (Ink's built-in exit is
	// disabled in cli.tsx so this routes through the single deallocation site), and
	// every keystroke counts as activity so the idle watchdog never reclaims a VM
	// the user is actively working with.
	useInput((input, key) => {
		if (key.ctrl && input === 'c') {
			exit();
			return;
		}
		stampActivity();
	});

	const handleIdle = useCallback(() => {
		setIdleClosed(true);
		// Show the notice for a beat, then exit — cli.tsx runs the actual --no-wait
		// deallocation once Ink unmounts.
		setTimeout(() => exit(), 5000);
	}, [exit]);

	useIdleWatchdog(handleIdle);

	if (idleClosed) {
		return (
			<Box flexDirection="column" borderStyle="round" padding={1}>
				<AnnounceOnce>
					<Text bold color="yellow">
						VM auto-deallocated after inactivity
					</Text>
					<Box marginTop={1}>
						<Text dimColor>
							The GPU VM was powered off to save cost after 30 minutes idle. Re-run
							daotui to start again.
						</Text>
					</Box>
				</AnnounceOnce>
			</Box>
		);
	}

	if (needsSetup) {
		return <SetupWizard onComplete={() => setNeedsSetup(false)} />;
	}

	return <Home />;
}
