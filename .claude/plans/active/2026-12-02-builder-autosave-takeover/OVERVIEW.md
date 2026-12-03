# Builder saving and the logo labels: the short version

Detail: [PLAN.md](PLAN.md).

## The problem

The builder has no Save button: it saves by itself about 1.5 seconds after each change, and only one version of a draft may win. While editing alone in one tab, the owner got "Changed somewhere else", then Chrome's "Reload site? Changes you made may not be saved", as if someone else had interrupted. Separately, the Header and Footer tabs each had a section called "Logo", which made it unclear which logo was being changed.

## What goes wrong today

**The builder blocks its own saves.**
Every save says which version of the draft it builds on, and the server refuses one built on an older version. Two of the builder's own saves made a newer version without telling the builder:

- A one-click change (a theme, a toggle) followed within 1.5 seconds by switching tab or app, or by Preview, which opens a new tab. A backup save stored the change, but the builder never heard back, so its next save was refused.
- The first change after Publish. Publishing also rewrites the draft, and the builder was not told.

In both cases the change was stored, but the owner saw an error and believed it was lost.

**Two places editing at once just collide.**
With the builder open in two tabs or on two devices, both save until one is refused. Nothing says that someone else is in the editor, and the only way on is Reload.

**Three panels called "Logo".**
There is one logo image, uploaded in the General tab. The Header and Footer tabs each have a "Logo" section for its size and rounding, with no upload, so it was unclear what each one changes.

## The fix in one idea

**The builder always learns the result of its own saves, and only one place edits a catalogue at a time.**

1. Saves go out one at a time, and switching away saves normally, so the builder hears the answer.
2. Publish tells the builder about the new version it made.
3. A second place sees who is editing and can take over. The first one saves everything first, then steps aside.

Nothing done before a takeover is lost, except on a device that is offline at that moment.

## What users will notice

- No more "Changed somewhere else" after a quick change, after Preview, or after Publish.
- Opening a catalogue that is already open elsewhere shows "Open somewhere else", for example "on Chrome on Mac, active 10 seconds ago", with Take over and Go back.
- Taking over shows a short wait (up to 20 seconds) while the other place saves, then the latest version.
- The place that was taken over shows "Opened somewhere else … All your changes here are saved", with Take back.
- The sidebar says "Header logo" and "Footer logo", and General says the one logo is used in both.

## Decisions we made (please confirm)

- **One editor at a time, no live co-editing.** Simpler and safer; two people cannot work on the same catalogue at once.
- **The "who is editing" note is kept in the fast cache (Redis), not the database.** No database change; if the cache is down, nobody is locked out and the old version check still protects the draft.
- **A takeover waits up to 20 seconds for the other place to save.** If that place has been quiet for 30 seconds, it does not wait, because it already saved when it was put aside.
- **The other place is named by browser and device**, like "Safari on iPhone".
- **Sentence case labels**: "Header logo", "Footer logo".

## Order of work

1. Publish tells the builder its new version.
2. Saves one at a time; switching away saves normally.
3. The "who is editing" note, the check-ins and the takeover rules.
4. The takeover screens in the builder.
5. Logo labels and the user manual.
6. Developer docs.

Each step has automated tests; the takeover and the quick-change cases also need a check by hand on TEST. No database change.

## Not in this plan

- Editing by two people at the same time.
- Separate header and footer logo images.
- The autosave itself was introduced in [2026-11-19-track-a](../2026-11-19-track-a/PLAN.md).
