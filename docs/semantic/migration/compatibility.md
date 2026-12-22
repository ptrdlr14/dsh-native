# Compatibility obligations

English | [中文](compatibility.zh.md)

| Artifact | Preserve | Reject or downgrade |
|---|---|---|
| Existing Profile | Tool allowlist, endpoint policy, settings schema and model route | Show unavailable tools explicitly. Never rewrite an old Profile just to enable composition |
| Saved layouts | IDs, versions, order, nested positions, desktop hints and known edges | Preserve unresolved references, reject proven incompatibility, no new ref in files |
| Observe | Initial sequence zero, full replacement, independent subscription sequence, end and cancellation | On a gap re-read the baseline. Projection cursors can legitimately skip numbers |
| Invoke | Connection, subject, handler and activation checks | Never retry a write on transport failure without an operation identity and confirmed outcome |
| User state | Open threads, unsent drafts and focus of unaffected controls | A restart currently loses in-memory threads. Run changes on isolated ports and directories |
| Third-party client | Documented envelope, typed errors, version negotiation and no dependency on a UI tree | Use an unavailable placeholder for missing renderers |

Compatibility is per surface. Passing semantic observation tests does not certify MountBatch, the official Web client, a desktop install, a marketplace package or a cold-session migration.
