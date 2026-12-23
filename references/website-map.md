# Telegram Web A map

Target: https://web.telegram.org/a/ . Inspected on 2026-12-24 in the user's Chrome.
No transcript, account identifier or contact name is stored in this document.

| Purpose | DOM signal | Validation |
| --- | --- | --- |
| Private chat identity | URL fragment `#<positive integer>` | Reject groups, channels, threads and search routes |
| Current title | `.MiddleHeader .ChatInfo .title` | Must exist before reading messages |
| Sidebar cross-check, when rendered | `.Chat.private.selected` → its own or descendant anchor href | If present, href must match route |
| Message viewport | `.MessageList` | Exactly one visible list, not `is-animating`, within 180px of bottom |
| Message rows | `.Message[data-message-id]` | Positive safe integer IDs, ordered, duplicates removed |
| Owner's message | `.Message.own` | Other rows are incoming in private conversations |
| Text | `.text-content` | Remove `.MessageMeta`, reactions, subheader; preserve line breaks and emoji alt text |

The production site does not expose the upstream `data-testid` attributes. Do not depend on them.
Sidebar selected rows can be absent (for example when Saved Messages was opened through the menu).
On route changes the content script waits before scanning; animation and sidebar mismatch fail closed.
The route and DOM cannot provide a transactional identity guarantee during arbitrary app transitions.
Keep each watched chat in its dedicated tab and avoid switching it during monitoring.

## Coverage

One open Telegram tab per selected person. Up to 30 recent rendered text messages provide context.
Monitoring is paused by default. Adding a chat records a baseline and does not draft old messages.
The explicit "draft now" button can process the latest incoming text.
New outgoing messages invalidate previous drafts. New incoming messages supersede older jobs.
Photo/audio/file-only messages produce a manual-review status, not an invented transcription.
Edits of an existing message, deleted messages and reactions do not count as new incoming messages.
Tab sleeping, discarding, closing, logout and computer sleep interrupt observation. There is no
guaranteed complete history replay on wake; inspect important conversations yourself.
Multiple Telegram accounts sharing the same browser profile/storage are unsupported: do not switch
accounts while watching. Clear the watch list before logging into another account.

## Source references

- https://github.com/Ajaxy/telegram-tt/blob/master/src/components/left/main/Chat.tsx
- https://github.com/Ajaxy/telegram-tt/blob/master/src/components/middle/message/Message.tsx
- https://github.com/Ajaxy/telegram-tt/blob/master/src/components/middle/MessageList.tsx
- https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts

## Manual acceptance check

1. Pair the extension with the locally running server.
2. In a private test conversation add the chat; baseline should produce no draft.
3. Enable monitoring; have the contact send a new text. Check the draft appears only in the panel.
4. Send two more texts while generation runs. Verify the final draft refers to the newest message.
5. Reply yourself while generation runs. The previous draft must disappear and stay absent.
6. Pause, remove a chat, and restart the service; verify the displayed states and retry behavior.
7. Check a second watched tab receives drafts without navigating away from the first.

Live DOM structure was inspected. Extension installation, real model generation, background delivery,
and this end-to-end acceptance checklist still require verification in Chrome.
