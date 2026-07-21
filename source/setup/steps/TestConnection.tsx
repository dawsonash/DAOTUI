import {useEffect, useState} from 'react';
import {Box, Text, useInput} from 'ink';
import {AnnounceOnce, Working} from '../../components/a11y.js';
import type {DaoConfig} from '../../config/store.js';
import {ensureVmReachable} from '../../lib/azure.js';

type Props = {
	config: DaoConfig;
	onNext: () => void;
};

type State =
	| {state: 'working'; detail: string}
	// The VM is up and authorized our key — setup fully verified.
	| {state: 'ok'}
	// The VM is up but hasn't authorized our key yet — expected until the admin
	// authorizes it, so we let the student finish setup anyway.
	| {state: 'unauthorized'}
	// Couldn't start or reach the VM at all (az error, or it never came up).
	| {state: 'error'; message: string};

export default function TestConnection({config, onNext}: Props) {
	const [status, setStatus] = useState<State>({
		state: 'working',
		detail: 'Starting VM…',
	});

	async function run() {
		setStatus({state: 'working', detail: 'Starting VM…'});
		try {
			// Power the VM on (if it isn't already) and poll SSH — we can't
			// meaningfully test the connection until the VM is actually up.
			const probe = await ensureVmReachable(config, detail =>
				setStatus({state: 'working', detail}),
			);
			if (probe.ok) setStatus({state: 'ok'});
			else if (probe.reason === 'unauthorized')
				setStatus({state: 'unauthorized'});
			else
				setStatus({
					state: 'error',
					message:
						'The VM did not become reachable in time. It may still be starting.',
				});
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			setStatus({state: 'error', message});
		}
	}

	useEffect(() => {
		void run();
	}, []);

	useInput((input, key) => {
		if (status.state === 'working') return;
		if (input === 'r') void run();
		if (key.return) onNext();
	});

	return (
		<Box flexDirection="column" borderStyle="round" padding={1}>
			<AnnounceOnce>
				<Text bold>Testing VM connection</Text>
			</AnnounceOnce>
			<Box marginTop={1} flexDirection="column">
				{status.state === 'working' ? (
					<Working label={status.detail} />
				) : status.state === 'ok' ? (
					<Text color="green">✓ Connected — your key is authorized.</Text>
				) : status.state === 'unauthorized' ? (
					<>
						<Text color="yellow">
							! The VM is up but your key isn't authorized yet. This is expected
							until your admin authorizes the key you just sent.
						</Text>
						<Text dimColor>
							Your setup is still saved. Re-run the tool once authorized, and
							your VM is allocated.
						</Text>
					</>
				) : (
					<>
						<Text color="red">✗ {status.message}</Text>
						<Text dimColor>
							Your setup is still saved. You can retry, or re-run the tool later.
						</Text>
					</>
				)}
			</Box>
			<Box marginTop={1}>
				{status.state === 'working' ? null : (
					<Text dimColor>Press Enter to finish · r to retry</Text>
				)}
			</Box>
		</Box>
	);
}
