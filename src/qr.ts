// SPDX-License-Identifier: MIT
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { CommandClasses, type SecurityClass } from "@zwave-js/core";
import { toFile } from "qrcode";
import type { ZWaveNode } from "zwave-js";

export interface QrData {
  dsk: string;
  requested: SecurityClass[];
  genericClass: number;
  specificClass: number;
  installerIcon: number;
  manufacturerId: number;
  productType: number;
  productId: number;
  firmwareVersion: string;
}

const digits = (value: number, length = 5) => String(value).padStart(length, "0");

/** A type-length-value block. None are marked critical. */
const block = (type: number, data: string) => digits(type * 2, 2) + digits(data.length, 2) + data;

/** Builds the text of an S2 (not SmartStart) QR code */
export function qrContent(data: QrData): string {
  const keys = data.requested.reduce((mask, securityClass) => mask | (1 << securityClass), 0);
  const [major, minor] = data.firmwareVersion.split(".").map(Number);
  const productType = [(data.genericClass << 8) | data.specificClass, data.installerIcon];
  const productId = [data.manufacturerId, data.productType, data.productId, (major << 8) | minor];
  const body =
    digits(keys, 3) +
    data.dsk.replaceAll("-", "") +
    block(0, productType.map((v) => digits(v)).join("")) +
    block(1, productId.map((v) => digits(v)).join(""));
  const checksum = createHash("sha1").update(body).digest().readUInt16BE(0);
  // "90" marks a Z-Wave QR code, "00" is the S2 version
  return `9000${digits(checksum)}${body}`;
}

/** Asks a freshly included device for the data a QR code needs besides the DSK */
export async function readQrData(
  node: ZWaveNode,
  dsk: string,
  requested: SecurityClass[],
): Promise<QrData> {
  const { deviceClass } = node;
  if (!deviceClass) throw new Error("The device class is unknown.");

  // The device has not been interviewed, so declare the command classes to query
  for (const cc of [
    CommandClasses["Manufacturer Specific"],
    CommandClasses.Version,
    CommandClasses["Z-Wave Plus Info"],
  ]) {
    node.addCC(cc, { isSupported: true, secure: true, version: 1 });
  }

  const product = await node.commandClasses["Manufacturer Specific"].get();
  const version = await node.commandClasses.Version.get();
  if (!product || !version) throw new Error("The device did not report its product details.");
  // 0 means no icon
  const plus = await node.commandClasses["Z-Wave Plus Info"].get().catch(() => undefined);

  return {
    dsk,
    requested,
    genericClass: deviceClass.generic.key,
    specificClass: deviceClass.specific.key,
    installerIcon: plus?.installerIcon ?? 0,
    manufacturerId: product.manufacturerId,
    productType: product.productType,
    productId: product.productId,
    firmwareVersion: version.firmwareVersions[0],
  };
}

export function qrFileName(deviceClass: string, date: Date): string {
  const two = (n: number) => digits(n, 2);
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join("-");
  const name = deviceClass.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${day}_${time}_${name || "Unknown"}.png`;
}

/** Writes the QR code to the current directory and returns its path */
export async function writeQr(node: ZWaveNode, dsk: string, requested: SecurityClass[]) {
  const data = await readQrData(node, dsk, requested);
  const path = resolve(qrFileName(node.deviceClass?.specific.label ?? "", new Date()));
  await toFile(path, qrContent(data));
  return path;
}
