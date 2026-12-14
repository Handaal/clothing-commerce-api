# The same PostgreSQL the shop runs, plus pgTAP for the row-level-security tests. Tests only.
FROM postgres:17.6
# pgTAP is plain SQL. It is unpacked instead of installed, because installing it would also move
# PostgreSQL to a newer version than the shop runs.
RUN apt-get update \
  && apt-get install -y --no-install-recommends libtap-parser-sourcehandler-pgtap-perl \
  && cd /tmp && apt-get download postgresql-17-pgtap && dpkg -x postgresql-17-pgtap_*.deb / \
  && rm -rf /tmp/*.deb /var/lib/apt/lists/* \
  && postgres --version | grep -F "17.6"
