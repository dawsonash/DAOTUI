import {useEffect, useState} from 'react';
import {Box, Text, useInput} from 'ink';
import {AnnounceOnce, useIsScreenReaderEnabled, Working} from '../../components/a11y.js';
import {
	runPrereqChecks,
	requiredChecksPass,
	type PrereqCheck,
} from '../../lib/prereqs.js';

type Props = {
	onNext: () => void;
};

export default function Prereqs({onNext}: Props) {
	const [checks, setChecks] = useState<PrereqCheck[] | undefined>();
	const [loading, setLoading] = useState(true);
	const screenReader = useIsScreenReaderEnabled();

	async function check() {
		setLoading(true);
		setChecks(await runPrereqChecks());
		setLoading(false);
	}

	useEffect(() => {
		void check();
	}, []);

	const canAdvance = checks ? requiredChecksPass(checks) : false;

	useInput((input, key) => {
		if (loading) return;
		if (input === 'r') void check();
		if (key.return && canAdvance) onNext();
	});

	return (
		<Box flexDirection="column" borderStyle="round" padding={1}>
			<AnnounceOnce>
				<Text bold>Checking prerequisites</Text>
			</AnnounceOnce>
			<Box marginTop={1} flexDirection="column">
				{loading || !checks ? (
					<Working label="Running checks…" />
				) : (
					checks.map(c => {
						// Screen readers: the ✓/✗/! glyph carries the pass/fail meaning, so
						// replace it with a spoken word rather than hiding it.
						if (screenReader) {
							const word = c.ok ? 'pass' : c.required ? 'FAIL' : 'warning';
							return (
								<Box key={c.name} flexDirection="column">
									<Text>
										{word}: {c.label}
									</Text>
									{!c.ok && c.hint ? <Text>{c.hint}</Text> : null}
								</Box>
							);
						}
						return (
							<Box key={c.name} flexDirection="column">
								<Text>
									<Text color={c.ok ? 'green' : c.required ? 'red' : 'yellow'}>
										{c.ok ? '✓' : c.required ? '✗' : '!'}
									</Text>{' '}
									{c.label}
								</Text>
								{!c.ok && c.hint ? (
									<Text dimColor>    {c.hint}</Text>
								) : null}
							</Box>
						);
					})
				)}
			</Box>
			<Box marginTop={1}>
				{loading ? null : canAdvance ? (
					<Text dimColor>Press Enter to continue · r to re-check</Text>
				) : (
					<Text color="red">
						Required tools missing — install them, then press r to re-check.
					</Text>
				)}
			</Box>
		</Box>
	);
}
