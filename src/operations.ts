// SPDX-License-Identifier: MIT
import { SecurityClass } from "@zwave-js/core";
import { InclusionState, InclusionStrategy, type ZWaveController, type ZWaveNode } from "zwave-js";

// Listeners declare different argument types
type Events = Record<string, (...args: never[]) => void>;

const busy = [InclusionState.Including, InclusionState.Excluding, InclusionState.Busy];

/** Runs one controller operation and removes its event listeners when done */
async function run<T>(
  controller: ZWaveController,
  timeoutMs: number,
  signal: AbortSignal,
  events: (done: (value: T) => void, fail: (e: Error) => void) => Events,
  begin: () => Promise<boolean>,
  stop: () => Promise<boolean>,
): Promise<T> {
  signal.throwIfAborted();
  const emitter: NodeJS.EventEmitter = controller as never;
  const result = Promise.withResolvers<T>();
  // The operation can fail while begin() is still pending
  result.promise.catch(() => {});
  const listeners = Object.entries(events(result.resolve, result.reject));
  for (const [name, listener] of listeners) emitter.on(name, listener as () => void);
  let stopping: Promise<unknown> | undefined;
  const cancel = (message: string) => {
    result.reject(new Error(message));
    stopping = stop().catch(() => {});
  };
  const timer = setTimeout(() => cancel("Timed out waiting for the device."), timeoutMs);
  const onAbort = () => cancel("Canceled.");
  signal.addEventListener("abort", onAbort);
  try {
    if (!(await begin())) throw new Error("The controller is busy.");
    return await result.promise;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    for (const [name, listener] of listeners) emitter.off(name, listener as () => void);
    // Leave inclusion or exclusion mode before the caller closes the port
    await stopping;
  }
}

/**
 * Waits for one device to be excluded. A device from another network raises no
 * "node removed" event, so completion is the controller leaving exclusion mode.
 */
export function exclude(
  controller: ZWaveController,
  timeoutMs: number,
  signal: AbortSignal,
  ready: () => void,
): Promise<void> {
  return run<void>(
    controller,
    timeoutMs,
    signal,
    (done, fail) => ({
      "exclusion failed": () => fail(new Error("Exclusion failed.")),
      "inclusion state changed": (state: InclusionState) => {
        if (!busy.includes(state)) done();
      },
    }),
    async () => {
      const started = await controller.beginExclusion();
      if (started) ready();
      return started;
    },
    () => controller.stopExclusion(),
  );
}

/**
 * Includes one device, granting only S2 Unauthenticated so it sends its full key.
 * Also returns the security classes the device asked for.
 */
export function include(
  controller: ZWaveController,
  timeoutMs: number,
  signal: AbortSignal,
  ready: () => void,
): Promise<{ node: ZWaveNode; requested: SecurityClass[] }> {
  let requested: SecurityClass[] = [];
  return run<ZWaveNode>(
    controller,
    timeoutMs,
    signal,
    (done, fail) => ({
      "node added": done,
      "inclusion failed": () => fail(new Error("Inclusion failed.")),
      "inclusion state changed": (state: InclusionState) => {
        // "node added" follows immediately on success
        if (!busy.includes(state)) {
          setImmediate(() => fail(new Error("Inclusion ended without adding a device.")));
        }
      },
    }),
    async () => {
      const started = await controller.beginInclusion({
        strategy: InclusionStrategy.Security_S2,
        userCallbacks: {
          grantSecurityClasses: async (request) => {
            requested = request.securityClasses;
            return {
              securityClasses: [SecurityClass.S2_Unauthenticated],
              clientSideAuth: false,
            };
          },
          validateDSKAndEnterPIN: async () => false,
          abort: () => {},
        },
      });
      if (started) ready();
      return started;
    },
    () => controller.stopInclusion(),
  ).then((node) => ({ node, requested }));
}
