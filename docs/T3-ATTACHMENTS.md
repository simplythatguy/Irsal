# Image attachments

Reference inspected 19 September 2026: T3 Code commit [`7445aa733ada33e45289e5aa5055f79142556513`](https://github.com/pingdotgg/t3code/tree/7445aa733ada33e45289e5aa5055f79142556513).

The source reference is `apps/web/src/components/chat/workspaceFileDrop.ts`, `ChatView.tsx`, `Sidebar.tsx`, `chat/ChatComposer.tsx`, `chat/MessagesTimeline.tsx`, and `chat/ComposerImageThumbnail.tsx`. Backend research covered `apps/web/src/lib/attachmentUploadQueue.ts`, `apps/server/src/assets/AttachmentUpload.ts`, and `apps/server/src/orchestration/Normalizer.ts`.

Irsal reproduces T3's workspace drop overlay: 8px inset, 16px corners, a 2px dashed accent border at 60%, 3.5% accent wash, and a centered paperclip/status pill. Sidebar targets show a 1px inset accent ring at 70% and a hover surface. Dropping onto a design opens that chat and stages its images without sending. Moving the held file between targets, leaving, cancelling, or dropping clears the relevant highlight. Irsal's required orange accent supplies the primary color.

Composer attachments use 64px square, cover-cropped tiles with 8px corners, an image-preview button, and an upper-right removal control. During upload, the thumbnail has a dark overlay with a white spinner that fades away when the image is ready. Sent images appear above message text in a two-column, 210px-wide grid with 8px gaps and 4:3 tiles, inside the 16px-radius user bubble. Both surfaces open an accessible image dialog with previous/next navigation.

T3 queues uploads separately from sending, retains pending files for retry, and claims uploads for the destination thread on submission. Irsal uses its existing authenticated `/api/assets` route, registered private R2 objects, owner checks, and revision-checked design saves. A batch captures its destination before upload; leaving the chat cannot attach its images to the newly opened chat. No model runs on hover or drop. Sent messages snapshot attachment references, validated by the normal recursive ownership checks. Historical images never become extra generation references unless the user attaches them again.

Irsal accepts only PNG, JPEG, and WebP image files, up to eight attachments and 10 MB per image. Mixed file batches, folders, unsupported types, empty files and oversized files are rejected. The client and server check file signatures; a filename or MIME label alone does not authorize an upload. Text and URL drags do not attach files. Image-only empty drafts keep the existing rule: attachments alone do not create a design.

T3 Code is MIT licensed, Copyright (c) 2026 T3 Tools Inc. The full notice is preserved in [T3-LICENSE.txt](T3-LICENSE.txt).
