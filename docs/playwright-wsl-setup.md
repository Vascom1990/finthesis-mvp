# Installing Playwright on WSL

Getting `pnpm run test:e2e` (see [`e2e/README.md`](../e2e/README.md)) running on Windows
Subsystem for Linux.

Playwright ships its own browser binaries, but those binaries are dynamically linked
against system libraries that a WSL image does not carry — WSL distros are minimal and
have no desktop stack. Installing the npm package is never enough on its own.

Verified on **Ubuntu 26.04 LTS (WSL2)**, Playwright **1.61.1**, Chromium **1228**.
Ubuntu 22.04 / 24.04 / 26.04 and Debian 12 / 13 are the officially supported Linux targets.

This doc's library list (step 1 below) was built against Chromium only. Firefox and WebKit
pull in a different, longer set — WebKit especially (gstreamer, libflite, libmanette, and
more) — so repeat the same `ldd`-and-map process per browser rather than assuming Chromium's
list covers them too.

---

## Path A — you have sudo (recommended)

Two commands, and you are done:

```bash
cd frontend
pnpm add -D @playwright/test
pnpm exec playwright install --with-deps chromium
```

`--with-deps` runs `apt-get install` for you, so it needs root and will prompt for a
password. This is the supported path — prefer it whenever sudo is available.

To install the browser and the libraries separately (e.g. an admin does the second step):

```bash
pnpm exec playwright install chromium      # browser binaries, no root needed
sudo pnpm exec playwright install-deps chromium   # system libraries, needs root
```

---

## Path B — no sudo

`install-deps` shells out to `apt-get install`, so there is no unprivileged flag that
makes it work. But **`apt-get download` does not need root** — it only writes a `.deb`
into the current directory. So you can fetch the packages, unpack them into your home
directory, and point the dynamic linker at them with `LD_LIBRARY_PATH`.

### 1. Find out what is actually missing

Run `ldd` against the browser binary and keep only the unresolved entries:

```bash
ldd ~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome | grep "not found" | sort -u
```

```
libasound.so.2 => not found
libnspr4.so => not found
libnss3.so => not found
libnssutil3.so => not found
libsmime3.so => not found
```

> **Check the path first.** The binary lives in `chrome-linux64/`, and the headless shell
> is a *separate* download under `chromium_headless_shell-*/chrome-headless-shell-linux64/`.
> `ldd` on a path that does not exist prints an error, and `grep "not found"` matches
> nothing — which looks exactly like success. Confirm the file exists before trusting a
> clean result.

Do **not** use `pnpm exec playwright install-deps --dry-run` to build this list. It reports the
union of dependencies for every browser plus fonts and codecs — 243 packages on this
machine, against the 3 that headless Chromium actually needs.

### 2. Map libraries to packages

Those five `.so` files come from three Ubuntu packages:

| Missing library | Package |
| --- | --- |
| `libnspr4.so` | `libnspr4` |
| `libnss3.so`, `libnssutil3.so`, `libsmime3.so` | `libnss3` |
| `libasound.so.2` | `libasound2t64` (`libasound2` before Ubuntu 24.04) |

To resolve any others yourself: `apt-file search libfoo.so`, or search
<https://packages.ubuntu.com> by file name.

### 3. Download and unpack

```bash
mkdir -p ~/.local/playwright-libs /tmp/pw-debs && cd /tmp/pw-debs
apt-get download libnspr4 libnss3 libasound2t64
for deb in *.deb; do dpkg-deb -x "$deb" extracted; done
find extracted -name '*.so*' -path '*x86_64-linux-gnu*' \
  -exec cp -a {} ~/.local/playwright-libs/ \;
```

`dpkg-deb -x` unpacks without touching the package database, so nothing is installed
system-wide and nothing needs root.

### 4. Confirm the linker is satisfied

```bash
LD_LIBRARY_PATH=~/.local/playwright-libs \
  ldd ~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome | grep -c "not found"
```

Expect `0`. If not, repeat from step 1 — the new list will be shorter, since libraries can
have their own missing dependencies.

### 5. Make it stick

`LD_LIBRARY_PATH` must be set for every process that launches the browser:

```bash
echo 'export LD_LIBRARY_PATH="$HOME/.local/playwright-libs${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"' >> ~/.bashrc
source ~/.bashrc
```

This deliberately stays out of `playwright.config.ts`: it is a property of one developer's
machine, not of the project, and hard-coding an absolute home directory into committed
config would break every other environment and CI.

### 6. Verify end to end

```bash
cd frontend
pnpm exec playwright test          # backend must be running — see e2e/README.md
```

---

## Troubleshooting

**`Chromium distribution 'chrome' is not found at /opt/google/chrome/chrome`**

You asked for real Google Chrome, which is a separate install from Playwright's bundled
Chromium. Either pass `--browser=chromium` (playwright-cli) / use the `chromium` project in
`playwright.config.ts`, or install the branded channel with
`pnpm exec playwright install chrome`.

**`error while loading shared libraries: libnspr4.so`**

`LD_LIBRARY_PATH` is not reaching the process. It does not survive `sudo` and is not
inherited by an editor or terminal started before you edited `~/.bashrc` — restart the
shell, or prefix the command:
`LD_LIBRARY_PATH=~/.local/playwright-libs pnpm exec playwright test`.

**Browsers download but launching hangs**

WSL downloads can go quiet for minutes at a time. Give it several minutes before
interrupting; a cancelled download leaves a partial browser that fails in confusing ways
(re-run `pnpm exec playwright install chromium` to repair).

**Emoji render as `□` in screenshots**

Cosmetic, and unrelated to whether tests pass — the app's `Finthesis MVP 📈` heading loses
its emoji because WSL ships no colour emoji font. Screenshots are otherwise accurate. Fix
with `sudo apt-get install fonts-noto-color-emoji`, or ignore it.

**Headed mode / `--ui`**

`pnpm run test:e2e:ui` needs a display. WSL2 on Windows 11 provides one through WSLg with no
extra setup; on Windows 10 you need an X server (VcXsrv) and `export DISPLAY=...`. Headless
mode — the default, and what CI uses — needs none of this.

---

## Sources

- [Playwright — Installation](https://playwright.dev/docs/intro)
- [microsoft/playwright#19100 — Host system is missing dependencies (WSL2)](https://github.com/microsoft/playwright/issues/19100)
- [microsoft/playwright#12227 — Alternatives to `sudo pnpm exec playwright install-deps`](https://github.com/microsoft/playwright/issues/12227)
