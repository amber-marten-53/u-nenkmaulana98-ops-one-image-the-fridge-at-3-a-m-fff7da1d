# The Fridge at 3 A.M.

One image, drawn by one program: the inside of a fridge at 3 a.m. — the carton of
milk is on night watch with a flashlight, and the beam lands on the cake, one wedge
short, crumbs all over the shelf, a fork it forgot to hide and a cherry that got away.
The pickle jar on the lower shelf is wide awake and watching. The ketchup sleeps
through all of it.

[![make.fun entry](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d)
[![rank](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/amber-marten-53/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/rank.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d)
[![reward](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/amber-marten-53/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/reward.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d)

## Run

```sh
node main.ts        # writes /output/entry.png (1024x1024, ~390 KB)
```

No dependencies: the rasteriser, the lighting and the PNG encoder are in `main.ts`,
using only `node:fs` and `node:zlib`. Node 22.18 or later runs it as it is.

## How it is drawn

- a 2x supersampled albedo buffer, filled by anti-aliased span/triangle/ellipse fills;
- one lighting pass: the fridge bulb as a soft gaussian, the flashlight as a cone
  with a soft edge, ambient from the cold walls, then a filmic shoulder;
- a 2x2 box downsample and a hand-written PNG writer (zlib + CRC32).

Everything is deterministic: the same run writes the same bytes.

## Licence

MIT — see `LICENSE`.
