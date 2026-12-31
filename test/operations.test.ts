// SPDX-License-Identifier: MIT
import { EventEmitter } from "node:events";
import { SecurityClass } from "@zwave-js/core";
import { InclusionState, type ZWaveController } from "zwave-js";
import { describe, expect, it, vi } from "vitest";
import { exclude, include } from "../src/operations.js";

type InclusionOptions = {
  userCallbacks: {
    grantSecurityClasses(request: { securityClasses: number[] }): Promise<unknown>;
    validateDSKAndEnterPIN(): Promise<unknown>;
    abort(): void;
  };
};

function fake() {
  const c = Object.assign(new EventEmitter(), {
    beginExclusion: vi.fn(async () => true),
    stopExclusion: vi.fn(async () => true),
    beginInclusion: vi.fn(async (_options: InclusionOptions) => true),
    stopInclusion: vi.fn(async () => true),
  });
  // Only the members used by operations.ts are faked
  return c as typeof c & ZWaveController;
}
const signal = () => new AbortController().signal;
const tick = () => new Promise((r) => setImmediate(r));

describe("exclude", () => {
  it("finishes when the controller goes idle and removes listeners", async () => {
    const c = fake();
    const ready = vi.fn();
    const p = exclude(c, 1000, signal(), ready);
    await tick();
    c.emit("inclusion state changed", InclusionState.Excluding);
    c.emit("inclusion state changed", InclusionState.Idle);
    await p;
    expect(ready).toHaveBeenCalled();
    expect(c.eventNames()).toEqual([]);
  });

  it("reports a failure", async () => {
    const c = fake();
    const p = exclude(c, 1000, signal(), () => {});
    c.emit("exclusion failed");
    await expect(p).rejects.toThrow("Exclusion failed");
  });

  it("stops the controller on timeout", async () => {
    const c = fake();
    await expect(exclude(c, 1, signal(), () => {})).rejects.toThrow("Timed out");
    expect(c.stopExclusion).toHaveBeenCalled();
  });

  it("waits for the controller to stop before returning", async () => {
    const c = fake();
    let stopped = false;
    c.stopExclusion.mockImplementation(async () => {
      await tick();
      stopped = true;
      return true;
    });
    await expect(exclude(c, 1, signal(), () => {})).rejects.toThrow("Timed out");
    expect(stopped).toBe(true);
  });

  it("stops the controller when canceled", async () => {
    const c = fake();
    const abort = new AbortController();
    const p = exclude(c, 1000, abort.signal, () => {});
    abort.abort();
    await expect(p).rejects.toThrow("Canceled");
    expect(c.stopExclusion).toHaveBeenCalled();
  });

  it("does not start when already canceled", async () => {
    const c = fake();
    await expect(exclude(c, 1000, AbortSignal.abort(), () => {})).rejects.toThrow();
    expect(c.beginExclusion).not.toHaveBeenCalled();
  });

  it("fails when the controller is busy", async () => {
    const c = fake();
    c.beginExclusion.mockResolvedValue(false);
    await expect(exclude(c, 1000, signal(), () => {})).rejects.toThrow("busy");
  });
});

describe("include", () => {
  it("returns the added node, even though idle is reported first", async () => {
    const c = fake();
    const p = include(c, 1000, signal(), () => {});
    await tick();
    c.emit("inclusion state changed", InclusionState.Busy);
    c.emit("inclusion state changed", InclusionState.Idle);
    c.emit("node added", { id: 2 });
    await expect(p).resolves.toEqual({ node: { id: 2 }, requested: [] });
  });

  it("grants only S2 Unauthenticated", async () => {
    const c = fake();
    const p = include(c, 1000, signal(), () => {});
    const callbacks = c.beginInclusion.mock.calls[0][0].userCallbacks;
    await expect(callbacks.grantSecurityClasses({ securityClasses: [0, 2] })).resolves.toEqual({
      securityClasses: [SecurityClass.S2_Unauthenticated],
      clientSideAuth: false,
    });
    await expect(callbacks.validateDSKAndEnterPIN()).resolves.toBe(false);
    expect(callbacks.abort()).toBeUndefined();
    c.emit("node added", {});
    await expect(p).resolves.toMatchObject({ requested: [0, 2] });
  });

  it("fails when no device is added", async () => {
    const c = fake();
    const p = include(c, 1000, signal(), () => {});
    c.emit("inclusion state changed", InclusionState.Idle);
    await expect(p).rejects.toThrow("without adding");
  });

  it("reports a failure", async () => {
    const c = fake();
    const p = include(c, 1000, signal(), () => {});
    c.emit("inclusion failed");
    await expect(p).rejects.toThrow("Inclusion failed");
  });

  it("stops the controller on timeout", async () => {
    const c = fake();
    await expect(include(c, 1, signal(), () => {})).rejects.toThrow("Timed out");
    expect(c.stopInclusion).toHaveBeenCalled();
  });
});
