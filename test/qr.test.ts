// SPDX-License-Identifier: MIT
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { CommandClasses, parseQRCodeString } from "@zwave-js/core";
import type { ZWaveNode } from "zwave-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { qrContent, qrFileName, readQrData, writeQr } from "../src/qr.js";

const dsk = "35391-00001-00002-00003-00004-00005-00006-65535";

function fakeNode({ product = true, plus = true } = {}) {
  const node = {
    deviceClass: { generic: { key: 0x10 }, specific: { key: 0x01, label: "Binary Power Switch" } },
    addCC: vi.fn(),
    commandClasses: {
      "Manufacturer Specific": {
        get: async () => (product ? { manufacturerId: 634, productType: 3, productId: 4 } : undefined),
      },
      Version: { get: async () => ({ firmwareVersions: ["7.18"] }) },
      "Z-Wave Plus Info": {
        get: async () => {
          if (!plus) throw new Error("no answer");
          return { installerIcon: 1792 };
        },
      },
    },
  };
  return node as typeof node & ZWaveNode;
}

describe("qrContent", () => {
  it("is accepted by the Z-Wave JS parser", async () => {
    const data = await readQrData(fakeNode(), dsk, [0, 2, 7]);
    await expect(parseQRCodeString(qrContent(data))).resolves.toMatchObject({
      version: 0,
      dsk,
      requestedSecurityClasses: [0, 2, 7],
      genericDeviceClass: 0x10,
      specificDeviceClass: 0x01,
      installerIconType: 1792,
      manufacturerId: 634,
      productType: 3,
      productId: 4,
      applicationVersion: "7.18",
    });
  });
});

describe("readQrData", () => {
  it("declares the queried command classes as secure", async () => {
    const node = fakeNode();
    await readQrData(node, dsk, []);
    expect(node.addCC).toHaveBeenCalledWith(CommandClasses.Version, {
      isSupported: true,
      secure: true,
      version: 1,
    });
  });

  it("allows a missing installer icon", async () => {
    await expect(readQrData(fakeNode({ plus: false }), dsk, [])).resolves.toMatchObject({
      installerIcon: 0,
    });
  });

  it("requires product details and a device class", async () => {
    await expect(readQrData(fakeNode({ product: false }), dsk, [])).rejects.toThrow("product");
    await expect(readQrData({} as ZWaveNode, dsk, [])).rejects.toThrow("device class");
  });
});

describe("file", () => {
  const cwd = process.cwd();
  let dir: string | undefined;
  afterEach(async () => {
    vi.restoreAllMocks();
    if (dir) await rm(dir, { recursive: true });
  });

  it("is named from the date, time and device class", () => {
    const date = new Date(2026, 0, 2, 3, 4, 5);
    expect(qrFileName("Binary Power Switch", date)).toBe("2026-01-02_03-04-05_Binary-Power-Switch.png");
    expect(qrFileName("", date)).toBe("2026-01-02_03-04-05_Unknown.png");
  });

  it("is written as a PNG in the current directory", async () => {
    dir = await mkdtemp(`${cwd}/test/tmp-`);
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    const path = await writeQr(fakeNode(), dsk, [0]);
    expect(path.startsWith(dir)).toBe(true);
    expect((await readFile(path)).subarray(1, 4).toString()).toBe("PNG");
  });
});
