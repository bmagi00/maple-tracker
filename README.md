# Maple Tracker

EXP, mesos and items per hour for MapleStory Classic, in your browser. It
reads the numbers off a stream of the game (Discord, YouTube, Twitch) and never
touches the game itself. There's nothing to install.

> [!WARNING]
> **Run this on a second device, not the PC you play on.** Nexon's rules can
> treat screen-reading programs running alongside the game as unauthorized
> third-party programs, even ones that never touch the game. Your gaming PC
> should run only MapleStory and Discord. A second PC, laptop or Mac watches
> your Discord stream and runs Maple Tracker.

## Use it

**[Open Maple Tracker](https://bmagi00.github.io/maple-tracker/)** in Chrome or Edge on your second
device, press **Share game window**, and pick the window showing your stream. It finds the EXP bar
and the pickup messages by itself and shows:

- EXP and mesos per hour, and how the pace went over the session
- your level, how far this session took you, and the time to the next one
- the items you pick up (named with [maplestory.io](https://maplestory.io)'s item list)
- your past sessions, as two charts and a table, with the best one marked

**Pop out** gives a small window with your numbers that stays on top. The clock runs only while the
game can be seen, so a tracker left on doesn't spoil your rates. Everything runs in the tab; nothing
is uploaded.

## How it's built

Everything is in `web/`: plain JavaScript, with no build step. Whenever something there changes,
GitHub runs the self-test and publishes the page (see the **Actions** tab). The self-test,
`node web/selftest.mjs`, plays a make-believe game at six window sizes and has to read all of it
right. `tools/` makes the letter shapes in `web/glyphs.js` and the picture on the start page.
