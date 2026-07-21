import {useEffect, useRef} from 'react';
import {idleMs, isVmActive, isVmBusy} from '../lib/vmSession.js';

// 30 minutes of inactivity before we reclaim a forgotten VM. Overridable via
// DAOTUI_IDLE_MS (milliseconds) so the watchdog can be exercised quickly in testing.
const DEFAULT_IDLE_MS = 30 * 60 * 1000;
const CHECK_INTERVAL_MS = 15 * 1000;

function idleThresholdMs(): number {
	const override = Number(process.env['DAOTUI_IDLE_MS']);
	return Number.isFinite(override) && override > 0 ? override : DEFAULT_IDLE_MS;
}

/**
 * Fire `onIdle` exactly once when the app has sat idle past the threshold with the
 * VM up (`isVmActive`) and no VM operation in flight (`!isVmBusy`) — the "a student
 * walked away and left the GPU billing" case. The busy guard means a long
 * transcription, which can run minutes without a keystroke, never trips it.
 */
export function useIdleWatchdog(onIdle: () => void): void {
	const firedRef = useRef(false);
	useEffect(() => {
		const threshold = idleThresholdMs();
		const timer = setInterval(() => {
			if (firedRef.current) return;
			if (idleMs() >= threshold && isVmActive() && !isVmBusy()) {
				firedRef.current = true;
				clearInterval(timer);
				onIdle();
			}
		}, CHECK_INTERVAL_MS);
		return () => clearInterval(timer);
	}, [onIdle]);
}
