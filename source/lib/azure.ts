import {execa} from 'execa';
import type {DaoConfig} from '../config/store.js';
import {probeConnection, type ConnectionProbe} from './ssh.js';
import {
	beginVmOp,
	clearVmActive,
	endVmOp,
	isVmActive,
	markVmActive,
} from './vmSession.js';

const SSH_POLL_INTERVAL_MS = 3000;
const SSH_READY_TIMEOUT_MS = 5 * 60 * 1000;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** True if the `az` CLI is on PATH and runnable. */
export async function isAzInstalled(): Promise<boolean> {
	try {
		const result = await execa('az', ['version'], {reject: false});
		return result.exitCode === 0;
	} catch {
		return false;
	}
}

/** True if `az` has an authenticated account (`az account show` succeeds). */
export async function isLoggedIn(): Promise<boolean> {
	try {
		const result = await execa('az', ['account', 'show'], {reject: false});
		return result.exitCode === 0;
	} catch {
		return false;
	}
}

// --- Workflow-phase mirror upload.sh / download.sh `az` calls. ---

/** True if the VM's power state is already `running`. */
export async function isVmRunning(config: DaoConfig): Promise<boolean> {
	const result = await execa(
		'az',
		[
			'vm',
			'get-instance-view',
			'-g',
			config.azure.resourceGroup,
			'-n',
			config.azure.vmName,
			'--query',
			"instanceView.statuses[?starts_with(code, 'PowerState/')].code | [0]",
			'-o',
			'tsv',
		],
		{reject: false},
	);
	return result.stdout.trim() === 'PowerState/running';
}

/**
 * Start the VM (if needed) and poll SSH until the VM actually answers, returning
 * the final classified probe: `ok` (up and our key is authorized), `unauthorized`
 * (up but the key isn't authorized yet), or — on timeout — the last `unreachable`
 * probe. `onStatus` surfaces sub-progress so the UI shows what it's waiting on
 * rather than a blank spinner. Callers that just need the VM ready to connect
 * (see {@link startVm}) can treat anything but `ok` as a failure; setup uses the
 * distinction to tell "not authorized yet" (expected) from "never came up".
 */
export async function ensureVmReachable(
	config: DaoConfig,
	onStatus: (message: string) => void = () => {},
): Promise<ConnectionProbe> {
	// Counts as an in-flight VM operation so the idle watchdog can't deallocate the
	// VM while we're starting/probing it.
	beginVmOp();
	try {
		// Only try to start the VM when we actually have Azure access.
		if ((await isAzInstalled()) && (await isLoggedIn())) {
			// With Azure access the VM is (or is about to be) up *for us* — mark the
			// session active so any exit path (Quit, Ctrl+C, terminal close, idle)
			// deallocates it. A student without `az` access can't deallocate anyway,
			// so we leave it unmarked in that case.
			markVmActive();
			// Skip the start entirely when the VM is already up (the common case — the
			// VM stays alive until Teardown deallocates it).
			if (!(await isVmRunning(config))) {
				onStatus('Starting VM…');
				// `--no-wait` returns as soon as Azure accepts the request instead of
				// blocking on full ARM completion; we gate on the SSH probe below
				// instead, which is what actually matters for the upload phase.
				await execa('az', [
					'vm',
					'start',
					'--no-wait',
					'-g',
					config.azure.resourceGroup,
					'-n',
					config.azure.vmName,
				]);
			}
		}

		// A VM can report `running` before sshd is accepting connections, so poll the
		// real SSH probe until it stops being `unreachable` (ok or a definitive
		// key-rejection) or we time out.
		const target = {
			host: config.vm.host,
			username: config.vm.username,
			privateKeyPath: config.vm.privateKeyPath,
		};
		onStatus('Waiting for the VM to accept connections…');
		const deadline = Date.now() + SSH_READY_TIMEOUT_MS;
		let probe = await probeConnection(target);
		while (!probe.ok && probe.reason === 'unreachable' && Date.now() < deadline) {
			await sleep(SSH_POLL_INTERVAL_MS);
			probe = await probeConnection(target);
		}
		return probe;
	} finally {
		endVmOp();
	}
}

/**
 * Start the VM (if needed) and return only once it actually accepts SSH — the
 * real signal that the next phase (`upload`) can connect. Throws with an
 * actionable message if the VM rejects our key or never becomes reachable.
 */
export async function startVm(
	config: DaoConfig,
	onStatus: (message: string) => void = () => {},
): Promise<void> {
	const probe = await ensureVmReachable(config, onStatus);
	if (probe.ok) return;
	// The VM answered but rejected the key — polling won't authorize it, so fail
	// fast with an actionable message instead of waiting out the timeout.
	if (probe.reason === 'unauthorized') {
		throw new Error(
			`The VM rejected your SSH key — it isn't authorized on the VM yet. ` +
				`Re-run setup to re-authorize it. (${probe.detail})`,
		);
	}
	throw new Error('VM did not become reachable over SSH in time.');
}

/**
 * Deallocate the VM to save cost, and clear the session-active flag so later exit
 * paths don't redundantly deallocate. `noWait` issues `az vm deallocate --no-wait`
 * (Azure accepts the request in ~1s and finishes teardown server-side) and detaches
 * the child so the request still lands even if our process is being torn down — the
 * exit paths use this; Teardown calls it blocking for its confirmed "✓ deallocated"
 * UI.
 */
export async function deallocateVm(
	config: DaoConfig,
	opts: {noWait?: boolean} = {},
): Promise<void> {
	// Clear first: once we've committed to deallocating, the session is no longer
	// holding the VM, so a concurrent exit path shouldn't fire a second deallocate.
	clearVmActive();
	const args = [
		'vm',
		'deallocate',
		'-g',
		config.azure.resourceGroup,
		'-n',
		config.azure.vmName,
	];
	if (opts.noWait) {
		args.push('--no-wait');
		// Detach + unref so a terminal-close (SIGHUP) that kills our process group
		// doesn't take the deallocate request down with it before Azure accepts it.
		const child = execa('az', args, {detached: true, stdio: 'ignore'});
		child.unref();
		await child;
		return;
	}
	await execa('az', args);
}

/**
 * Idempotent exit-path deallocation: a no-op unless the VM is active this session,
 * otherwise a fast `--no-wait` deallocate. Called from the single cleanup site in
 * cli.tsx after Ink tears down, so Quit / Ctrl+C / terminal close / idle timeout all
 * reclaim the VM without each needing their own teardown logic.
 */
export async function ensureVmDeallocated(config: DaoConfig): Promise<void> {
	if (!isVmActive()) return;
	await deallocateVm(config, {noWait: true});
}
