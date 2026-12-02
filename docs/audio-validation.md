# Audio validation

## MP4 minute-long mixing · 0.4.16 / 0.4.17

The bundled original music samples are two 96-second MP4 files at 114 and 126 BPM, with H.264 video and AAC mono audio. Desktop Chrome decoded the real MP4s and analyzed their PCM through the production worker in version 0.4.16. Detected tempos were 113.999994 and 126.000005 BPM. The transition started at 36.485 seconds, lasted 59.474 seconds, and used a next-track playback rate of 0.904762. Offline PCM rendering contained both sources during the fade, with a maximum measured drum-beat difference of 0.590 ms for these samples.

Version 0.4.17 preserves that decoder, analysis, planner, engine, and sample data. It updates the page controls and layout. All 302 automated tests and the web build pass, including seven new page-handler/engine regression tests covering preview after pause, stop and replay, natural end, single-file loading, failed decoding, stale resume cancellation, and closing the Apple Music tools. Those control tests use a simulated DOM and decoder; they do not establish physical-device audio quality.

On 3 December 2026, 28 further checks passed in normal desktop Chrome at 390 px width. A physical click started the real MP4 demo, followed by checks of both overlapping decks, pause/preview labels, pause/resume, stop/replay from zero, a corrupted MP4 error followed by demo recovery, normal MP4 file selection, and natural end/replay. Controls were above the first dial; the transition area remained between the dials; the Apple Music tools started collapsed; and the page had no horizontal overflow. The isolated test page substituted only the account adapter, not decoded audio or the mixer; production account checks remain unchanged. This was desktop Chrome at a mobile viewport, not playback on a physical phone.

## Earlier file-mixing checks · 0.3.2

Checked on 25 November 2026 in desktop Chrome on Windows. These results concern local-file audio, not YouTube mixing or a physical mobile device.

## Actual rendered audio

`lib/audio-render-check.mjs` renders the real engine through `OfflineAudioContext`. It does not mock the audio output.

- Original 120/126 BPM pulse fixtures overlap for 7.5 seconds.
- Output PCM contains only A before the overlap, both A and B during it, and only B after the fade.
- Measured beat-onset difference: at most 1.292 ms for these fixtures.
- A 600 Hz low-pass filter attenuates the 6 kHz test tone by approximately 44.16 dB.
- Echo creates output during the dry fixture's silence, arrives at its configured 200 ms delay, and decays on repetition.
- All eight output checks passed.

## Actual browser file flow

The production web bundle was exercised with three original WAV files at 120, 126, and 124 BPM, lasting 18, 20, and 22 seconds. The test used real `File` selection, metadata loading, decoding, analysis workers, and a physical first Play click.

All 15 browser checks passed, including both overlapping transitions before track end, continuous playback positions when B and C become current, queue completion, moving/frozen curve pixels, a 390 px layout without horizontal overflow, and Stop cancelling a delayed resume continuation.

During the first actual overlap, suspending the real `AudioContext` paused the app and preserved both track positions and rendered curve pixels. Returning the context to `running` did not restart playback. Pressing Continue resumed both overlapping tracks from their preserved positions. These checks used real context state changes in desktop Chrome; they do not establish physical iPhone interruption behavior.

## Other checks and limits

All 87 unit tests, syntax checks, the web build, and Android/iOS asset synchronization passed. The lifecycle and transport tests include native startup gating, background interruption, paused-position retention, stale callbacks, page restoration, silent preparation, transition-boundary seeking, and rewinding the retained track after promotion. Synchronization is not native compilation or store submission.

## Waveform transport

All 18 browser transport checks passed against the 0.3.2 web bundle. Three real mouse drags moved the curve forward by approximately five seconds, backward by two seconds while silent, and forward by two seconds during actual overlapping playback. Native Web Audio start/stop calls were observed without replacing their audio behavior: both source offsets changed by the same timeline displacement multiplied by their respective playback rates. After the final drag, both sources resumed and the crossfade gains progressed.

The checks also covered silent preparation before the first physical Play click, the absence of a separate seek bar, the accessible waveform slider, keyboard event handling, and 390×844 layout. Vertical scrolling was verified using the actual window scroll API and `touch-action: pan-y`; a physical phone touch gesture remains unverified.

These synthesized fixtures do not establish mixing quality or tempo-analysis accuracy for arbitrary music. Playback-rate changes also change pitch. Physical iPhone/Android playback, native file selection, and musical listening evaluation remain unverified.
