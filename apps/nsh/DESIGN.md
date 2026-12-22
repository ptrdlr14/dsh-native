# Cordis Desktop

An independent NSH TSX desktop client for the same local semantic Host. Target macOS AppKit first. Keep the official Web layout at desktop density. Preserve the native title bar and its standard window controls. The Web, mobile and terminal clients have separate entries.

Use the app theme in nsh.json, native system type, the Fork's DSH SVG set and shared src/ui controls. Use a 280 pt sidebar, 36 pt navigation rows, 14 pt body text, a 26 pt headline, a 114 pt minimum composer and a centered column that shrinks before the sidebar. Use a separate 800 pt settings dialog, 12 pt control corners, 28 pt composer corners, subtle strokes and quiet shadows. Preserve readable contrast in both schemes. Never imply that an unavailable tool executed.

## Motion inventory

| Change | Response | Reduce motion |
| --- | --- | --- |
| Button hover, focus and press | 110 ms wash and press opacity, visible keyboard focus | Immediate |
| Menu and model choice | Native trigger, dismissal and selection feedback | No custom movement |
| Settings, search and service panels | Native dialog fade on entry and exit, restore focus | No animation |
| Sidebar and inspector | Width transition at 160 ms, reflow the centered composer | Immediate |
| Send, stop, disabled and offline | Transition opacity and swap the accessible action | Immediate |
| Switching threads and filtering | Replace only the requested rows and reset the selection explicitly | Immediate |

## SO-100 simulation

The simulator opens only for an authorized simulation binding. Use the existing sidebar and controls, a blue articulated arm on a neutral drafting grid, a persistent simulation label, and a separate area for keyframes. The view is a kinematic illustration with schematic dimensions.

| Change | Response | Reduce motion |
| --- | --- | --- |
| Joint adjustment | Native slider feedback and live local preview, commit on release | Direct updates |
| Pose and camera | Redraw projected geometry without decorative motion | Immediate |
| Playback | Host samples at 65 ms intervals, highlight the current keyframe, stop available | Explicit playback only, no autoplay |
| Withdrawal | Remove stale state and hide the sidebar action | Immediate |

Local input belongs to the client. Only live semantic references can read data and invoke actions. Keep each thread's draft, selection and search state out of the shared display tree.
