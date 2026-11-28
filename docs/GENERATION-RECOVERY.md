# Generation recovery

The Quran Buddies failure was inspected in the user's existing Chrome tab on 11 September 2026. The screen contained an empty draft, the restored original prompt, and the composition-review error. The original logs showed two full generation calls (157.4 and 154.3 seconds), each followed by selection. The client automatically restarted creation after the first concept rejection and discarded both compositions when the second was rejected. The original reviewers' detailed objections were not recorded, so their specific reasons are unknown.

A replay submitted the unchanged prompt through the user's actual Create design button. This time the selector returned repair, identifying title spacing, a stranded word, organizer/rule overlap and registration spacing. The ordinary repair flow completed and saved the poster to the same design. Its portrait, square and story exports were directly inspected; they are readable. This is functional verification, not a claim that the design meets the final creative quality target.

Observed replay timing:

| Stage | Seconds |
| --- | ---: |
| Copy | 3.5 |
| Art direction | 54.0 |
| Visual studies and selection | 49.3 |
| Artwork cleanup | 79.8 |
| Editable reconstruction | 16.1 |
| Composition selection | 13.9 |
| Master review and repair | 23.3 |
| Other sizes | 75.7 |
| Size review | 9.2 |
| Total | 324.8 |

These are observations from one successful replay. The fix below removes the hidden second complete generation on a concept rejection; it does not make the underlying image pipeline fast.

Changes:

- Composition rejection retains the fitted candidate and actionable feedback in the error's draft. Failed selection and total elapsed time remain recorded.
- A failed first design is saved as an explicitly unfinished editable draft instead of returning to an empty screen. An existing approved poster or newer edits are protected.
- Interrupted size work retains the existing poster. The recovery state survives ordinary campaign JSON persistence.
- The direction panel offers Try another direction for concept failures or Finish this design for interrupted completion. It shows one recovery notice, without duplicating the original prompt in the input or transcript on resume.
- A new-direction retry carries the previous critique. A completion retry reuses artwork and text and rechecks the saved document. Current event facts replace the initial brief if the event has changed.
- The quality criteria were not weakened, and the model routing was not changed.

Verification: 163 tests, lint, type checking and production build pass. `work/benchmark/round-120/quran-buddies` contains the original source snapshot, real saved browser result, exported posters and two controlled browser recovery checks. The controlled checks mount the real Studio component and mock provider responses and persistence; they make no paid AI calls and do not write test campaigns into the user's library. Both survive unmount/reopen. Concept recovery starts a new request only after the explicit action; size recovery completes with only one total `/api/generate` request, retaining the original image. Both clear recovery after success and keep one user transcript entry.

The user's real successful poster was persisted by the ordinary local API. Recovery after a forced error was verified with isolated persistence using the production schema. There is no claim of a second paid production failure test or a new 60-poster benchmark in this work.
