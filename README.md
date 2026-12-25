# Nemesis

One keyboard and mouse for several Windows machines on the same network. The cursor moves between machines through the edges where their screens touch in the layout; every other edge is a wall.

## Features

| Area | Details |
| --- | --- |
| Layout | Machines arranged like Windows display settings, per-monitor rectangles in physical pixels, edge snapping |
| Edges | Crossing only where screens touch; all other edges stop the cursor; no wrap-around |
| Cursor | With *Hide when away* on, a machine hides its cursor whenever the input is on another machine, whether it sent it there or was controlled and left; local mouse or keyboard input shows it again |
| Input | Low-level mouse and keyboard hooks, relative movement, buttons, X buttons, vertical and horizontal wheel; keys sent as scan codes |
| Games | When a fullscreen or cursor-clipping app hides the cursor, movement is sent as relative deltas and the cursor stays on that machine until the app releases it |
| Clipboard | Text and images sent on copy; files and folders pulled when the cursor enters the machine, kept in a temporary folder (`%TEMP%\Nemesis`, only the latest transfer) and placed on the clipboard |
| Audio | The machine with *All of it here* on plays every connected machine's system sound continuously (WASAPI loopback, 48 kHz stereo over the encrypted link) while those machines mute their own output, so all sound comes out where the person sits. Independent of cursor position; a machine that pulls never also streams, so it keeps its own sound |
| Secure input | A helper running as SYSTEM in the console session injects the input of other machines and follows the input desktop, so it reaches the lock screen, UAC prompts (secure desktop included) and elevated windows |
| UAC | Fallback: optionally moves the controlled machine's elevation prompts off the secure desktop |
| Network | LAN discovery by UDP broadcast, manual IP fallback, automatic reconnection, AES-256-GCM per session |
| System | Runs elevated, starts at logon through a scheduled task with highest privileges, tray icon, firewall rule |

## Interface

Two tabs, Screens and Setup, over the ports and switches, which stay in sight. The shortcuts are named at the bottom.

| Part | Use |
| --- | --- |
| Screens | Every screen at scale; drag a machine to place it. A white edge is a passage, every other edge is a wall |
| Ports | Machines in the order of `Ctrl+Alt+F1`…`F4`; the square shows which are connected, and the white port has the mouse |
| Display | Name, address, latency and screens of the chosen machine, what the switch under the pointer does, and messages |
| Switches | Options of this machine |
| Setup | Key, name, manual addresses, file limit, start with Windows and the state of the Windows integration |

## Requirements

| | |
| --- | --- |
| Build | Go 1.24+ (standard library only) |
| Run | Windows 10/11, administrator rights, Microsoft Edge (Chrome or Brave as fallback) for the interface |

## Build

```
build.bat
```

```
sh build.sh
```

Output: `dist/Nemesis.exe`. Windows resources (icon, version info, manifest with `requireAdministrator` and per-monitor DPI awareness) live in `cmd/nemesis/rsrc_windows_amd64.syso`. Regenerate the icon set, then the resources:

```
go run tools/icon/main.go
go run tools/winres/main.go
```

## Signing

`build.bat` signs the executable as `carnaleffigy` with a certificate of its own, created by the first build on the machine and shared by every app. `build.sh` signs only where the key exists.

| Path | Content |
| --- | --- |
| `%APPDATA%\carnaleffigy\signing.key` | Private key, encrypted for the Windows user (DPAPI); never leaves the machine |
| `%APPDATA%\carnaleffigy\carnaleffigy.cer` | Public certificate |

`tools\sign\trust.bat` installs the certificate as trusted (administrator, once per PC). On another PC, copy the `.cer` there and drop it on `trust.bat`. Without that step Windows shows the publisher as unknown.

The version is fixed at `33.25.12.7` in `tools/winres/main.go`.

## Setup

1. Run `Nemesis.exe` on the first machine, choose *First machine* and copy the generated key.
2. Run it on the other machine, choose *I already have a key* and type the same key.
3. Drag the machines on the desk until their screens touch.

