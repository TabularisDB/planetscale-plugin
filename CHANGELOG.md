# Changelog

## 0.1.0 - Unreleased

- Connect a PlanetScale organization with a service token, then import a Vitess
  database branch. Tabularis creates a dedicated branch password with the chosen role
  (read-only by default on production branches), verifies it and saves the
  connection.
- Add the MySQL runtime: metadata including views, routines and triggers, paged
  results, row edits, server-side cancellation and Visual EXPLAIN.
- Verify TLS 1.2+ with host name checks on every PlanetScale connection.
- Add read-only Explorer tabs for the overview and keyspaces, branches, deploy requests
  with their DDL, Insights top queries, schema recommendations and lint, and backups.
- Add English and Italian translations.
- Add the JSON-RPC runtime, development plan, CI and release packaging.
