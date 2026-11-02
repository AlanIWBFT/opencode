# Local OpenChamber integration

The local packaged CLI uses channel `dev` and defaults to `opencode-dev.db`.
Explicit `OPENCODE_DB` and `OPENCODE_DISABLE_CHANNEL_DB` settings retain their
upstream behavior. Moving existing databases into the shared default is not part
of this migration.
