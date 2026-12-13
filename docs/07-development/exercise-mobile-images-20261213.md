# Exercise images in Mobile — 2026-12-13

Phase 1 Exercise Library, Student/Trainer ST-21/ST-22. Supplementary GymStar media presentation using existing tokens; no changes to coaching authority, catalog lifecycle or schema.

- List cards load one representative image from authenticated GET `/api/v1/exercises/{exerciseId}/image` without fetching detail for every card.
- Detail uses existing variation media references and ordered previous/next controls. Only the selected image is downloaded; aspect fit preserves the full exercise pose.
- GET `/api/v1/exercises/{exerciseId}/media/{mediaId}/content` resolves only linked S3 EXERCISE_DEMO PNG/JPEG assets that are CLEAN, undeleted, in the configured bucket, and belong to an ACTIVE exercise/active variation. Both routes require STUDENT or TRAINER and use no-store/nosniff; never expose storage keys or credentials.
- Mobile uses the existing authenticated binary download/refresh flow, aborts on unmount/background/session change, releases Blob URLs/native temporary files, and disables persistent image caching. Refresh/foreground and manual retry perform a new authorized read.
- Loading, unavailable/failed image and no-image placeholders use Vietnamese copy. Detail retry, image navigation and labels are accessible, with 44px targets.
- Thumbnail chooses default variation, THUMBNAIL before DEMO_IMAGE, then stable sort order. Video playback remains outside this image change.

Verification results are recorded in the task output report. Prototype source was found at `D:/Projects/fitness-home-prototype/index.html` after the documented legacy path was absent. Its imports and exercise grid/detail CSS were inspected: two columns, contain fit, image ratios 1.12 (tile) / 1.2 (detail). The implementation uses those ratios. Authenticated loading/retry/gallery controls are supplementary presentation; source inspection is not rendered/native visual acceptance.