The first run registers the `Nemesis` scheduled task (logon trigger, highest privileges, no battery restrictions), the `Nemesis Input` scheduled task (boot trigger, runs `Nemesis.exe --system` as SYSTEM) and the `Nemesis` inbound firewall rule. The SYSTEM launcher starts `Nemesis.exe --input-helper` in the active console session; the helper connects to the elevated Nemesis over loopback with a key kept in `%ProgramData%\Nemesis\input.json`, readable only by SYSTEM and Administrators. Keep the executable in a fixed folder; opening it from a new path updates the task.

## Hotkeys

| Keys | Action |
| --- | --- |
| `Ctrl+Alt+F1`…`F4` | Move to the machine, ordered left to right in the layout |
| `Ctrl+Alt+L` | Lock every machine |
| `Ctrl+Alt+P` | Pause or resume switching |
| `Ctrl+Alt+R` | Reconnect |

## Network

| Port | Use |
| --- | --- |
| TCP 47630 | Peer connections |
| UDP 47631 | Discovery beacons, authenticated with the key |
| TCP 47640–47642 (loopback) | Local interface |

The key is stretched with PBKDF2-SHA256; each connection derives its own keys with HKDF from random salts of both sides. Machines with another key are listed as such and never connect.

## Limits

| Case | Behaviour |
| --- | --- |
| UAC elevation prompts | Reached through the secure input helper. Without it, the *Answer administrator prompts from another machine* option moves them to the normal desktop, at the cost of some UAC protection on that machine |
| Lock screen, sign-in | Reached through the secure input helper once a user is signed in and Nemesis runs; before the first sign-in after boot nothing listens on the network |
| `Ctrl+Alt+Del` | Never injected; Windows only accepts it from the physical keyboard |
| Locking the controlling machine | Control returns to it |
| Audio on muted-aware drivers | A few audio drivers (e.g. Intel SST) feed loopback silence while the endpoint is muted; on those, routed sound is silent |
| Games holding the cursor | Edges do not switch machines while the game holds it; use `Ctrl+Alt+F1`…`F4` or leave the game first |
| Drag and drop between machines | Not supported; copy and paste instead |

## Data

`%APPDATA%\Nemesis`

| Path | Content |
| --- | --- |
| `settings.json` | Machine id, name, key, layout, known machines, options |
| `session.json` | Port and token of the running instance |
| `webview/` | Interface browser profile |

## Layout

| Path | Purpose |
| --- | --- |
| `cmd/nemesis/` | Entry point: flags, wiring, window lifetime; Windows resources (`rsrc_windows_amd64.syso`) |
| `internal/api/` | HTTP routes |
| `internal/events/` | Event stream hub |
| `internal/store/` | Settings and known peers |
| `internal/seal/` | Keys, fingerprints, beacon tags and session sealing |
| `internal/layout/` | Screen geometry, walls, edge crossing and layout merge |
| `internal/bridge/` | Node, peers, framing, discovery, input routing, clipboard and file transfer, and audio routing (capture, playback, resampling and the jitter buffer); on Windows the hooks, raw input, injection, cursor, clipboard, WASAPI audio, tray, autostart, firewall, UAC policy and the SYSTEM input helper (`*_windows.go`), with stubs for other systems (`*_other.go`) |
| `internal/server/` | Local listener, request decoding and JSON responses |
| `web/` | Embedded interface; `house.css` is the style shared by every app (type, buttons, panels, bars), `app.css` the layout of this one |
| `assets/` | Icon sources |
| `tools/icon/` | Icon generator: `assets/icon.svg`, `assets/nemesis.ico`, `web/img` |
| `tools/winres/` | Windows resource generator |
| `tools/sign/` | Authenticode signer and the certificate installer (`trust.bat`) |

## License

Fonts: Geist, Geist Mono and Geist Pixel, SIL Open Font License (`web/fonts/LICENSE.txt`).
