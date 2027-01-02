# Profile photo studio: build plan

Written 2026-12-26. Status: phase 0 passed; phases 1 to 4 live; phase 5 built, not open to Val yet. Prices and provider rules were checked on 2026-12-26.

## Goal

A person drops in a handful of ordinary photos of themselves. Valette makes 8 clean full-body pictures of them,
one every 45 degrees, in the same plain clothes on the same grey background. They approve the set and it fills
their Profile photo spots. "See it on me" then uses the new front picture.

The model to match is the set Zack added on 2026-12-26: grey tee, charcoal trousers, white sneakers, light grey studio.

**Done means:**
- A new person gets from "add photos" to 8 saved pictures without help.
- They say the pictures look like them, including their real body shape.
- Nothing is charged, sent out or replaced without a tap that says so.
- Closing the app midway loses nothing already made.

## What we already have

| Need | Already in the app | Change |
|-|-|-|
| A spot for each angle | `src/lib/profile/photo-slots.ts` has all 8, plus Front 2 | None |
| Private photo storage | `closet` bucket, each person's own folder | New `studio/` subfolder |
| Shrinking photos on the phone | `compressImage` | Refuse files the browser can't open (see step 1) |
| Reading photos with Claude | `structured()` in `src/lib/ai/claude.ts` | New schema and prompts |
| Image provider | fal and Higgsfield keys, `falEdit` in the try-on route | New queue client |
| Daily spend cap ($20 a person) | `overDailyLimit`, `recordSpend` | New price constant |
| Work after the reply is sent | `after()` in the Gmail callback | Same pattern |
| Phone notifications | `src/lib/push/send.ts` | One new message |
| Using the front photo for try-on | `loadTryOn` reads `full_front` first | None: a new front makes new try-on pictures by itself |

## What the person sees

A new page, `/profile/studio`, opened from a "Make my photos" button in the Photos card on Profile.

1. **Add photos.** Drop or pick 4 to 12. We ask for at least one head-to-feet photo and one clear face photo, and
   suggest a side and a back. A tick box says: "These are all photos of me, I'm 18 or older, and I agree to Valette
   and its image provider using them to make my pictures."
2. **Photo check.** Each photo gets "Good" or a plain reason: too blurry, someone else in it, sunglasses, heavy filter,
   body hidden by a coat. If something is missing we say what to add.
3. **Pick your front.** We make two front pictures. They pick one, or tap "Neither looks like me" and choose what is
   wrong: face, hair, body shape or skin tone. The other 7 angles aren't made until a front is picked.
4. **The other 7.** Tiles fill in as each finishes. They can leave; we send a notification if those are on.
5. **Review.** All 8 side by side, with "Redo" on each. "Use these photos" shows which existing photos would be
   replaced, each with its own tick. The old front moves to Front 2 when that spot is empty.

Made pictures carry a small "Made by Valette" label on Profile, so nobody mistakes them for real photos.

## How it works

### Steps
1. The browser shrinks each photo and uploads it to `<user>/studio/<set>/`. Redrawing the photo also removes its
   location data. `compressImage` uploads the original when it can't open a file; the studio must refuse it instead,
   because that original could be a format the image model can't read and still hold its location.
2. Claude reads all the photos in one call and returns, for each: framing (full, waist up, face), facing direction,
   problems, and whether the person could be under 18. Any sign of a minor stops the set.
3. Code, not Claude, picks up to 5 references: best full body, best face, then side, back and the sharpest others.
4. Two front pictures are made: Seedream first, then GPT corrects the head.
5. After the pick, 7 requests go out, each with the approved front first and then the references.
   The approved front is what keeps clothes, light and body the same across the set.
6. Claude checks each result: right angle, whole body in frame, one person, right clothes, no extra or missing limbs,
   hair and build in line with the references. A failure gets one automatic redo; after that we show it with a
   "Check this one" label.
7. "Use these photos" copies the chosen files into `<user>/profile/` and fills the spots.

### Angles
Directions are written from the picture's point of view, never "their left", because image models mix those up.

| File angle | Spot | Prompt direction |
|-|-|-|
| 0 | `full_front` | Facing the camera |
| 45 | `full_three_quarter` | Turned halfway to the right edge of the picture, chest visible |
| 90 | `full_side` | Full profile, nose pointing to the right edge |
| 135 | `full_back_three_quarter` | Mostly facing away, turned to the right edge |
| 180 | `full_back` | Facing directly away |
| 225 | `full_back_three_quarter_2` | Mostly facing away, turned to the left edge |
| 270 | `full_side_2` | Full profile, nose pointing to the left edge |
| 315 | `full_three_quarter_2` | Turned halfway to the left edge, chest visible |

We don't mirror one side to make the other. It would halve part of the cost but put partings, tattoos and scars on
the wrong side.

