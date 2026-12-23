# Contributing

Work happens in [sitmun/sitmun](https://github.com/sitmun/sitmun).

- Branch from `dev`.
- Open pull requests against `dev`.
- `main` only takes release pull requests from `dev`.
- A `tech-com` code-owner review is required.
- `ci-gate` must be green. It runs the jobs for the components a pull request changes; a release pull request into `main` runs every job. On a pull request into `dev`, Android E2E runs only for mobile-side changes; for backend, proxy, addons, common or Gradle changes it runs after the merge, on the push to `dev`. A job's own workflow file (`ci-admin.yml`, `ci-backend.yml` and the like) selects that job, and the `setup-gradle` action selects every job that uses it. Java test sources (`src/test/java/`) and app unit specs (`*.spec.ts` under an app's `src/`) select their component job but no E2E suite and no image build; a component's `CHANGELOG.md` or `README.md` selects no E2E suite. After a merge, the push to `dev` runs a job only where the merged tree differs from the pull request head in that job's inputs, or where the pull request skipped the job. A `pnpm-lock.yaml` change selects the `admin`, `viewer` or `mobile` job only when the packages that app installs change, and the Admin, Viewer, Mobile Web or Android E2E suite only when those or the root E2E harness's packages change. A `gradle/libs.versions.toml` change selects one of those suites only when a Gradle project the suite runs uses a changed entry other than Spotless.
- `Test Oracle 11g`, `Test Oracle 21c (stand-in for 19c)`, `Test PostgreSQL 12`, and `Test PostgreSQL 16` must be green or skipped. They run when the change touches a Liquibase changelog (`sitmun-backend/src/main/resources/db/changelog/`, `sitmun-backend/src/test/resources/db/changelog-test/`, `profiles/*/liquibase/`), adds, changes or deletes a backend entity or repository (`@Entity`, `@Embeddable`, `@MappedSuperclass`, `@Converter`, `@Query`, or a `…Repository` type), changes a database pin in `gradle/libs.versions.toml` (Spring Boot, which brings Hibernate, Liquibase and the PostgreSQL driver; the Oracle JDBC driver; Querydsl; or a database library line), or touches the database test harness (`test-*.yml`, `required-codelists.yml`, the `backend-database` action, `test_backend_db_boot.sh`), and for every pull request into `main`. Otherwise they skip.
- Pull requests into `dev` merge through the merge queue once that queue is turned on.
- Direct pushes to `dev` and `main` are rejected.

Frontend lint must report 0 problems. Warnings fail admin and viewer lint. Mobile Jest tests and production builds run in `ci-gate`.

Run tests from the module you change. Root Playwright suites are `pnpm run e2e`, `pnpm run e2e:viewer`, `pnpm run e2e:mia-cross`, `pnpm run e2e:application-contact`, and `pnpm run e2e:mobile:web`. Run one suite at a time per checkout. Two checkouts can run suites at once with different `SITMUN_E2E_PORT_OFFSET` values; see [e2e/README.md](e2e/README.md#owned-ports).

Node is the root `.nvmrc`. pnpm is `packageManager` in the root `package.json`. Shared JavaScript versions are the root `pnpm-workspace.yaml` catalog. mise reads both files and is optional. CI uses `node-version-file: .nvmrc` and `pnpm/action-setup`, then `pnpm ci`.
