/** One active session mutation. Busy work is rejected, never queued for later. */
export function createSessionGate({onBusyChange = () => {}} = {}) {
  if (typeof onBusyChange !== 'function') throw new TypeError('A busy-state callback is required.');
  let active = false;
  return {
    get busy() { return active; },
    async run(work) {
      if (active) {
        const error = new Error('Another chronicle operation is still in progress.');
        error.code = 'SESSION_BUSY';
        throw error;
      }
      if (typeof work !== 'function') throw new TypeError('A session operation is required.');
      active = true;
      try {
        // Disable conflicting controls before work starts, including an
        // automatic save that begins while the player is still in camp.
        onBusyChange(true);
        return await work();
      }
      finally {
        active = false;
        onBusyChange(false);
      }
    }
  };
}

/** Publish the durable local replacement, including a pending desktop file warning.
 * Omit save only when load itself completes an atomic recovery or takeover.
 * Call inside the shared session gate so no old-state work can overlap it.
 */
export async function commitReplacement({load, save, publish}) {
  if (typeof load !== 'function' || typeof publish !== 'function' ||
      (save !== undefined && typeof save !== 'function')) {
    throw new TypeError('Replacement requires load and publish functions, and an optional save function.');
  }
  let candidate, fileProblem = '';
  try {
    candidate = await load();
    if (save) await save(candidate);
  } catch (error) {
    // Publishing the old campaign here would allow the next autosave to
    // overwrite the chronicle the store has already committed.
    if (error?.code !== 'SAVE_FILE_UNAVAILABLE' || !error.committedState) throw error;
    candidate = error.committedState;
    fileProblem = error.message;
  }
  await publish(candidate, fileProblem);
  return candidate;
}
