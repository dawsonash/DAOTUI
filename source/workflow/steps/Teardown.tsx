import {useEffect, useState} from 'react';
import {Box, Text, useInput} from 'ink';
import {AnnounceOnce, Working} from '../../components/a11y.js';
import type {DaoConfig} from '../../config/store.js';
import {deallocateVm} from '../../lib/azure.js';
import {cleanupRemote} from '../../lib/ssh.js';

type Props = {
	config: DaoConfig;
	inputName: string;
	outputName: string;
	jsonName: string;
	onDone: () => void;
};

type Status =
	| {state: 'running'}
	// Deallocation itself failed — the real failure, since that's what saves cost.
	| {state: 'failed'; message: string}
	// VM deallocated. `cleanupWarning` is set when the best-effort temp-file removal
	// couldn't run (e.g. the VM was already unreachable) — not an error worth alarming.
	| {state: 'done'; cleanupWarning?: string};

// Final phase of the transcribe flow: now that the transcript is downloaded and
// QC review is finished, remove the uploaded input + transcript from the VM and
// deallocate it. Deferred to here (rather than RunTranscription) so the VM stays
// alive while Result/ReviewWords read the confidence JSON and transcript over ssh.
export default function Teardown({
	config,
	inputName,
	outputName,
	jsonName,
	onDone,
}: Props) {
	const [status, setStatus] = useState<Status>({state: 'running'});

	async function run() {
		setStatus({state: 'running'});
		// Cleanup is best-effort: deleting the ephemeral temp files needs a reachable
		// VM, but deallocation (the cost-saving action) does not. A cleanup failure —
		// typically the VM already being unreachable — must NOT block deallocation, so
		// we record it as a warning and press on to deallocate regardless.
		let cleanupWarning: string | undefined;
		try {
			await cleanupRemote(config, inputName, outputName, jsonName);
		} catch (error) {
			cleanupWarning = error instanceof Error ? error.message : String(error);
		}
		try {
			await deallocateVm(config);
			setStatus({state: 'done', cleanupWarning});
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			setStatus({state: 'failed', message});
		}
	}

	useEffect(() => {
		void run();
	}, []);

	useInput((input, key) => {
		if (status.state === 'running') return;
		if (status.state === 'failed' && input === 'r') {
			void run();
			return;
		}
		if (key.return) onDone();
	});

	if (status.state === 'running') {
		return (
			<Box borderStyle="round" padding={1}>
				<Working label="Cleaning up and deallocating the VM…" />
			</Box>
		);
	}

	if (status.state === 'failed') {
		return (
			<Box flexDirection="column" borderStyle="round" padding={1}>
				<AnnounceOnce>
					<Text bold color="red">
						Could not deallocate the VM
					</Text>
					<Box marginTop={1}>
						<Text color="red">{status.message}</Text>
					</Box>
				</AnnounceOnce>
				<Box marginTop={1}>
					<Text dimColor>
						Check the VM in the Azure portal to avoid being billed. Press r to
						retry · Enter to return to the menu
					</Text>
				</Box>
			</Box>
		);
	}

	return (
		<Box flexDirection="column" borderStyle="round" padding={1}>
			<AnnounceOnce>
				<Text bold color="green">
					✓ VM deallocated
				</Text>
				{status.cleanupWarning ? (
					<Box marginTop={1}>
						<Text dimColor>
							Couldn&apos;t remove the temporary files on the VM (it was
							unreachable), but it&apos;s deallocated so you aren&apos;t billed.
						</Text>
					</Box>
				) : null}
			</AnnounceOnce>
			<Box marginTop={1}>
				<Text dimColor>Press Enter to return to the menu</Text>
			</Box>
		</Box>
	);
}
