# Security Policy

Nomad is an independently maintained fork of
[Project NOMAD](https://github.com/Crosstalk-Solutions/project-nomad). It keeps
the upstream architecture and tracks upstream releases, so most of the code that
runs on a Nomad host is upstream code.

## Supported Versions

Only the current `main` branch of this repository receives fixes. If you are
running an older build, update before reporting an issue.

## Reporting a Vulnerability

**Please do not open a public issue for a security vulnerability.**

- A vulnerability in the product itself (the Nomad admin app, the installer, the
  updater sidecar, a Supply Depot app, the benchmark submission path) is almost
  certainly also present upstream, where it will be fixed first. Report it
  privately through the upstream
  [Security tab](https://github.com/Crosstalk-Solutions/project-nomad/security),
  following the upstream policy.
- A vulnerability that exists only in this fork (the renamed install paths and
  identifiers, the legacy-install migration, the locally built sidecars, or any
  other change listed in `CHANGELOG.md`) belongs here. Report it privately
  through this repository's Security tab if private reporting is enabled;
  otherwise open an issue that says only that you have a private report to
  make, without details, and a maintainer will arrange a channel.

### What to include

- The commit or image tag you tested against, and the host OS
- Which component is affected
- Steps to reproduce, ideally with the exact request or command
- What an attacker gains, and what access they need to start with
- Any suggested fix, if you have one

## Scope

Nomad is a trusted-LAN appliance with no application login. Reports covering the
following are design decisions, not vulnerabilities:

- **No authentication in the admin app.** Access control is a network-level
  concern. Nomad is not designed to be exposed directly to the internet, and
  this repository never describes it as safe for that.
- **Access by someone already on the local network.** The local network is the
  trust boundary.
- **Requests to private (RFC1918) addresses.** Nomad must be able to reach
  content mirrors on the local network, so these are not treated as SSRF. Only
  loopback, unspecified and link-local addresses are blocked.
- **The benchmark submission signing key.** It ships inside the image because an
  offline appliance cannot hold a server-side secret; forged submissions are a
  leaderboard moderation matter.
- **Vulnerabilities in third-party Supply Depot applications.** Report those to
  their own projects, unless the problem is in how Nomad configures or deploys
  the app.

In scope: remote code execution, container escape or privilege escalation on the
host; any path by which a party **not** on the local network can affect a Nomad
instance, including through a user's browser; unauthenticated access to data
outside the Nomad storage root; path traversal, SSRF beyond the intended target,
or injection in the admin app's API; and credentials committed to this
repository.

## Secrets in this Repository

The installer generates every database password and the application key locally
at install time, and the installer or `update_nomad.sh` generates the Redis
password locally once the admin version can use one. The `replaceme` values in
`install/management_compose.yaml` are placeholders, not credentials. If you
believe a real credential has been committed, report it privately as above so it
can be rotated before it is advertised.
