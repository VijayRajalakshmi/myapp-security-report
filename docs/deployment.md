# Deployment outline

**Not implemented.** Phase 7 turns this into tested configuration. Do not deploy the current code.

## Hosts

| Host | Runs | Starting size (estimate, to be measured) |
|---|---|---|
| Control | Reverse proxy, API, PostgreSQL, Redis | 2 CPU, 4 GB RAM, 40 GB disk |
| Analysis | Worker, analyzer containers, MobSF, emulator | 8 CPU, 16 GB RAM, 150 GB disk, **KVM** |

Both run Ubuntu LTS. The analysis host needs bare metal or a VM with nested virtualization; check with `kvm-ok`.
Without KVM, static analysis works and dynamic analysis does not.

## To be written in Phase 7

1. **Host preparation:** updates, SSH keys only, firewall, rootless Docker, gVisor, service users
2. **Private link:** WireGuard between hosts; PostgreSQL and Redis with TLS, never public
3. **Secrets:** files owned by the service user or a secret manager, rotation, nothing in images
4. **TLS and proxy:** certificates, HSTS, upload size and time limits
5. **Release:** images pinned by digest, scanned, SBOM; migrate, then roll out; rollback steps
6. **API:** set `TRUSTED_PROXIES` to the real number of proxies, or rate limits and the audit log see the wrong address
7. **Database:** separate owner, API and worker roles; audit log insert-only; encrypted backups with restore tests
8. **Analysis network:** default-deny firewall rules outside the emulator, with tests that prove blocked traffic is blocked
9. **Cleanup:** orphaned sandbox reaper, disk alerts
10. **Monitoring:** health, queue depth, failures, off-host audit log copy
11. **Incident steps:** rebuild the analysis host, revoke sessions, rotate secrets
