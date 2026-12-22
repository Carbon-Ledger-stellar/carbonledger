# syntax=docker/dockerfile:1

FROM edoburu/pgbouncer:latest

# Copy configuration files owned by the unprivileged `postgres` user that the
# base image ships, so pgbouncer can read them without running as root (#1808).
COPY --chown=postgres:postgres --chmod=0644 pgbouncer.ini  /etc/pgbouncer/pgbouncer.ini
COPY --chown=postgres:postgres --chmod=0600 userlist.txt   /etc/pgbouncer/userlist.txt

# Never run pgbouncer as root
USER postgres
