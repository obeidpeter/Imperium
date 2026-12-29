# Field signals and voices

Players can adjust effects, music, ambience and speech separately. Existing installations start with their previous soundtrack level on all three recording channels. Speech lowers both the score and the background loop. A zero speech setting silences recordings. Every line is readable before playback.

The horn and ⚠ signal a champion winding up. A falling call and ⚑ mark a friendly line beginning to waver. A short double knock and × identify a refused order, with its reason. The warning channel has priority over footsteps and impacts. Wavering calls reset after a recovery of more than five morale points beyond the threshold. Rapid refusals share one sound but keep their separate explanations. The symbols and text remain in the event feed with effects off. Hidden champions give no direction through the mixer.

## Recording ledger

The four new fictional English lines were generated with OpenAI Sound using read-only VoiceCaster library voices. No personal voice samples were supplied. No remote synthesis service is needed for these assets. Recorded text lives in `src/ui/soundscape-data.js`, with shared constants for the oath and the instructor. The local MP3 files are registered in the asset manifest and the Steam disclosure draft.

| Voice | Use | Editing |
| --- | --- | --- |
| Recruit | Chapters I and XII, the same words on both occasions | Removed a false start |
| Lucan | Chapter III if Lucan kept watch | Shortened the pause before his question |
| Sabinus | Chapter III on the other path | Trimmed lead-in and tail |
| Veteran instructor | Chapter XII watch-fire after Varro’s death | Shortened the silences between sentences |

The masters were high-pass filtered at 72 Hz, normalised towards −17 LUFS and encoded as mono MP3 at 32 kHz and 64 kbps. The original four briefings remain unchanged. The living Varro's letter and the final petition are text. The existing optional device reading control is available on story passages. The game stores no microphone data.

For release QA use each branch on phone speakers and headphones. Check the last word over camp ambience and music, advancing during loading, mute in mid-line, lost focus, reopening the same scene and whether each warning is recognizable with sound disabled. Keep automated mixer and file checks separate from listener evidence.
