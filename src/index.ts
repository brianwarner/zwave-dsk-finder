#!/usr/bin/env node
// SPDX-License-Identifier: MIT
import { main } from "./cli.js";

main(process.argv.slice(2)).catch((e: Error) => {
  console.error(e.message);
  process.exitCode = 1;
});
