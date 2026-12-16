# Installation Guide

## Requirements
- **Windows 10 / 11 (x64)**: Works out of the box (PowerShell 5.1+ is included).
- **macOS**: Install `cliclick` (`brew install cliclick`), then grant **Screen Recording**, **Accessibility**, and **Microphone** permissions in System Settings → Privacy & Security.
- **Linux**:
  - X11 (recommended): `sudo apt install xdotool`
  - Wayland (best effort): `sudo apt install ydotool wtype` and ensure `ydotoold` has access to `/dev/uinput`.

## Installing from Releases
- **Windows**: Run `Open Skydive Setup 2.0.0.exe` (installer) or `Open Skydive 2.0.0.exe` (portable).
- **macOS**: Open the `.dmg` or `.zip` from GitHub Releases. If unsigned, run `xattr -dr com.apple.quarantine "/Applications/Open Skydive.app"`.
- **Linux**: Run the `.AppImage` (`chmod +x *.AppImage`) or install the `.deb` (`sudo dpkg -i *.deb`).

## Building from Source
```bash
git clone https://github.com/mdsabibahamedsad/Open-Skydive.git
cd Open-Skydive
npm install
npm start
```
