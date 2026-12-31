# Z-Wave DSK Finder

If you (like me) peel stickers off of electronics, you may have removed the QR code and 5 digit PIN from your Z-Wave device... and lost it.

This program will get it back for you.

## How it works

Plug in any Zstick, and run `npm start`. You will be prompted to exclude your device, returning it to a pristine state. Next, you'll include it and this application will determine the DSK and PIN, and save them as a QR code. Finally, you will be prompted to exclude your device, leaving it ready to include securely.

## Requirements

* macOS, Linux, or Windows
* Node.js 22 or later
* A Z-Wave stick that supports S2 and can add devices to its network
* No other program using the stick

## Install

```sh
npm ci
npm run build
```

## Find the PIN

```sh
npm start
```

1. Choose the port by number, or type a path. A stick usually appears as:

   | System | Port |
   | --- | --- |
   | macOS | `/dev/tty.usbmodem*` or `/dev/tty.usbserial*` |
   | Linux | `/dev/ttyACM*` or `/dev/ttyUSB*` |
   | Windows | `COM3` or another `COM` number |

2. When asked to exclude, follow your device's instructions. Check your user manual if you aren't sure.
3. When asked to include, follow your device's instructions.
4. When asked to exclude, do the same again.
5. Note the `DSK PIN` and `Full DSK` (write it on the back of your device!) or save the QR code
6. Next time you include the device using your regular software, scan the QR code or use the PIN.

## QR code

A PNG file named `yyyy-mm-dd_hh-mm-ss_<device class>.png` is saved in the project folder. The name uses local time. The path is printed before the PIN.

The file is an S2 QR code, not a SmartStart code. It holds the DSK, the requested security keys, the device class, the product IDs and the current firmware version. It may differ from the label that came with the device.

## Exclude only

Exclusion is performed at the beginning and end of the process so your device stays pristine, but you can also use this utility to exclude a stubborn device.

```sh
npm run exclude
```

## Timeout

Each button press has a 60 second timeout. To change it, pass `--timeout` with a number of seconds:

```sh
npm start -- --timeout 120
npm run exclude -- --timeout 120
```

With `make`, use `make run ARGS="--timeout 120"`.

## Troubleshooting

| Message | Action |
| --- | --- |
| `Failed to open the serial port` | Check the path. Close other programs that use the stick. |
| `Timed out waiting for the device` | Move the device closer and run again, or raise `--timeout`. |
| `QR code not written` | Read the reason after the colon, then run again. The PIN is still printed. |
| `No DSK` | The device did not complete S2 Unauthenticated inclusion. Its PIN cannot be read with this tool. |

## Develop

```sh
npm run build
npm test
npm run lint
```

Driver cache files are written to `cache/data/`.

GitHub Actions runs lint and test on every push.

## License

MIT. See [LICENSE](LICENSE).