### Clothes and body
- Everyone gets the same outfit: fitted plain grey crew-neck tee, slim charcoal trousers, plain white sneakers. It is
  modest and shows body shape well enough for try-on. Choosing other clothes is left out of the first version.
- The prompt says not to slim, smooth, retouch or change age. The front approval step asks about body shape directly,
  because image models tend to flatter.
- Glasses, beard, head coverings, mobility aids and visible prosthetics stay. The photo check notes them so the prompt
  can name them and the result check can look for them.
- Zack's set is never sent as an example for anyone else. That would send Zack's likeness out and could blend it in.

### Running the jobs
Seven pictures don't fit safely in one request. fal's new accounts run 2 at a time, and a similar model's typical time
is about 25 seconds (90% finish within 44), so 7 pictures could take 1.5 to 2.5 minutes, plus redos.

- Requests go to fal's queue. We save each request id in the database straight away.
- One function, `collectSet(setId)`, fetches finished pictures, saves them and starts the checks.
- It runs from `after()` for up to 4 minutes, and again each time the page asks for progress. Each picture is claimed
  with a conditional update, so two runs never save or charge it twice.
- Pictures come back inside the reply (`sync_mode`), because phase 0 showed our key can't download a blocked file.
  Such a reply is over 10 KB, so with storage turned off fal keeps it for only 6 minutes. Anything not collected by then is marked failed and offered as a "Redo" that doesn't count toward the person's limit.
- No webhook in the first version. If pictures get lost in practice, add fal's signed webhook.

### Database: one migration (0030 unless taken by then)

`photo_sets`: id, user_id, status (`checking`, `front`, `angles`, `review`, `applied`, `discarded`, `failed`),
references, chosen front, consent version, started and created times. A unique index allows one open set per person.

`photo_set_shots`: id, set_id, user_id, angle, attempt, status (`sending`, `queued`, `saving`, `ready`, `failed`),
job address, image path, cost. The check result column comes with phase 3.

`profile_photos` gains `source` (`upload` or `made`, default `upload`). It drives the label and stops made pictures from
being used as references for a later set. `savePhotoSlot` must set it back to `upload` when someone uploads over one.

People can read only their own rows. Only the server writes, the same way `daily_outfits` edits work, so nobody can point
a row at another person's file or reset their count.

### Files

| File | What |
|-|-|
| `supabase/migrations/0030_photo_studio.sql` | Tables, rules, `source` column |
| `src/lib/studio/angles.ts` | Angles, spots, prompts, reference picking (pure, tested) |
| `src/lib/studio/check.ts` | Claude's photo check and result check |
| `src/lib/studio/fal-queue.ts` | Submit, status, result |
| `src/lib/studio/run.ts` | Start a set, collect, redo, limits |
| `src/app/api/studio/route.ts` | Start and progress |
| `src/app/(app)/profile/studio/` | Page, client view, actions (pick front, redo, use, delete) |
| `src/app/(app)/profile/ProfilePhotos.tsx`, `actions.ts` | Button, label, `source` |
| `src/app/api/cron/daily/route.ts` | Clean up old sets |
| `src/app/privacy/page.tsx`, `src/app/terms/page.tsx` | New wording |
| `scripts/test-studio.mjs` | Tests |

No new packages.

## Image model

**Chosen in phase 0: Seedream 5.5 Edit for the body and angles, GPT Image 2.6 Sunburst Edit for the face on the front.**
See the phase 0 results for the recipe. The table shows what was compared. fal says likeness can't be promised for any
model, so the front approval step stays.

| Model on fal | Price per picture | Why test it |
|-|-|-|
| Nano Banana 3 Edit | About $0.055 measured at 1K with 5 references | fal's first pick; not chosen, side views were off |
| GPT Image 2.6 Sunburst Edit | At least $0.042; reference photos add an amount fal couldn't estimate | Described as the tightest control over what changes; slower |
| Seedream 5.5 Edit | $0.0645 at 2K | Takes up to 10 references |

Not chosen: training a small private model for each person. It costs more, takes longer, and leaves us holding a model of
someone's face.

### Cost per person (Seedream and GPT mix)

| Item | Count | Cost |
|-|-|-|
| Front options: Seedream body, then GPT face | 2 of each | $0.38 |
| Other angles, Seedream | 7 | $0.49 |
| Redos (assumed) | 2 | $0.14 |
| Claude checks (rough guess, to be measured) | about 12 calls | $0.10 to $0.20 |
| **Total** | | **about $1.10 to $1.20** |

Uses $0.07 for Seedream (list price $0.0645) and $0.12 for GPT (a cautious guess, since fal couldn't price the reference
photos). Check both against the fal bill. Each try-on afterwards still costs about 8 cents.

