// Process-wide VM lifecycle state, kept in one place so every exit path (Quit,
// Ctrl+C, terminal close, idle timeout) can decide whether the VM still needs to
// be deallocated without threading state through React. Lives in its own module
// so both azure.ts and ssh.ts can import it without a cycle (azure.ts already
// imports ssh.ts).

// True when the VM is up *because of / for* us this session and hasn't been
// deallocated yet. Set once we start or confirm the VM (with Azure access), and
// cleared the moment we issue a deallocate. Gates the exit-path deallocation so
// quitting a session that never touched the VM is an instant no-op.
let active = false;

// Count of in-flight VM operations (upload/transcribe/download/cleanup/read). The
// idle watchdog checks this so it never deallocates the VM out from under a
// running transcription, which can go minutes without a keystroke.
let busyCount = 0;

// Timestamp of the last user activity (keystroke) or VM-operation completion. The
// idle watchdog measures inactivity against this. Stamped on op end too, so a long
// job finishing doesn't immediately look "idle" against a pre-job keystroke.
let lastActivityAt = Date.now();

export function markVmActive(): void {
	active = true;
}

export function clearVmActive(): void {
	active = false;
}

export function isVmActive(): boolean {
	return active;
}

export function beginVmOp(): void {
	busyCount++;
}

export function endVmOp(): void {
	busyCount = Math.max(0, busyCount - 1);
	// Completing an operation counts as activity so the watchdog gives the user a
	// fresh idle window to look at the result.
	stampActivity();
}

export function isVmBusy(): boolean {
	return busyCount > 0;
}

export function stampActivity(): void {
	lastActivityAt = Date.now();
}

/** Milliseconds since the last keystroke or completed VM operation. */
export function idleMs(): number {
	return Date.now() - lastActivityAt;
}
