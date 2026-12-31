# FretFall

Practice guitar, piano, mbira and drums with any song, on a phone, tablet or computer. Bass guitar is coming next.

**Open the app:** https://thelegendofshmoe-cmd.github.io/FretFall/ (in Chrome, tap **Install app** to put it on your home screen)

- **Guitar:** scrolling tabs with sound, slow-down and looping. Listen mode waits for you to play each note. Includes a tuner. Opens Guitar Pro, MusicXML and text tabs.
- **Piano:** falling notes that wait for the right key. Play with a USB keyboard, the mic, or by tapping. Opens MIDI files and records from the keyboard. The **Game** button turns any piano song into a tile-tapping game. **One hand** (on by default on phones) shows a few big keys and which finger to use.

- **Mbira:** a 17-key kalimba on screen, or your own through the mic. Paste songs as letters (C C G G) or numbers (1 1 5 5), change one into the other, or load MIDI files. Includes a tuner.

- **Drums:** falling beats onto big pads, with a click. Tap, or plug in a USB kit. Paste drum tabs or load MIDI files.
- **Ear test:** hear a key or a chord, then find it by tapping, USB or mic. Three levels.

Every device gets every instrument. iPad and iPhone browsers can't connect USB keyboards, so there it's the mic or tapping.

Songs you add stay on your device and open with no internet. **Save backup** and **Open backup** move them to another one. Shared songs between devices are being built next.

**Never put songs in this repo unless they're public domain.** The starter songs are public domain or original exercises.

## For whoever works on the code

Plain HTML and JavaScript, nothing to build. `shared/` holds what every instrument uses (song library, mic, offline). Each instrument has its own folder. To add one, make a folder, then give it an `href` in `home.js` and list its files in `sw.js`. If anything in `vendor/` changes, raise the number in `CACHE` in `sw.js`.

Tests: `npm install`, `npx playwright install chromium`, `npm test`.

Uses [alphaTab](https://www.alphatab.net/) 1.9.0 (MPL 2.0) with the Bravura font (OFL), the Sonivox soundfont (Apache 2.0) and the Archivo font (OFL). Their licenses are in `vendor/`. Leave the small "alphaTab.net" mark on the tabs: their license asks for it.
