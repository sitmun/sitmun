# Platform notes

Setup and the published images are in the [repository README](../README.md) and [DEPLOYMENT.md](../DEPLOYMENT.md).

- [Database changelogs](database-changelogs.md): one Liquibase entry per version, frozen at the release tag
- [Upgrade an existing installation](upgrade/README.md): which installed versions upgrade, what to check first, and how to run it
- [What the upgrade does](upgrade/what-the-upgrade-does.md): each step of the shipped changelog and the databases it runs on
- [UI control options schema](task-ui-options-schema.md): `STM_TSK_UI.TUI_SCHEMA`, the options a basic task may store, and the `sitmun` row type
- [Layer write access](layer-write-access.md): `read` and `readWrite` on a layer permission's roles, and where the proxy, profile and viewer apply them
