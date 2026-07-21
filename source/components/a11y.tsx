import React from 'react';
import {Box, Static, Text, useIsScreenReaderEnabled} from 'ink';
import Spinner from 'ink-spinner';

// Re-exported so screens import their screen-reader awareness from one place.
export {useIsScreenReaderEnabled};

/**
An in-progress line: an animated spinner followed by a label for sighted users,
just the label for screen readers.

An animated spinner rewrites a character every frame, and Ink re-announces its
whole accessibility buffer on each change — so a spinner reads as a stream of
noise and keeps re-announcing the line it sits on. Dropping it in screen-reader
mode lets the label speak once and stay quiet until it actually changes.
*/
export function Working({label}: {label: string}) {
	const screenReader = useIsScreenReaderEnabled();
	if (screenReader) return <Text>{label}</Text>;
	return (
		<Text>
			<Spinner type="dots" /> {label}
		</Text>
	);
}

/**
Announce a block of static content (a title, instructions) to a screen reader
exactly once.

Ink re-emits and rewrites its whole accessibility buffer on every render, so
anything in the normal render tree is re-announced each time a sibling's dynamic
text updates. `<Static>` commits its output once, above the live region, and
never repaints it — so a screen reader reads it a single time while the live
status below keeps updating on its own.

For sighted users (screen-reader mode off) this is a passthrough: the children
render exactly where they sit, keeping the bordered layout unchanged. Only one
`<Static>` is supported per tree, which is fine here because the wizard and
workflow mount a single step at a time.
*/
export function AnnounceOnce({children}: {children: React.ReactNode}) {
	const screenReader = useIsScreenReaderEnabled();
	if (!screenReader) return <>{children}</>;
	return (
		<Static items={[0]}>
			{() => (
				<Box key="announce-once" flexDirection="column">
					{children}
				</Box>
			)}
		</Static>
	);
}
