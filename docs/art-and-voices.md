# Art, sounds and voices

You do not need to write code to help. **Open an [art or voice issue](https://github.com/7krh/kammelhom/issues/new/choose)
and drag your files into it.** For something big, like a new rug or a full set of cards, send a rough sketch first so you
do not lose a week on something that does not fit.

## The look

Warm sand, dark brown wood, cream and a little gold, with Sadu weaving. Red belongs to the cards and the rug, not to the
menus. The best check is to hold your picture next to [the game](https://kammelhom.app).

| Sand | Cream | Gold | Brown | Darkest |
|---|---|---|---|---|
| `#dcc9a4` | `#f8ebcf` | `#e3ac36` | `#2a211a` | `#17110d` |

## Pictures

| What | File in `client/public/assets` | Size in pixels |
|---|---|---|
| Rug | `look/rug-red.webp`, and `look/wide-red.webp` for wide screens | 1209 × 690, see-through around it |
| Card back | `cards/kammelhom-back.webp` | 468 × 696 |
| J, Q and K, 12 pictures | `cards/courts/J-hearts.webp` and so on | 402 × 651 |
| Dealer chip | `cards/dealer-chip.webp` | 128 × 138 |
| Glow effects | `fx/` | 512 × 512, see-through background |

- Send WebP or PNG at these sizes or larger with the same shape, and the source file (SVG, PSD, Blender…) if you have it.
- It must still read well on a phone, where a card is about as wide as a fingertip.
- To try it yourself, replace the file with the same name and run `npm run dev`.

New reactions, backgrounds and ideas that are not in the table are welcome too. Ask in an issue.

## Voices

A voice is one person saying 27 words, such as صن, حكم and بس. Players pick one in the settings, where they are called
Voice 1, Voice 2 and so on. No names are shown.

1. Run `npm run voices` and open http://localhost:4600 in Chrome or Edge.
2. Choose a number, hold the record button and say the word. It is trimmed and saved for you.
3. Find the clips in `client/public/assets/audio/voices`, zip that voice's folder and attach it to an issue.

Say it the way you would at a real table, in a quiet room, close to the microphone. No Node.js? Record the words with your
phone and attach those files instead.

Voice clips stay out of the repository, so do not add them to a pull request. A maintainer puts them in the game.

## Sounds

The card sounds are finished and stay as they are, and nothing else plays over them. For the others, `npm run sounds`
plays each one in its moment, with other versions to choose from. Send WAV files (mono, 44.1 kHz, 16 bit).

New sounds should sound like one family: warm, short and soft, made of wood, a plucked string in Hijaz and a hand drum.
No beeps. The recipes are in `client/src/dev/soundSlots.ts`.

## Whose work is it?

- **Send only what you made,** or work whose license allows it, with a link to it. Nothing from other Baloot apps.
- **Voices must be your own.** No recordings or AI copies of anyone else.
- Say so if you used AI for a picture.
- Your work is published under the project's [license](../LICENSE), and you are named in [CREDITS.md](../CREDITS.md) if you
  want to be.
