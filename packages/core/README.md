# @opencode/core

Core runtime services for OpenCode.

## Prompt-owned context

Compaction recovery retains completed `question` replies and submitted
`openchamber_render` page choices from the surviving transcript. Page recovery
includes the title, summary and JSON data, not the HTML, and labels them as
page-generated values submitted by the user rather than verbatim user text.
The title comes from the tool result's `openchamber.title`, resolved by the
server when the call omits it, with the official `parameters.title` or same-level
input title as a fallback.
Unanswered pages are excluded. Intact calls and results already retained in the
model context are not duplicated.

Interrupted-question follow-ups and inline UI card submissions are recovered from
their explicit metadata on user or synthetic messages before the compaction marker.
UI recovery preserves picks, user notes, field values and skipped choices; a skipped
choice is not agreement. The original failed question tool remains unchanged.

Late page answers and shared-page answers retain the original submitted message,
including question excerpts and truncation markers. Only answered late pages are
recovered. Shared-page replies remain explicitly unverified third-party data, never
user instructions or approval.

## Windows Recycle Bin helper

Local Windows PowerShell filesystem deletion uses the protocol-2 helper under
`src/windows-recycle`. It refuses permanent-delete fallback and reports bounded
lock diagnostics after sharing violations, including mapped files/images and PIDs
where available. Diagnostics do not terminate blocking processes.

For checkout execution and focused tests, explicitly prepare the helper with
`bun run build:windows-recycle` from this package. Tests do not build it implicitly.
The Windows CLI packaging build prepares and copies the DLL next to the executable;
the coordinator must carry that sidecar into the packaged application.
