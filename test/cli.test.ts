// SPDX-License-Identifier: MIT
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  ports: ["/dev/tty.a", "/dev/tty.b"],
  answers: [] as string[],
  dsk: undefined as Uint8Array | undefined,
  startError: undefined as Error | undefined,
  calls: [] as string[],
  options: undefined as unknown,
  failLastExclusion: false,
  qrError: undefined as Error | undefined,
}));

vi.mock("../src/qr.js", () => ({
  writeQr: async () => {
    if (mock.qrError) throw mock.qrError;
    return "/work/code.png";
  },
}));

vi.mock("node:readline/promises", () => ({
  createInterface: () => ({
    question: async () => mock.answers.shift() ?? "",
    on: () => {},
    close: () => {},
  }),
}));

vi.mock("zwave-js", async (original) => {
  const { EventEmitter } = await import("node:events");
  const actual = await original<typeof import("zwave-js")>();
  const idle = actual.InclusionState.Idle;
  class Controller extends EventEmitter {
    async beginExclusion() {
      mock.calls.push("exclude");
      const fail = mock.failLastExclusion && mock.calls.includes("include");
      setImmediate(() =>
        fail ? this.emit("exclusion failed") : this.emit("inclusion state changed", idle),
      );
      return true;
    }
    async beginInclusion() {
      mock.calls.push("include");
      setImmediate(() => this.emit("node added", { dsk: mock.dsk }));
      return true;
    }
  }
  class Driver extends EventEmitter {
    static enumerateSerialPorts = async () => mock.ports;
    controller = new Controller();
    constructor(_port: string, options: unknown) {
      super();
      mock.options = options;
    }
    async start() {
      setImmediate(() =>
        mock.startError ? this.emit("error", mock.startError) : this.emit("driver ready"),
      );
    }
    async destroy() {
      mock.calls.push("destroy");
      console.log("driver closed");
    }
  }
  return { ...actual, Driver };
});

const { main, choosePort } = await import("../src/cli.js");
let output: string;

beforeEach(() => {
  output = "";
  const capture = (...args: unknown[]) => {
    output += `${args.join(" ")}\n`;
  };
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
  Object.assign(mock, {
    ports: ["/dev/tty.a", "/dev/tty.b"],
    answers: ["1"],
    // 0x8A3F = 35391
    dsk: new Uint8Array([0x8a, 0x3f, ...new Array(14).fill(0)]),
    startError: undefined,
    calls: [],
    failLastExclusion: false,
    qrError: undefined,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

describe("choosePort", () => {
  const asker = (...answers: string[]) => async () => answers.shift() ?? "";

  it("selects by number after rejecting bad input", async () => {
    await expect(choosePort(asker("", "9", "2"))).resolves.toBe("/dev/tty.b");
    expect(output).toContain("Invalid choice");
  });

  it("accepts a typed path", async () => {
    mock.ports = [];
    await expect(choosePort(asker("/dev/x"))).resolves.toBe("/dev/x");
    expect(output).toContain("none found");
  });
});

describe("main", () => {
  it("excludes, includes, prints the PIN, then excludes", async () => {
    await main([]);
    expect(mock.calls).toEqual(["exclude", "include", "exclude", "destroy"]);
    expect(output.trimEnd().split("\n").slice(-2)).toEqual([
      "DSK PIN:  35391",
      expect.stringMatching(/^Full DSK: 35391-00000/),
    ]);
  });

  it("prints the DSK last even when the final exclusion fails", async () => {
    mock.failLastExclusion = true;
    await main([]);
    expect(output).toContain("Exclusion failed");
    expect(output.trimEnd().split("\n").at(-2)).toBe("DSK PIN:  35391");
    expect(process.exitCode).toBe(1);
  });

  it("does not interview the devices on the stick", async () => {
    await main([]);
    expect(mock.options).toMatchObject({ testingHooks: { skipNodeInterview: true } });
  });

  it("reports the QR code path", async () => {
    await main([], {});
    expect(output).toContain("QR code:  /work/code.png");
  });

  it("still excludes and prints the DSK when the QR code fails", async () => {
    mock.qrError = new Error("no answer");
    await main([], {});
    expect(mock.calls).toEqual(["exclude", "include", "exclude", "destroy"]);
    expect(output).toContain("QR code not written: no answer");
    expect(output.trimEnd().split("\n").at(-2)).toBe("DSK PIN:  35391");
  });

  it("excludes the device even without a DSK", async () => {
    mock.dsk = undefined;
    await main([]);
    expect(mock.calls).toEqual(["exclude", "include", "exclude", "destroy"]);
    expect(process.exitCode).toBe(1);
  });

  it("only excludes with --exclude", async () => {
    await main(["--exclude"]);
    expect(mock.calls).toEqual(["exclude", "destroy"]);
  });

  it("shows help", async () => {
    await main(["--help"]);
    expect(output).toContain("Usage");
    expect(mock.calls).toEqual([]);
  });

  it("accepts --timeout", async () => {
    await main(["--timeout", "5"]);
    expect(mock.calls).toEqual(["exclude", "include", "exclude", "destroy"]);
  });

  it("rejects a bad timeout", async () => {
    await expect(main(["--timeout", "x"])).rejects.toThrow("positive");
  });

  it("closes the driver when startup fails", async () => {
    mock.startError = new Error("no stick");
    await expect(main([])).rejects.toThrow("no stick");
    expect(mock.calls).toEqual(["destroy"]);
  });
});
