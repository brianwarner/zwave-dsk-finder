// SPDX-License-Identifier: MIT
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { dskToString } from "@zwave-js/core";
import { Driver } from "zwave-js";
import { exclude, include } from "./operations.js";
import { writeQr } from "./qr.js";

const USAGE = `Usage: zwave-dsk-finder [--exclude] [--timeout <seconds>] [--help]

  --exclude            Only exclude a device
  --timeout <seconds>  Time to wait for each button press (default: 60)
  --help               Show this help`;

const cacheDir = fileURLToPath(new URL("../cache/data", import.meta.url));

export async function choosePort(ask: (question: string) => Promise<string>): Promise<string> {
  const ports = await Driver.enumerateSerialPorts({ remote: false });
  console.log("Available ports:");
  if (ports.length === 0) console.log("  (none found)");
  for (const [i, port] of ports.entries()) console.log(`  ${i + 1}) ${port}`);
  for (;;) {
    const answer = (await ask("Port, number or path: ")).trim();
    if (/^\d+$/.test(answer)) {
      const port = ports[Number(answer) - 1];
      if (port) return port;
    } else if (answer) {
      return answer;
    }
    console.log("Invalid choice.");
  }
}

export async function startDriver(port: string): Promise<Driver> {
  const driver = new Driver(port, {
    // "info" echoes the controller's inclusion and exclusion messages
    logConfig: { enabled: true, level: "info" },
    storage: { cacheDir },
    // Do not interview any device on the stick. The library labels this hook as
    // internal, but has no public option that also skips the startup interviews.
    testingHooks: { skipNodeInterview: true },
    // The keys only have to last for one run. Only S2 Unauthenticated is granted.
    // The others let the device's full key request be seen, for the QR code.
    securityKeys: {
      S2_Unauthenticated: randomBytes(16),
      S2_Authenticated: randomBytes(16),
      S2_AccessControl: randomBytes(16),
      S0_Legacy: randomBytes(16),
    },
  });
  const ready = new Promise<void>((resolve, reject) => {
    driver.once("driver ready", () => resolve());
    driver.on("error", (e) => {
      console.error(e.message);
      reject(e);
    });
  });
  try {
    await Promise.all([driver.start(), ready]);
  } catch (e) {
    await driver.destroy();
    throw e;
  }
  return driver;
}

async function excludeStep(driver: Driver, timeoutMs: number, signal: AbortSignal) {
  await exclude(driver.controller, timeoutMs, signal, () =>
    console.log("\n>>> EXCLUDE: put the device in exclusion mode now (usually a button press)."),
  );
  console.log(">>> Exclusion complete.");
}

export async function findDsk(
  driver: Driver,
  timeoutMs: number,
  signal: AbortSignal,
  found: (dsk: string, qrPath?: string) => void,
) {
  await excludeStep(driver, timeoutMs, signal);

  const { node, requested } = await include(driver.controller, timeoutMs, signal, () =>
    console.log("\n>>> INCLUDE: put the device in inclusion mode now (usually a button press)."),
  );
  console.log(">>> Inclusion complete.");

  if (node.dsk) {
    const dsk = dskToString(node.dsk);
    found(dsk);
    try {
      found(dsk, await writeQr(node, dsk, requested));
    } catch (e) {
      console.error(`QR code not written: ${(e as Error).message}`);
      process.exitCode = 1;
    }
  } else {
    console.error("\nNo DSK: the device did not complete S2 Unauthenticated inclusion.");
    process.exitCode = 1;
  }

  await excludeStep(driver, timeoutMs, signal);
}

export async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      exclude: { type: "boolean" },
      help: { type: "boolean" },
      timeout: { type: "string", default: "60" },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const seconds = Number(values.timeout);
  if (!(seconds > 0)) throw new Error("--timeout must be a positive number of seconds.");

  const abort = new AbortController();
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  let port: string;
  try {
    // Ctrl+C at the prompt
    readline.on("SIGINT", () => {
      abort.abort();
      readline.close();
    });
    port = await choosePort((q) => readline.question(q, { signal: abort.signal }));
  } finally {
    readline.close();
  }

  const driver = await startDriver(port);
  const onSigint = () => abort.abort();
  process.once("SIGINT", onSigint);
  let dsk: string | undefined;
  let qrPath: string | undefined;
  try {
    if (values.exclude) {
      await excludeStep(driver, seconds * 1000, abort.signal);
    } else {
      await findDsk(driver, seconds * 1000, abort.signal, (found, path) => {
        dsk = found;
        qrPath = path;
      });
    }
  } catch (e) {
    if (!dsk) throw e;
    // Report here so that the DSK is still printed last
    console.error((e as Error).message);
    process.exitCode = 1;
  } finally {
    process.off("SIGINT", onSigint);
    await driver.destroy();
  }

  if (qrPath) console.log(`\nQR code:  ${qrPath}`);
  if (dsk) {
    console.log(`\nDSK PIN:  ${dsk.slice(0, 5)}`);
    console.log(`Full DSK: ${dsk}`);
  }
}