**Limits:** 2 sets per person per 30 days, 10 redos per set, and the existing $20 daily cap. A set that fails on our side
doesn't count.

## Privacy and safety

This handles faces and bodies, so these are launch requirements, not extras.

- **At fal:** every request turns off saved request data (`X-Fal-Store-IO: 0`), sets the made file to expire within a day,
  and blocks public access. fal's defaults are 90 days of request data and a public file link. Input links are signed and
  last 1 hour. Phase 0 must confirm our key can still download a blocked file, and what Google and OpenAI keep themselves.
- **At Valette:** the dropped photos are deleted when the set is used, when the person deletes it, or after 7 days.
  Unused made pictures go at the same time.
- **No face matching.** We don't compute or store face measurements. The person confirms the photos are theirs.
- **Under 18:** the tick box, plus the photo check, which stops the set.
- **Other people:** photos with more than one person are refused in the first version.
- **Biometric law:** lawsuits in Illinois argue that AI photo editing captures "face geometry" without written consent,
  including one filed in October 2026 over Grok, the model our Higgsfield try-on uses. Whether that applies here is a
  question for a lawyer. The consent step, saved consent record and deletion schedule above are the basics to have ready.
  I read press and law-firm summaries of these cases, not the court filings.
- **Privacy page promise:** it says we email people before a change that matters takes effect. So the new wording and an
  email to Val go out before Val gets the feature.

## Build phases

Each phase is its own branch and goes live only on Zack's "Merge". The page stays hidden from everyone but Zack until phase 5.

### Phase 0: Prove the pictures (no app code)
Run the three models on Zack's original photos, and on Val's if Val agrees, with a small script. Compare:
- Likeness and body shape, scored by the person in the photos
- All 8 angles correct, clothes consistent, whole body in frame
- 4 references against 6; 1K against 2K; with and without a faceless mannequin picture showing the pose
- Whether Claude's result check agrees with our own judgment
- The fal privacy settings above

Then run "See it on me" on the new front and compare it with a real photo.

**Go on only if** one model gets at least 6 of 8 angles right on the first try and the person says at least 7 of 8 look
like them after one redo. Otherwise we stop, or shrink to front, side and back.
**Spend limit: $10.**

#### Phase 0 results so far (2026-12-26, Zack's photos only)
Two full sets per model, 5 reference photos, second set with tighter instructions. Judged by eye by Claude;
**the person's own likeness score is still needed.**

| Model | Correct angles, set 1 / set 2 | Notes |
|-|-|-|
| Seedream 5.5 Edit | 8 / 8 | Build looks closest. Ignored the recent haircut until told to use it. About 25 to 40 s each |
| GPT Image 2.6 Sunburst | 8 / 8 | Strong likeness, but adds muscle and reddens skin even when told not to. About 30 to 40 s each |
| Nano Banana 3 Edit | 6 / 7 | Good face, fastest (about 15 to 30 s), but side views stay partly turned to the camera |

- **Zack's verdict: GPT has the best face, Seedream the best body.** So we tested a mix, and it works:
  1. Seedream makes the front, which sets the body.
  2. GPT Image corrects only the head, using 3 real face photos. Body, clothes and background stayed the same by eye.
  3. Seedream makes the other 7 angles from that corrected front.
  All 8 angles were right on the first try. Correcting the head on every angle with GPT as well looked about the same
  and adds about $0.70, so it is kept only for a "Redo" where the face is wrong.
- Instructions that helped: name the newest photo for hair, "strict 90 degrees, far arm hidden", "no watch, jewelry or belt",
  "do not add muscle".
- Try-on worked on the Seedream and GPT fronts with a real four-piece outfit.
- Privacy: a file with public access blocked could not be downloaded even with our key, so pictures must come back in the reply.
- Not tested yet: a second person, 4 against 6 references, 2K, the pose guide, Claude's result check (no Claude key on this
  computer), and how long the model owners keep data.

### Phase 1: Foundations (built 2026-12-27)
Migration 0030 is applied. One real set went through the app's own code: 8 of 8 angles, 76 seconds for two fronts,
42 seconds for the other 7, $0.87 counted.

Migration, angles and prompts, reference picking, fal queue client, limits, tests. Nothing visible.
**Done when:** tests pass, and a script makes a full set for Zack and saves it.

### Phase 2: Add photos and check them (built 2026-12-27)
Migration 0031 is applied. Only admins can open the page. The Claude key is only on the live site, so that's where the
photo check gets tried. On Zack's photos it called the same picture both fine and computer-made, so the person can
answer "It's a real photo". The page skips a photo that was already added. Not tried yet: blurry, dark and sunglasses
photos. Before anyone else gets in, limit photo checks per person per day.

Page, upload, consent, photo check, "what's missing" messages.
**Done when:** blurry, group, sunglasses and unreadable files each get the right message, and a good set moves on.

### Phase 3: Make the pictures (built 2026-12-29)
Needs migration 0032. Fronts are only labelled by the result check; the 7 turned pictures get one free automatic redo.
If both fronts fail, the person goes back to their photos and the start doesn't count. Not tried yet: a real run on the
live site, including how often Claude's check is right. A redo replaces the picture before it; going back to an earlier
one belongs in phase 4's review screen.

Front choice, the 7 angles, live progress, result check, redo, notification, picking up after closing the app.
**Done when:** closing the app halfway and coming back finishes the set, and two open tabs don't double the charge.

### Phase 4: Review and use (built 2026-12-30)
No migration. Zack's first real run (phase 3) made 8 usable pictures; naming glasses and hearing aids in the request made
them appear, so turned pictures no longer name worn items. Before anyone else gets in, ask about a hearing aid that
doesn't show from the front.
The page and the server work out what a save deletes with the same function, and the server refuses if a photo the person
didn't tick would go. Saving closes the set and deletes the rest. Which earlier try is on screen isn't remembered after
leaving the page. The daily job deletes sets nobody has changed for 7 days. Zack's first real save worked: 8 spots filled, the old front moved to Front 2, no files left.

Review screen, per-spot replace ticks, old front to Front 2, "Made by Valette" label, delete, daily cleanup.
**Done when:** no existing photo is replaced without its tick, and deleting a set removes every file.

### Phase 5: Open it up (built 2026-12-30)
New privacy and terms wording, a limit of 36 photo checks per person per UTC day (migration 0033; apply it before the
code goes live), and a question about hearing aids, used only for the views where that ear shows. No picture with a
hearing aid has been made yet.
To let someone in, in this order: the wording is live, they've had the email, then add their address to `STUDIO_EMAILS`
in Vercel (comma-separated) and redeploy. Before inviting people beyond Val, settle the lawyer questions above.

Privacy and terms wording, email to Val, then Val runs it from a phone. Fix what comes up, then open it to all invited people.
**Done when:** Val finishes a set without help and says it looks like her own photos would.

### Later, if wanted
- ~~"See it on me" from the side and back~~ Built: Side and Back under a made front picture, matched to it, made on tap. The four angled pictures are still unused.
- A drag-to-turn view of the 8 pictures
- A choice of base outfit
- Group photos, with a tap to choose the person

## Tests

`scripts/test-studio.mjs`, no network:
- Every angle maps to a real, different spot, and none to Front 2
- Reference picking: best full body and face always included, made pictures never, capped at 5
- Prompts say "edge of the picture" and never "their left" or "their right"
- Set and redo limits, including failed sets not counting
- Queue replies: finished, failed, blocked by the safety filter, expired
- Collecting the same picture twice saves and charges once

By hand: 375 px screen, keyboard and screen reader through the whole flow, slow connection, signed out midway,
out of fal credit, daily cap reached.

## Main risks

| Risk | What we do |
|-|-|
| It looks like a cousin, not them | Phase 0 gate, front approval first, redo with a reason |
| It flatters the body, so try-on misleads | Prompt rule, direct question at approval |
| Left and right mixed up | Picture-edge wording, result check, redo |
| Back views are invented | Ask for a back photo; say when we had to guess |
| Clothes or scale drift between angles | Approved front goes into every request |
| Provider changes price or drops the model | One small file holds the model name and price |
| fal runs out of credit mid-set | Save progress, show "try again later", don't count the set |

## Decisions for Zack

1. **Spend up to $10 on phase 0?** Recommended: yes. It answers the only question that can sink this.
2. **Include Val's photos in phase 0?** Recommended: yes, if Val agrees. One person isn't enough of a test.
3. **Same plain outfit for everyone at first?** Recommended: yes.
4. **Delete the dropped photos after use or 7 days?** Recommended: yes.
5. **Lawyer before opening beyond Zack and Val?** Recommended: yes, together with the terms and privacy review already on hold.

## Sources
- fal: [Nano Banana 3 Edit](https://fal.ai/models/google/nano-banana-3/edit), [queue results](https://fal.ai/docs/api-reference/inference-api/queue/result), [data retention](https://fal.ai/docs/documentation/model-apis/media-expiration), [file access](https://fal.ai/docs/documentation/model-apis/file-access-controls), [concurrency and billing](https://fal.ai/docs/documentation/model-apis/faq). Prices came from fal's estimator on Valette's account.
- Biometric cases: [Frankfurt Kurnit on the Grok case](https://technologylaw.fkks.com/post/102o602/not-just-a-selfie-the-new-bipa-theory-aimed-at-generative-ai), [National Law Review](https://natlawreview.com/article/when-ai-generated-images-trigger-biometric-privacy-risks-new-lawsuits)
